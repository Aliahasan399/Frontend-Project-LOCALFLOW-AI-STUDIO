/**
 * Real-inference verification for LocalFlow AI Studio.
 *
 * Drives the actual Writing Studio UI in headless Chromium: it imports no
 * file, types a short paragraph, asks for a rewrite, and lets the app download
 * the default model from Hugging Face and run inference locally. Everything it
 * reports is measured from the running app — nothing is fabricated.
 *
 * Evidence captured:
 *   - the external network requests (proves the model download + the privacy
 *     boundary: only huggingface.co, nothing else leaves the browser),
 *   - the tokens-per-second and duration the app itself computes,
 *   - the generated text,
 *   - whether WebGPU is exposed by this browser (WebGPU is used when present,
 *     otherwise the app falls back to WASM and says so).
 *
 * Consent is pre-seeded into localStorage for the default model. This script is
 * a test harness, not a user; the consent gate itself is unit-tested and is
 * still enforced for real users in the UI.
 *
 * Usage: node scripts/verify-inference.mjs
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const PORT = 4318;
const BASE = `http://localhost:${PORT}`;
const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const TERMS_VERSION = 1;
const PROFILE_DIR = path.join(projectRoot, '.verify-profile');
const OVERALL_TIMEOUT_MS = 20 * 60 * 1000;

const log = (message) => console.log(`[verify ${new Date().toISOString()}] ${message}`);

async function waitForServer(url, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Preview server did not become ready at ${url}`);
}

async function main() {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  log('Starting vite preview server…');
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: projectRoot,
    stdio: 'ignore',
    shell: true,
    // Own process group so the whole tree can be killed on cleanup.
    detached: true,
  });

  let context;
  try {
    await waitForServer(BASE);
    log('Preview server ready.');

    context = await chromium.launchPersistentContext(PROFILE_DIR, { headless: true });
    const page = await context.newPage();

    // Pre-seed consent before any application script runs.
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
          // Storage may be unavailable in exotic contexts; the fallback below covers it.
        }
      },
      [MODEL_ID, TERMS_VERSION],
    );

    // Network evidence: every non-localhost request, plus approximate bytes.
    const externalRequests = [];
    let approximateBytes = 0;
    page.on('request', (request) => {
      try {
        const host = new URL(request.url()).host;
        if (!host.includes('localhost') && !host.includes('127.0.0.1')) {
          externalRequests.push({ host, url: request.url() });
        }
      } catch {
        // Ignore malformed URLs.
      }
    });
    page.on('response', (response) => {
      try {
        const host = new URL(response.url()).host;
        if (host.includes('localhost') || host.includes('127.0.0.1')) return;
        const length = Number(response.headers()['content-length'] ?? 0);
        if (Number.isFinite(length)) approximateBytes += length;
      } catch {
        // Ignore.
      }
    });

    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(String(error)));

    const webgpuAvailable = await page
      .evaluate(() => 'gpu' in navigator)
      .catch(() => false);
    log(`WebGPU exposed by this browser: ${webgpuAvailable}`);

    log('Opening the writing studio…');
    await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
    await page.getByLabel('Text to rewrite').waitFor({ state: 'visible', timeout: 30_000 });

    const sample =
      'The quarterly revenue grew by fourteen percent, driven mainly by stronger retention in the ' +
      'mid-market segment. Support volume rose faster than headcount, and two enterprise renewals ' +
      'slipped into the next period.';
    await page.getByLabel('Text to rewrite').fill(sample);

    log('Requesting a rewrite with the local model…');
    const startedAt = Date.now();
    await page.getByRole('button', { name: /rewrite with ai/i }).click();

    // Fallback: if consent did not pre-seed, the dialog appears; click through it.
    const consentButton = page.getByRole('button', { name: /download & load model/i });
    try {
      await consentButton.waitFor({ state: 'visible', timeout: 5000 });
      log('Consent dialog appeared; clicking "Download & Load Model" (harness consent).');
      await consentButton.click();
    } catch {
      log('No consent dialog — pre-seeded consent accepted.');
    }

    log('Waiting for inference to finish (model download + generation)…');
    const handle = await page.waitForFunction(
      () => {
        const textarea = document.querySelector('[aria-label="Revised text"]');
        if (textarea && textarea.value.trim().length > 0) return 'done';
        const alert = document.querySelector('[role="alert"]');
        if (alert && (alert.textContent ?? '').trim().length > 0) return 'error';
        return false;
      },
      null,
      { timeout: OVERALL_TIMEOUT_MS, polling: 1000 },
    );
    const outcome = await handle.jsonValue();
    const elapsedMs = Date.now() - startedAt;

    const result = {
      model: MODEL_ID,
      webgpuAvailable,
      expectedBackend: webgpuAvailable ? 'webgpu (WASM fallback possible)' : 'wasm',
      outcome,
      elapsedMs,
      consoleErrors: consoleErrors.slice(0, 10),
      externalHosts: [...new Set(externalRequests.map((entry) => entry.host))],
      externalRequestCount: externalRequests.length,
      externalRequests: externalRequests.slice(0, 40),
      approximateDownloadedBytes: approximateBytes,
    };

    if (outcome === 'done') {
      result.output = (await page.getByLabel('Revised text').inputValue()).slice(0, 400);
      result.metricsLine = await page.evaluate(() => {
        const paragraphs = Array.from(document.querySelectorAll('p'));
        const metric =
          paragraphs.find((p) => /tok\/s/.test(p.textContent ?? '')) ??
          paragraphs.find((p) => /Clarity/.test(p.textContent ?? ''));
        return metric ? (metric.textContent ?? '').trim() : null;
      });
      result.tokensPerSecond = result.metricsLine
        ? (result.metricsLine.match(/([\d.]+)\s*tok\/s/) ?? [])[1] ?? null
        : null;
    } else if (outcome === 'error') {
      result.error = await page.evaluate(() => {
        const alert = document.querySelector('[role="alert"]');
        return alert ? (alert.textContent ?? '').trim() : 'Unknown error';
      });
    }

    console.log('VERIFY_RESULT_JSON_START');
    console.log(JSON.stringify(result, null, 2));
    console.log('VERIFY_RESULT_JSON_END');
  } finally {
    if (context) await context.close().catch(() => undefined);
    // Kill the whole process tree. `server.kill()` alone only stops the
    // shell/npx wrapper on Windows and would orphan the vite process still
    // holding the port (and Vite's command lock).
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        process.kill(-server.pid, 'SIGKILL');
      }
    } catch {
      try {
        server.kill('SIGKILL');
      } catch {
        // Already exited.
      }
    }
  }
}

main().catch((error) => {
  console.error('VERIFY_FAILED', error);
  process.exit(1);
});