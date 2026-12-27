/**
 * Cold- and warm-load timing for the default model, read from the app's own
 * runtime record (the Diagnostics "Last load" figure), after the runtime-store
 * fix that made every load path mark the session ready.
 *
 * Reuses the hardware benchmark's Chrome profile (.hw-profile) so the warm
 * trials hit the Cache API instead of the network. The cold trial clears the
 * caches first, so it measures the true first-use experience (download +
 * initialise).
 *
 * Usage: node scripts/measure-load-times.mjs
 */
import { chromium } from '@playwright/test';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const benchmarksDir = path.join(projectRoot, 'benchmarks');
fs.mkdirSync(benchmarksDir, { recursive: true });

const PORT = 4323;
const BASE = `http://localhost:${PORT}`;
const PROFILE = path.join(projectRoot, '.hw-profile');
const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const LONG = 20 * 60 * 1000;
const SAMPLE =
  'The quarterly revenue grew by fourteen percent, driven mainly by stronger retention in the mid-market segment.';

const log = (message) => console.log(`[load ${new Date().toISOString().slice(11, 19)}] ${message}`);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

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
  throw new Error('preview server did not start');
}

/**
 * Parse the app's formatted duration text back to milliseconds.
 * formatDuration renders: "X ms" | "X.XX s" | "Xm Ys" | "Not measured".
 */
function parseDurationText(text) {
  if (!text || /not measured|unavailable/i.test(text)) return null;
  const ms = text.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (ms) return Number.parseFloat(ms[1]);
  const s = text.match(/^(\d+(?:\.\d+)?)\s*s$/i);
  if (s) return Number.parseFloat(s[1]) * 1000;
  const minutes = text.match(/^(\d+)m\s*(\d+(?:\.\d+)?)s$/i);
  if (minutes) return Number.parseInt(minutes[1], 10) * 60000 + Number.parseFloat(minutes[2]) * 1000;
  return null;
}

/** SPA-navigate to Diagnostics and read the app's own load-duration figure. */
async function readDiagnostics(page) {
  // Navigate inside the SPA. A full page.goto would reset the in-memory model
  // runtime (the store is deliberately not persisted), erasing the figures
  // being measured. NB: `a:text-is("Diagnostics")` matches nothing here —
  // Playwright's text engine picks the smallest element (the inner <span>),
  // and the anchor also contains the nav icon — so select by href.
  await page.locator('a[href="/app/performance"]').first().click();
  await page.waitForURL(/\/app\/performance/);
  await page.getByText('Inference backend').first().waitFor({ state: 'visible', timeout: 20_000 });
  return page.evaluate(() => {
    const body = document.body.innerText;
    const backendMatch = body.match(/Inference backend\s*\n?\s*(webgpu|wasm|None loaded)/i);
    // The load figure lives in the "Cold model load" metric: the label <p> and
    // the value <p> are siblings inside the metric card.
    const labelP = Array.from(document.querySelectorAll('p')).find(
      (p) => (p.textContent ?? '').trim().toLowerCase() === 'cold model load',
    );
    return {
      backend: backendMatch ? backendMatch[1] : null,
      loadText: labelP?.nextElementSibling?.textContent?.trim() ?? null,
    };
  }).then((raw) => ({ backend: raw.backend, loadText: raw.loadText, loadMs: parseDurationText(raw.loadText) }));
}

async function generationTrial(page) {
  await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Text to rewrite').waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByLabel('Text to rewrite').fill(SAMPLE);

  const startedAt = Date.now();
  await page.getByRole('button', { name: /rewrite with ai/i }).click();
  await page.waitForFunction(
    () => {
      const textarea = document.querySelector('[aria-label="Revised text"]');
      if (textarea && textarea.value.trim().length > 0) return true;
      const alert = document.querySelector('[role="alert"]');
      return Boolean(alert && (alert.textContent ?? '').trim());
    },
    null,
    { timeout: LONG, polling: 1000 },
  );
  const wallMs = Date.now() - startedAt;
  const metrics = await page.evaluate(() => {
    const p = Array.from(document.querySelectorAll('p')).find((el) => /tok\/s/.test(el.textContent ?? ''));
    return p?.textContent?.trim() ?? null;
  });
  const tokensPerSecond = metrics ? Number((metrics.match(/([\d.]+)\s*tok\/s/) ?? [])[1]) : null;
  return { wallMs, tokensPerSecond, metrics };
}

async function main() {
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
    cwd: projectRoot,
    stdio: 'ignore',
    shell: true,
    detached: true,
  });

  const output = { generatedAt: new Date().toISOString(), warmTrials: [], coldTrial: null, sanityWarm: null };
  let context;

  try {
    await waitForServer(BASE);
    log('preview server ready');

    context = await chromium.launchPersistentContext(PROFILE, {
      headless: false,
      channel: 'chrome',
      args: ['--no-first-run', '--no-default-browser-check', '--disable-session-crashed-bubble'],
      viewport: { width: 1400, height: 900 },
    });
    await context.addInitScript(
      ([modelId]) => {
        try {
          localStorage.setItem(
            'localflow.model-consent',
            JSON.stringify({
              state: { records: { [modelId]: { modelId, termsVersion: 1, acceptedAt: Date.now() } } },
              version: 1,
            }),
          );
        } catch {
          // ignore
        }
      },
      [MODEL_ID],
    );

    const page = await context.newPage();
    page.setDefaultTimeout(30_000);

    // ---- warm trials (model cached in the profile)
    for (let trial = 1; trial <= 3; trial += 1) {
      log(`warm trial ${trial}/3…`);
      const generation = await generationTrial(page);
      const diagnostics = await readDiagnostics(page);
      output.warmTrials.push({ trial, ...generation, ...diagnostics });
      log(`warm ${trial}: load=${diagnostics.loadMs}ms backend=${diagnostics.backend} tok/s=${generation.tokensPerSecond}`);
    }

    // ---- cold trial (caches cleared: download + initialise)
    log('clearing caches for the cold trial…');
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    });
    log('cold trial: first-use generation (includes the full download)…');
    const coldGeneration = await generationTrial(page);
    const coldDiagnostics = await readDiagnostics(page);
    output.coldTrial = { ...coldGeneration, ...coldDiagnostics };
    log(`cold: load=${coldDiagnostics.loadMs}ms backend=${coldDiagnostics.backend} tok/s=${coldGeneration.tokensPerSecond}`);

    // ---- sanity: warm again immediately after the cold download
    const sanityGeneration = await generationTrial(page);
    const sanityDiagnostics = await readDiagnostics(page);
    output.sanityWarm = { ...sanityGeneration, ...sanityDiagnostics };
    log(`sanity warm: load=${sanityDiagnostics.loadMs}ms`);

    const warmLoads = output.warmTrials.map((t) => t.loadMs).filter((v) => typeof v === 'number');
    output.summary = {
      warmLoadMedianMs: warmLoads.length ? median(warmLoads) : null,
      coldLoadMs: output.coldTrial?.loadMs ?? null,
      backend: output.warmTrials[0]?.backend ?? output.coldTrial?.backend ?? null,
    };

    const file = path.join(benchmarksDir, 'load-times.json');
    fs.writeFileSync(file, JSON.stringify(output, null, 2));
    log(`results written to ${path.relative(projectRoot, file)}`);
    console.log(`\nLOAD TIMING SUMMARY\nwarm median: ${output.summary.warmLoadMedianMs} ms\ncold: ${output.summary.coldLoadMs} ms\nbackend: ${output.summary.backend}\n`);
  } finally {
    if (context) await context.close().catch(() => undefined);
    // execSync (not spawn): the kill must complete before this process exits,
    // or the vite tree is orphaned holding the port and Vite's command lock.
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
  console.error('LOAD_MEASURE_FAILED', error);
  process.exit(1);
});