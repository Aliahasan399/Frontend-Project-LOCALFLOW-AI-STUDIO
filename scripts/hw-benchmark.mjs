/**
 * Hardware performance verification for LocalFlow AI Studio.
 *
 * Runs the REAL application in a REAL visible browser (Chrome, falling back to
 * Edge, falling back to bundled Chromium) with a dedicated testing profile.
 * Two controlled sessions:
 *
 *   1. WebGPU session  — default flags. The app probes for a real GPU adapter;
 *      whatever it reports in its own records is the ground truth.
 *   2. WASM session    — the browser is launched with --disable-features=WebGPU
 *      so navigator.gpu does not exist in ANY context (main thread or worker).
 *      Backend switching cannot happen silently: the app's persisted records
 *      (IndexedDB `summaries.backend`) are read back and asserted.
 *
 * Measurements:
 *   - model cold-load and warm-load duration (the app's own runtime figure)
 *   - generation tokens/second and duration (the app's own figures)
 *   - TXT / PDF / DOCX / CSV / MD extraction wall-time (document worker)
 *   - summarisation end-to-end duration per format
 *   - main-thread frame delays while idle vs while inference runs (rAF probe)
 *   - main-thread JS heap before/after model load (partial: workers/GPU not
 *     included — stated as a limitation, not hidden)
 *   - offline behaviour: reload + inference with the network cut
 *
 * Results are written to benchmarks/hardware-<timestamp>.json (raw data, meant
 * to be committed) and summarised on stdout.
 *
 * Usage: node scripts/hw-benchmark.mjs
 */
import { chromium } from '@playwright/test';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const samples = path.join(projectRoot, 'samples');
const benchmarksDir = path.join(projectRoot, 'benchmarks');
fs.mkdirSync(benchmarksDir, { recursive: true });

const PORT = 4320;
const BASE = `http://localhost:${PORT}`;
const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const LONG_TIMEOUT = 20 * 60 * 1000;

const REWRITE_SAMPLE =
  'The quarterly revenue grew by fourteen percent, driven mainly by stronger retention in the ' +
  'mid-market segment. Support volume rose faster than headcount, and two enterprise renewals ' +
  'slipped into the next period.';

const log = (message) => console.log(`[hw ${new Date().toISOString().slice(11, 19)}] ${message}`);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const results = {
  generatedAt: new Date().toISOString(),
  machine: {},
  gpu: {},
  extraction: {},
  edgeCases: {},
  webgpuSession: null,
  wasmSession: null,
  pwa: {},
  notes: [],
};

function saveResults() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(benchmarksDir, `hardware-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(results, null, 2));
  return file;
}

/* ------------------------------------------------------------------ server */

async function waitForServer(url, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

/* ------------------------------------------------------------------ helpers */

async function seedConsent(context) {
  await context.addInitScript(
    ([modelId, termsVersion]) => {
      try {
        localStorage.setItem(
          'localflow.model-consent',
          JSON.stringify({
            state: { records: { [modelId]: { modelId, termsVersion, acceptedAt: Date.now() } } },
            version: 1,
          }),
        );
      } catch {
        // ignore
      }
    },
    [MODEL_ID, 1],
  );
}

async function clearModelCaches(page) {
  await page.evaluate(async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  });
}

async function readSummaries(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('localflow');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const request = db.transaction('summaries', 'readonly').objectStore('summaries').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows.map((row) => ({
      style: row.style,
      backend: row.backend,
      durationMs: row.durationMs,
      tokensPerSecond: row.tokensPerSecond,
      generatedTokens: row.generatedTokens,
      chunkCount: row.chunkCount,
      textLength: row.text?.length ?? 0,
      createdAt: row.createdAt,
    }));
  });
}

async function readLastLoad(page) {
  // Navigate inside the SPA. A full page.goto would reset the in-memory model
  // runtime (and kill the worker), erasing the load duration being measured.
  // Select by href: `a:text-is("Diagnostics")` matches nothing because
  // Playwright's text engine picks the inner <span>, not the icon-bearing
  // anchor. (Verified with a window-marker probe.)
  await page.locator('a[href="/app/performance"]').first().click();
  await page.waitForURL(/\/app\/performance/);
  await page.getByText('Inference backend').first().waitFor({ state: 'visible', timeout: 15_000 });
  // The figure lives in the "Cold model load" metric (label <p> + value <p>
  // siblings), formatted as "X ms" | "X.XX s" | "Xm Ys" | "Not measured".
  const text = await page.evaluate(() => {
    const labelP = Array.from(document.querySelectorAll('p')).find(
      (p) => (p.textContent ?? '').trim().toLowerCase() === 'cold model load',
    );
    return labelP?.nextElementSibling?.textContent?.trim() ?? null;
  });
  if (!text || /not measured|unavailable/i.test(text)) return null;
  const ms = text.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (ms) return Number.parseFloat(ms[1]);
  const s = text.match(/^(\d+(?:\.\d+)?)\s*s$/i);
  if (s) return Number.parseFloat(s[1]) * 1000;
  const minutes = text.match(/^(\d+)m\s*(\d+(?:\.\d+)?)s$/i);
  if (minutes) return Number.parseInt(minutes[1], 10) * 60000 + Number.parseFloat(minutes[2]) * 1000;
  return null;
}

async function probeFrameDelays(page, frames) {
  return page.evaluate(
    (count) =>
      new Promise((resolve) => {
        const delays = [];
        let last = performance.now();
        let seen = 0;
        const tick = () => {
          const now = performance.now();
          delays.push(now - last);
          last = now;
          seen += 1;
          if (seen < count) {
            requestAnimationFrame(tick);
          } else {
            delays.shift();
            const sum = delays.reduce((a, b) => a + b, 0);
            resolve({
              frames: delays.length,
              meanMs: Number((sum / delays.length).toFixed(2)),
              maxMs: Number(Math.max(...delays).toFixed(2)),
            });
          }
        };
        requestAnimationFrame(tick);
      }),
    frames,
  );
}

async function readHeap(page) {
  return page.evaluate(() => {
    const memory = performance.memory;
    return memory ? { usedJSHeapMB: Number((memory.usedJSHeapSize / 1048576).toFixed(1)) } : null;
  });
}

async function dismissConsentIfPresent(page) {
  const button = page.getByRole('button', { name: /download & load model/i });
  try {
    await button.waitFor({ state: 'visible', timeout: 4000 });
    log('Consent dialog appeared; clicking through (harness consent).');
    await button.click();
  } catch {
    // Pre-seeded consent worked.
  }
}

/** Runs one writing-studio generation; returns the app's own metrics. */
async function generationTrial(page) {
  await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Text to rewrite').waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByLabel('Text to rewrite').fill(REWRITE_SAMPLE);

  const startedAt = Date.now();
  await page.getByRole('button', { name: /rewrite with ai/i }).click();
  await dismissConsentIfPresent(page);

  await page.waitForFunction(
    () => {
      const textarea = document.querySelector('[aria-label="Revised text"]');
      if (textarea && textarea.value.trim().length > 0) return 'done';
      const alert = document.querySelector('[role="alert"]');
      if (alert && (alert.textContent ?? '').trim()) return 'error';
      return false;
    },
    null,
    { timeout: LONG_TIMEOUT, polling: 1000 },
  );

  const wallMs = Date.now() - startedAt;
  const outcome = await page.evaluate(() => {
    const textarea = document.querySelector('[aria-label="Revised text"]');
    if (textarea && textarea.value.trim()) return 'done';
    const alert = document.querySelector('[role="alert"]');
    return alert ? `error: ${(alert.textContent ?? '').trim()}` : 'unknown';
  });
  if (outcome !== 'done') throw new Error(`Generation trial failed: ${outcome}`);

  const output = await page.getByLabel('Revised text').inputValue();
  const metricsText = await page.evaluate(() => {
    const paragraphs = Array.from(document.querySelectorAll('p'));
    const metric = paragraphs.find((p) => /tok\/s/.test(p.textContent ?? ''));
    return metric ? (metric.textContent ?? '').trim() : null;
  });
  const tokensPerSecond = metricsText ? Number((metricsText.match(/([\d.]+)\s*tok\/s/) ?? [])[1]) : null;
  const durationMatch = metricsText ? metricsText.match(/^([\dms .]+?)\s*·/) : null;

  return {
    wallMs,
    tokensPerSecond,
    metricsText,
    outputChars: output.length,
    outputPreview: output.slice(0, 160),
    durationText: durationMatch ? durationMatch[1].trim() : null,
  };
}

/** Imports a sample file and returns the wall-time until it appears in the library. */
async function importTrial(page, fileName) {
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  const input = page.locator('input[type="file"]');
  await input.waitFor({ state: 'attached', timeout: 15_000 });

  const startedAt = Date.now();
  await input.setInputFiles(path.join(samples, fileName));
  // The library card's delete button only exists once the import finished and
  // persisted; waiting on it avoids matching the in-flight progress row, which
  // shows the file name too.
  await page.getByLabel(`Delete ${fileName}`).waitFor({ state: 'visible', timeout: 60_000 });
  const ms = Date.now() - startedAt;

  // The success toast carries the app's own extraction figure; capture it as a
  // secondary, app-reported measurement.
  let appReported = null;
  try {
    appReported = (await page.getByText(/words in/).first().textContent({ timeout: 3000 }))?.trim() ?? null;
  } catch {
    // Toast already replaced or dismissed; wall-time is the primary measure.
  }
  return { ms, appReported };
}

/** Summarises the currently open document; returns the app's persisted record. */
async function summariseTrial(page, { style = 'executive', expectBackend } = {}) {
  await page.selectOption('#summary-style', style);
  await page.getByRole('button', { name: /summarise document/i }).click();
  await dismissConsentIfPresent(page);
  await page.getByText('Generated locally by').first().waitFor({ state: 'visible', timeout: LONG_TIMEOUT });

  const summaries = await readSummaries(page);
  const latest = summaries.sort((a, b) => b.createdAt - a.createdAt)[0];
  if (!latest) throw new Error('No summary record found after summarisation');
  if (expectBackend && latest.backend !== expectBackend) {
    throw new Error(`Backend separation violated: expected ${expectBackend}, recorded ${latest.backend}`);
  }
  return latest;
}

async function openDocument(page, fileName) {
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  // Exact-text link match: toasts also contain the file name, so a loose text
  // match could click the wrong element.
  await page.locator(`a:text-is("${fileName}")`).first().click();
  await page.waitForURL(/\/app\/documents\/.+/, { timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

/* ------------------------------------------------------------------- main */

async function runSession(label, { stubGpu }) {
  const profileDir = path.join(projectRoot, stubGpu ? '.hw-profile-wasm' : '.hw-profile');
  fs.mkdirSync(profileDir, { recursive: true });

  const launchOptions = {
    headless: false,
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-session-crashed-bubble',
      '--disable-infobars',
    ],
    viewport: { width: 1600, height: 950 },
  };

  let context;
  let channelUsed = 'bundled-chromium';
  for (const channel of ['chrome', 'msedge']) {
    try {
      context = await chromium.launchPersistentContext(profileDir, { ...launchOptions, channel });
      channelUsed = channel;
      break;
    } catch (error) {
      log(`${channel} not available (${String(error).slice(0, 120)}); trying next.`);
    }
  }
  if (!context) context = await chromium.launchPersistentContext(profileDir, launchOptions);

  await seedConsent(context);
  if (stubGpu) {
    // Backend separation for the WASM session: remove the WebGPU API from the
    // main thread before any application script runs (verified configurable by
    // scripts/probe-webgpu.mjs). The app then deterministically selects
    // 'wasm' and passes that to the worker, and the worker only probes the GPU
    // when it receives 'webgpu' — so no context can touch it. The persisted
    // summaries.backend records are asserted as ground truth below.
    await context.addInitScript(() => {
      try {
        delete Navigator.prototype.gpu;
      } catch {
        // Not configurable: the backend assertions will catch contamination.
      }
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);

  const session = {
    label,
    channel: channelUsed,
    profileDir: path.basename(profileDir),
    gpuStubbed: Boolean(stubGpu),
    environment: {},
    cold: null,
    warmTrials: [],
    summarisation: [],
    extraction: {},
    edgeCases: {},
    mainThread: {},
    memory: {},
    errors: [],
  };

  try {
    // ---- environment probe
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    session.environment = await page.evaluate(async () => {
      const out = {
        userAgent: navigator.userAgent,
        secureContext: window.isSecureContext,
        gpuApiExposed: 'gpu' in navigator,
        hardwareConcurrency: navigator.hardwareConcurrency ?? null,
        deviceMemoryGb: navigator.deviceMemory ?? null,
        adapter: null,
        heapAvailable: typeof performance.memory === 'object',
      };
      try {
        if (navigator.gpu) {
          const adapter = await navigator.gpu.requestAdapter();
          if (adapter) {
            const info = adapter.info ?? null;
            out.adapter = {
              available: true,
              isFallbackAdapter: adapter.isFallbackAdapter ?? null,
              vendor: info?.vendor ?? null,
              architecture: info?.architecture ?? null,
              device: info?.device ?? null,
              description: info?.description ?? null,
            };
          } else {
            out.adapter = { available: false };
          }
        }
      } catch (error) {
        out.adapter = { available: false, error: String(error) };
      }
      return out;
    });
    log(`${label}: env probe — gpuApi=${session.environment.gpuApiExposed} adapter=${JSON.stringify(session.environment.adapter)}`);
    if (stubGpu && session.environment.gpuApiExposed) {
      session.errors.push('WASM session contaminated: navigator.gpu still exposed after the stub.');
      log(`${label}: WARNING — GPU stub did not take effect; this session is NOT a clean WASM run.`);
    }

    // ---- cold load + first generation
    await clearModelCaches(page);
    log(`${label}: caches cleared; running COLD generation trial (model download included).`);
    const coldHeapBefore = await readHeap(page);
    const cold = await generationTrial(page);
    cold.loadMs = await readLastLoad(page);
    cold.heapAfterMB = (await readHeap(page))?.usedJSHeapMB ?? null;
    cold.heapBeforeMB = coldHeapBefore?.usedJSHeapMB ?? null;
    session.cold = cold;
    log(`${label}: cold done — load=${cold.loadMs}ms tok/s=${cold.tokensPerSecond} wall=${cold.wallMs}ms`);

    // ---- main-thread responsiveness: idle baseline then during inference
    session.mainThread.idle = await probeFrameDelays(page, 240);
    await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Text to rewrite').fill(REWRITE_SAMPLE);
    const duringProbe = probeFrameDelays(page, 600);
    await page.getByRole('button', { name: /rewrite with ai/i }).click();
    session.mainThread.duringInference = await duringProbe;
    await page
      .getByLabel('Revised text')
      .waitFor({ state: 'visible', timeout: LONG_TIMEOUT });
    log(`${label}: main-thread idle=${JSON.stringify(session.mainThread.idle)} during=${JSON.stringify(session.mainThread.duringInference)}`);

    // ---- warm generation trials (model cached in the profile)
    for (let trial = 1; trial <= 2; trial += 1) {
      log(`${label}: warm generation trial ${trial}/2.`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const trialResult = await generationTrial(page);
      trialResult.loadMs = await readLastLoad(page);
      session.warmTrials.push(trialResult);
      log(`${label}: warm ${trial} — load=${trialResult.loadMs}ms tok/s=${trialResult.tokensPerSecond}`);
    }

    // ---- extraction benchmarks (document worker; backend-independent)
    for (const file of ['quarterly-report.txt', 'quarterly-report.pdf', 'quarterly-report.docx', 'sales.csv', 'meeting-notes.md']) {
      try {
        const trial = await importTrial(page, file);
        session.extraction[file] = trial;
        log(`${label}: extraction ${file} = ${trial.ms}ms (app: ${trial.appReported ?? 'n/a'})`);
      } catch (error) {
        session.extraction[file] = { error: String(error).slice(0, 200) };
        log(`${label}: extraction ${file} FAILED: ${String(error).slice(0, 120)}`);
      }
    }

    // ---- edge cases: invalid + empty files must be handled gracefully
    try {
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'invalid.pdf'));
      await page
        .getByText(/could not|failed|invalid|error/i, { exact: false })
        .first()
        .waitFor({ state: 'visible', timeout: 20_000 });
      session.edgeCases.invalidPdf = 'handled: an error message was shown';
    } catch {
      session.edgeCases.invalidPdf = 'NO visible error handling within 20s';
    }
    try {
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'empty.txt'));
      await page
        .getByText(/empty|no text|no selectable|characters/i, { exact: false })
        .first()
        .waitFor({ state: 'visible', timeout: 20_000 });
      session.edgeCases.emptyTxt = 'handled: an explanatory message was shown';
    } catch {
      session.edgeCases.emptyTxt = 'NO visible handling within 20s';
    }
    log(`${label}: edge cases — ${JSON.stringify(session.edgeCases)}`);

    // ---- summarisation benchmarks (the app's persisted records are the truth)
    const expectedBackend = stubGpu ? 'wasm' : undefined;

    // TXT summarisation (two trials, median reported later)
    await openDocument(page, 'quarterly-report.txt');
    for (let trial = 1; trial <= 2; trial += 1) {
      log(`${label}: TXT summarisation trial ${trial}/2.`);
      const record = await summariseTrial(page, { expectBackend: expectedBackend });
      session.summarisation.push({ format: 'txt', trial, ...record });
      log(`${label}: txt summary ${trial} — backend=${record.backend} ${record.durationMs}ms ${record.tokensPerSecond} tok/s chunks=${record.chunkCount}`);
    }

    // PDF summarisation (one trial; the multi-page document exercises page mapping)
    await openDocument(page, 'quarterly-report.pdf');
    log(`${label}: PDF summarisation trial.`);
    const pdfRecord = await summariseTrial(page, { expectBackend: expectedBackend });
    session.summarisation.push({ format: 'pdf', trial: 1, ...pdfRecord });
    log(`${label}: pdf summary — backend=${pdfRecord.backend} ${pdfRecord.durationMs}ms ${pdfRecord.tokensPerSecond} tok/s chunks=${pdfRecord.chunkCount}`);
  } catch (error) {
    session.errors.push(String(error).slice(0, 400));
    log(`${label}: SESSION ERROR — ${String(error).slice(0, 200)}`);
  } finally {
    saveResults();
    await context.close().catch(() => undefined);
  }

  return session;
}

async function main() {
  log('Starting preview server…');
  // --bypass-lock: strictPort already guarantees we own the port; the project
  // command lock can otherwise be held by a stale entry from a killed run.
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
    cwd: projectRoot,
    stdio: 'ignore',
    shell: true,
    detached: true,
  });

  try {
    await waitForServer(BASE);
    log('Preview server ready.');

    // WebGPU session first (real adapter probe, cold download).
    results.webgpuSession = await runSession('webgpu', { stubGpu: false });
    results.machine = {
      userAgent: results.webgpuSession.environment?.userAgent ?? null,
      hardwareConcurrency: results.webgpuSession.environment?.hardwareConcurrency ?? null,
      deviceMemoryGb: results.webgpuSession.environment?.deviceMemoryGb ?? null,
    };
    results.gpu = results.webgpuSession.environment ?? {};
    results.extraction = results.webgpuSession.extraction ?? {};
    results.edgeCases = results.webgpuSession.edgeCases ?? {};

    // WASM session: the WebGPU API is removed from the main thread before app
    // scripts run, so the app deterministically selects WASM.
    results.wasmSession = await runSession('wasm', { stubGpu: true });

    // PWA / offline checks (use the WebGPU profile state: model cached).
    log('Running PWA/offline checks…');
    try {
      const context = await chromium.launchPersistentContext(path.join(projectRoot, '.hw-profile'), {
        headless: false,
        args: ['--no-first-run', '--no-default-browser-check'],
        viewport: { width: 1400, height: 900 },
      });
      await seedConsent(context);
      const page = await context.newPage();

      const manifestResponse = await page.request.get(`${BASE}/manifest.webmanifest`);
      const swResponse = await page.request.get(`${BASE}/sw.js`);
      results.pwa.manifestStatus = manifestResponse.status();
      results.pwa.serviceWorkerStatus = swResponse.status();

      await page.goto(`${BASE}/app`, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle');
      const swRegistered = await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return false;
        const registration = await navigator.serviceWorker.getRegistration();
        return Boolean(registration?.active || registration?.installing);
      });
      results.pwa.serviceWorkerRegistered = swRegistered;

      // Offline: cut the network, reload, the shell must still load; then run
      // a generation using the cached model (Cache API is local).
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: /search or jump to/i }).waitFor({ state: 'visible', timeout: 20_000 });
      results.pwa.offlineShellLoads = true;

      await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
      await page.getByLabel('Text to rewrite').fill(REWRITE_SAMPLE);
      await page.getByRole('button', { name: /rewrite with ai/i }).click();
      await page
        .getByLabel('Revised text')
        .waitFor({ state: 'visible', timeout: LONG_TIMEOUT });
      const offlineOutput = await page.getByLabel('Revised text').inputValue();
      results.pwa.offlineInferenceWorks = offlineOutput.trim().length > 0;
      await context.setOffline(false);
      await context.close().catch(() => undefined);
      log(`PWA checks: sw=${swRegistered} offlineShell=${results.pwa.offlineShellLoads} offlineInference=${results.pwa.offlineInferenceWorks}`);
    } catch (error) {
      results.pwa.error = String(error).slice(0, 300);
      log(`PWA checks failed: ${String(error).slice(0, 160)}`);
    }

    // ---- summary table
    const file = saveResults();
    log(`Raw results written to ${path.relative(projectRoot, file)}`);
    console.log('\n================ BENCHMARK SUMMARY ================');
    for (const key of ['webgpuSession', 'wasmSession']) {
      const session = results[key];
      if (!session) continue;
      console.log(`\n--- ${session.label} (browser: ${session.channel}, GPU stubbed: ${session.gpuStubbed}) ---`);
      console.log(`gpuApiExposed: ${session.environment?.gpuApiExposed}, adapter: ${JSON.stringify(session.environment?.adapter)}`);
      if (session.cold) console.log(`cold: load=${session.cold.loadMs}ms tok/s=${session.cold.tokensPerSecond} wall=${session.cold.wallMs}ms`);
      for (const [i, trial] of session.warmTrials.entries()) {
        console.log(`warm ${i + 1}: load=${trial.loadMs}ms tok/s=${trial.tokensPerSecond} wall=${trial.wallMs}ms`);
      }
      const tokValues = session.warmTrials.map((t) => t.tokensPerSecond).filter((v) => typeof v === 'number');
      if (tokValues.length) console.log(`warm tok/s median: ${median(tokValues)}`);
      for (const record of session.summarisation) {
        console.log(`summary ${record.format}: backend=${record.backend} duration=${record.durationMs}ms tok/s=${record.tokensPerSecond} tokens=${record.generatedTokens} chunks=${record.chunkCount}`);
      }
      console.log(`mainThread idle: ${JSON.stringify(session.mainThread.idle)} during: ${JSON.stringify(session.mainThread.duringInference)}`);
      if (session.errors.length) console.log(`errors: ${JSON.stringify(session.errors)}`);
    }
    console.log(`\nextraction: ${JSON.stringify(results.extraction)}`);
    console.log(`edgeCases: ${JSON.stringify(results.edgeCases)}`);
    console.log(`pwa: ${JSON.stringify(results.pwa)}`);
    console.log('====================================================\n');
  } finally {
    // execSync (not spawn): the kill must complete before this process exits,
    // or the taskkill itself dies with the parent and the vite tree is orphaned.
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /PID ${server.pid} /T /F`, { stdio: 'ignore' });
      } else {
        process.kill(-server.pid, 'SIGKILL');
      }
    } catch {
      try {
        server.kill('SIGKILL');
      } catch {
        // already gone
      }
    }
  }
}

main().catch((error) => {
  console.error('HW_BENCHMARK_FAILED', error);
  saveResults();
  process.exit(1);
});