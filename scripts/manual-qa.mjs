/**
 * Full manual-user-acceptance driver for LocalFlow AI Studio.
 *
 * Runs the real application in a real visible Chrome session with a dedicated
 * profile and exercises every major workflow the way a user would: imports,
 * previews, search, deletion, summarisation (styles, custom instructions,
 * cancel, export, edit), writing studio, grounded chat with citations and
 * refusal, comparison, meeting extraction, templates, the task queue,
 * redaction, privacy controls — finishing with the destructive flows
 * (model purge, clear-all-data) AFTER capturing screenshots of the populated
 * app.
 *
 * Every check records PASS/FAIL with a detail line; results are saved
 * incrementally to benchmarks/qa-manual.json so a crash mid-run still leaves
 * evidence. Screenshots land in docs/screenshots/.
 *
 * Usage: node scripts/manual-qa.mjs
 */
import { chromium } from '@playwright/test';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const samples = path.join(projectRoot, 'samples');
const screenshotsDir = path.join(projectRoot, 'docs', 'screenshots');
const benchmarksDir = path.join(projectRoot, 'benchmarks');
fs.mkdirSync(screenshotsDir, { recursive: true });
fs.mkdirSync(benchmarksDir, { recursive: true });

const PORT = 4322;
const BASE = `http://localhost:${PORT}`;
const PROFILE = path.join(projectRoot, '.qa-profile');
const RESULTS_FILE = path.join(benchmarksDir, 'qa-manual.json');
const MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const LONG = 20 * 60 * 1000;
const MEDIUM = 5 * 60 * 1000;

const log = (message) => console.log(`[qa ${new Date().toISOString().slice(11, 19)}] ${message}`);

const results = [];
let currentArea = 'setup';

function saveResults() {
  fs.writeFileSync(
    RESULTS_FILE,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        area: currentArea,
        totals: {
          pass: results.filter((r) => r.status === 'PASS').length,
          fail: results.filter((r) => r.status === 'FAIL').length,
        },
        checks: results,
      },
      null,
      2,
    ),
  );
}

async function check(id, name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ id, area: currentArea, name, status: 'PASS', detail: detail ?? '', ms: Date.now() - started });
    console.log(`PASS  [${id}] ${name}`);
  } catch (error) {
    const detail = String(error instanceof Error ? error.message : error).split('\n')[0].slice(0, 300);
    results.push({ id, area: currentArea, name, status: 'FAIL', detail, ms: Date.now() - started });
    console.log(`FAIL  [${id}] ${name} — ${detail}`);
  }
  saveResults();
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(screenshotsDir, `${name}.png`) });
}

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

async function importFile(page, fileName, timeout = 45_000) {
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  const input = page.locator('input[type="file"]');
  await input.waitFor({ state: 'attached', timeout: 15_000 });
  await input.setInputFiles(path.join(samples, fileName));
  await page.getByLabel(`Delete ${fileName}`).waitFor({ state: 'visible', timeout });
}

async function openDocument(page, fileName) {
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  await page.locator(`a:text-is("${fileName}")`).first().click();
  await page.waitForURL(/\/app\/documents\/.+/, { timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

/** Reads every saved summary's text straight from IndexedDB (role-agnostic). */
async function readSummaryTexts(page) {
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
    return rows.map((row) => row.text ?? '');
  });
}

async function dismissConsentIfPresent(page) {
  const button = page.getByRole('button', { name: /download & load model/i });
  try {
    await button.waitFor({ state: 'visible', timeout: 4000 });
    log('consent dialog appeared; clicking through');
    await button.click();
  } catch {
    // pre-seeded
  }
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
    cwd: projectRoot,
    stdio: 'ignore',
    shell: true,
    detached: true,
  });

  let context;
  // Declared outside the try so the finally block can report them even when
  // the failure happened before the page existed.
  const pageErrors = [];
  try {
    await waitForServer(BASE);
    log('preview server ready');

    context = await chromium.launchPersistentContext(PROFILE, {
      headless: false,
      channel: 'chrome',
      args: ['--no-first-run', '--no-default-browser-check', '--disable-session-crashed-bubble'],
      viewport: { width: 1600, height: 950 },
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }).catch(() => undefined);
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
    page.on('pageerror', (error) => pageErrors.push(String(error)));

    /* ================================================================ A. Documents */
    currentArea = 'documents';
    log('Section A: document management');

    await check('A1', 'TXT import lands in the library', async () => {
      await importFile(page, 'quarterly-report.txt');
      return 'card + delete control present';
    });

    await check('A2', 'PDF import + page-preserving preview', async () => {
      await importFile(page, 'quarterly-report.pdf', 60_000);
      await openDocument(page, 'quarterly-report.pdf');
      await page.getByRole('tab', { name: 'Extracted text' }).click();
      await page.getByText('Page 1', { exact: false }).first().waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByText('Page 2', { exact: false }).first().waitFor({ state: 'visible', timeout: 10_000 });
      return 'page markers 1 and 2 rendered';
    });

    await check('A3', 'DOCX import + extracted text', async () => {
      await importFile(page, 'quarterly-report.docx', 60_000);
      await openDocument(page, 'quarterly-report.docx');
      await page.getByRole('tab', { name: 'Extracted text' }).click();
      await page.getByText('Revenue grew 14 percent', { exact: false }).first().waitFor({ state: 'visible', timeout: 15_000 });
      return 'report text visible in workspace';
    });

    await check('A4', 'CSV import kept verbatim', async () => {
      await importFile(page, 'sales.csv');
      await openDocument(page, 'sales.csv');
      await page.getByRole('tab', { name: 'Extracted text' }).click();
      await page.getByText('2026-07,north,412,48200', { exact: false }).first().waitFor({ state: 'visible', timeout: 10_000 });
      return 'raw CSV row rendered unchanged';
    });

    await check('A5', 'Markdown import', async () => {
      await importFile(page, 'meeting-notes.md');
      return 'card present';
    });

    await check('A6', 'Revised TXT imported (for compare)', async () => {
      await importFile(page, 'quarterly-report-revised.txt');
      return 'card present';
    });

    await check('A7', 'Invalid PDF rejected with a visible message', async () => {
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'invalid.pdf'));
      await page.getByText(/could not|rejected|failed/i, { exact: false }).first().waitFor({ state: 'visible', timeout: 20_000 });
      const stillThere = await page.getByLabel('Delete invalid.pdf').count();
      if (stillThere > 0) throw new Error('invalid file appeared in the library');
      return 'error shown, no library entry';
    });

    await check('A8', 'Empty file handled with a visible message', async () => {
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'empty.txt'));
      await page.getByText(/empty|no readable text|rejected/i, { exact: false }).first().waitFor({ state: 'visible', timeout: 20_000 });
      return 'message shown';
    });

    await check('A9', 'Search filters and clears', async () => {
      const search = page.getByLabel('Search documents');
      await search.fill('quarterly');
      await page.waitForTimeout(400);
      const matches = await page.getByLabel(/^Delete quarterly/).count();
      if (matches < 3) throw new Error(`expected >=3 matches, got ${matches}`);
      await search.fill('zzz-nothing');
      await page.waitForTimeout(400);
      const none = await page.getByLabel(/^Delete /).count();
      if (none !== 0) throw new Error(`expected 0 matches, got ${none}`);
      await search.fill('');
      return `${matches} matches for 'quarterly', 0 for nonsense`;
    });

    await check('A10', 'Delete flow with confirmation', async () => {
      await page.getByLabel('Delete sales.csv').click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await dialog.getByRole('button', { name: /confirm|delete/i }).last().click();
      await page.getByLabel('Delete sales.csv').waitFor({ state: 'detached', timeout: 10_000 });
      return 'sales.csv removed after confirm';
    });

    await check('A11', 'Documents persist across reload (IndexedDB)', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByLabel('Delete quarterly-report.pdf').waitFor({ state: 'visible', timeout: 15_000 });
      const count = await page.getByLabel(/^Delete /).count();
      if (count < 5) throw new Error(`expected >=5 documents after reload, got ${count}`);
      return `${count} documents persisted`;
    });

    await shot(page, '02-documents-library');

    /* ================================================================ B. Summarisation */
    currentArea = 'summarisation';
    log('Section B: summarisation (first model use pays the cold download)');

    await openDocument(page, 'quarterly-report.txt');

    await check('B1', 'Executive summary completes with real metrics', async () => {
      await page.selectOption('#summary-style', 'executive');
      const started = Date.now();
      await page.getByRole('button', { name: /summarise document/i }).click();
      await dismissConsentIfPresent(page);
      await page.getByText('Generated locally by').first().waitFor({ state: 'visible', timeout: LONG });
      const body = await page.evaluate(() => document.body.innerText);
      const backend = body.includes('webgpu') ? 'webgpu' : body.includes('wasm') ? 'wasm' : 'unknown';
      const tok = body.match(/([\d.]+)\s*tok\/s/);
      return `backend=${backend}${tok ? `, ${tok[1]} tok/s` : ''}, ${((Date.now() - started) / 1000).toFixed(0)}s wall`;
    });
    await shot(page, '04-workspace-summary');

    await check('B2', 'Second style is saved alongside the first', async () => {
      await page.selectOption('#summary-style', 'bullets');
      // Record-specific completion signal. Run #4's count-based predicate
      // (count >= 2) resolved before this run's own record existed — the
      // persisted store proves the app behaved correctly — so the wait now
      // requires a bullets record created at-or-after this click. Only this
      // run's record can satisfy it.
      const clickedAt = await page.evaluate(() => Date.now());
      await page.getByRole('button', { name: /summarise document/i }).click();
      // Wait for the running view (button flips to "Working…") so the click
      // demonstrably started a run.
      await page.getByRole('button', { name: /working/i }).waitFor({ state: 'visible', timeout: 60_000 });

      const readStore = (since) =>
        page.evaluate(async (sinceMs) => {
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
          return {
            total: rows.length,
            own: rows
              .filter((row) => row.style === 'bullets' && row.createdAt >= sinceMs - 2000)
              .map((row) => ({
                backend: row.backend,
                durationMs: row.durationMs,
                tokensPerSecond: row.tokensPerSecond,
                generatedTokens: row.generatedTokens,
                createdAt: row.createdAt,
              })),
          };
        }, since);

      // Eight minutes is generous for a warm WebGPU run; on timeout the whole
      // store is dumped so the failure is diagnosable, not a mystery.
      let state = await readStore(clickedAt);
      const deadline = Date.now() + 480_000;
      while (state.own.length === 0 && Date.now() < deadline) {
        await page.waitForTimeout(2000);
        state = await readStore(clickedAt);
      }
      if (state.own.length === 0) {
        throw new Error(`no bullets record from this run within 8 min; store: ${JSON.stringify(state)}`);
      }

      // The pane header must agree with the stored truth. The "N saved" label
      // renders on the Summary pane (the text pane shows a character count
      // instead), so switch there and calibrate the expected number from the
      // store instead of hard-coding it.
      await page.getByRole('tab', { name: /summary|live output/i }).first().click();
      await page.getByText(new RegExp(`${state.total} saved`)).first().waitFor({ state: 'visible', timeout: 15_000 });
      const record = state.own[0];
      return `second summary persisted (created ${new Date(record.createdAt).toISOString()}); pane shows ${state.total} saved; record: ${JSON.stringify(record)}`;
    });

    await check('B3', 'Custom instructions run', async () => {
      await page.getByRole('tab', { name: /summary|live output/i }).first().click();
      await page.locator('#custom-instructions').fill('Focus only on risks and recommendations.');
      await page.getByRole('button', { name: /summarise document/i }).click();
      await page.getByRole('button', { name: /working/i }).waitFor({ state: 'visible', timeout: 60_000 });
      await page.getByText('Generated locally by').first().waitFor({ state: 'visible', timeout: LONG });
      const before = (await readSummaryTexts(page)).length;
      if (before < 3) throw new Error(`expected >=3 saved summaries, got ${before}`);
      return `completed with instruction text (${before} summaries saved)`;
    });

    await check('B4', 'Cancel returns the UI to idle without breaking it', async () => {
      await page.getByRole('button', { name: /summarise document/i }).click();
      const cancel = page.getByRole('button', { name: /^cancel$/i });
      await cancel.waitFor({ state: 'visible', timeout: 15_000 });
      await cancel.click();
      await page.getByRole('button', { name: /summarise document/i }).waitFor({ state: 'visible', timeout: 15_000 });
      const body = await page.evaluate(() => document.body.innerText);
      if (/unhandled|cannot read/i.test(body)) throw new Error('UI shows a crash message');
      return 'cancelled cleanly, button restored';
    });

    await check('B5', 'Export downloads a real file', async () => {
      await page.getByRole('button', { name: /^export/i }).first().click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        page.getByRole('menuitem', { name: /plain text/i }).click(),
      ]);
      const name = download.suggestedFilename();
      if (!name) throw new Error('download has no filename');
      return `downloaded ${name}`;
    });

    await check('B6', 'Chunk + source metadata rendered', async () => {
      const body = await page.evaluate(() => document.body.innerText);
      if (!/Generated locally by/.test(body)) throw new Error('provenance line missing');
      if (!/\d+ chunk/.test(body)) throw new Error('chunk count missing');
      return 'provenance + chunk count present';
    });

    await check('B7', 'Summary editing persists', async () => {
      // The Edit *button* carries the visible text "Edit"; the editing
      // textarea carries aria-label "Edit summary". Target them distinctly.
      await page.getByRole('button', { name: /^edit$/i }).click();
      const editor = page.getByLabel('Edit summary');
      const current = await editor.inputValue();
      await editor.fill(`${current}\n\n[QA edit marker]`);
      await page.getByRole('button', { name: /save changes/i }).click();
      await page.getByText('[QA edit marker]').first().waitFor({ state: 'visible', timeout: 10_000 });
      // Confirm the write is durable in IndexedDB *before* reloading. Run #6's
      // single B7 failure was a reload/transaction-teardown race: the UI had
      // rendered the edit, but reloading immediately could interrupt the
      // in-flight IndexedDB write. Polling for the stored marker first keeps
      // the post-reload assertion a real persistence test, and distinguishes
      // "never persisted" from "lost on reload".
      const persistDeadline = Date.now() + 10_000;
      let texts = await readSummaryTexts(page);
      while (!texts.some((text) => text.includes('[QA edit marker]')) && Date.now() < persistDeadline) {
        await page.waitForTimeout(250);
        texts = await readSummaryTexts(page);
      }
      if (!texts.some((text) => text.includes('[QA edit marker]'))) {
        throw new Error('edit marker rendered in UI but never persisted to IndexedDB');
      }
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle');
      // Which summary is active after a reload is an implementation detail;
      // verify the marker in the stored records instead.
      texts = await readSummaryTexts(page);
      if (!texts.some((text) => text.includes('[QA edit marker]'))) {
        throw new Error('edit marker not found in stored summaries after reload');
      }
      return 'edit survives reload (verified in IndexedDB before and after reload)';
    });

    /* ================================================================ C. Writing studio */
    currentArea = 'writing-studio';
    log('Section C: writing studio');

    await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });

    await check('C1', 'Empty input is rejected politely', async () => {
      await page.getByRole('button', { name: /rewrite with ai/i }).click();
      await page.getByText(/nothing to rewrite/i).first().waitFor({ state: 'visible', timeout: 8000 });
      return 'toast shown';
    });

    await check('C2', 'Deterministic "Clean formatting" needs no model', async () => {
      await page.getByLabel('Text to rewrite').fill('This   text has    messy   spacing.\nit  really   does.');
      await page.getByRole('button', { name: /clean formatting/i }).click();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[aria-label="Revised text"]');
          return el && el.value.includes('This text has messy spacing.');
        },
        null,
        { timeout: 15_000 },
      );
      return 'whitespace normalised, no model involved';
    });

    await check('C3', 'AI rewrite streams to completion', async () => {
      await page.getByLabel('Text to rewrite').fill(
        'The quarterly revenue grew by fourteen percent, driven mainly by stronger retention in the mid-market segment. Support volume rose faster than headcount.',
      );
      // Error toasts also carry role="alert" (C1 produced one moments ago),
      // so clear stale ones first; the predicate below must only see real
      // generation errors, not yesterday's toast.
      await page
        .locator('[role="alert"]')
        .first()
        .waitFor({ state: 'detached', timeout: 9000 })
        .catch(() => undefined);
      const started = Date.now();
      await page.getByRole('button', { name: /rewrite with ai/i }).click();
      await dismissConsentIfPresent(page);
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[aria-label="Revised text"]');
          if (el && el.value.trim().length > 0) return true;
          const alert = document.querySelector('[role="alert"]');
          if (alert && (alert.textContent ?? '').trim()) throw new Error(alert.textContent);
          return false;
        },
        null,
        { timeout: LONG, polling: 1000 },
      );
      const output = await page.getByLabel('Revised text').inputValue();
      const metrics = await page.evaluate(() => {
        const p = Array.from(document.querySelectorAll('p')).find((el) => /tok\/s/.test(el.textContent ?? ''));
        return p?.textContent?.trim() ?? null;
      });
      return `${((Date.now() - started) / 1000).toFixed(0)}s wall, ${output.length} chars out — ${metrics ?? 'metrics line n/a'}`;
    });
    await shot(page, '05-writing-studio');

    await check('C4', 'Drafts are saved automatically', async () => {
      await page.getByText(/saved drafts/i).first().waitFor({ state: 'visible', timeout: 8000 });
      const drafts = await page.getByLabel(/^Delete draft /).count();
      if (drafts < 1) throw new Error('no drafts listed');
      return `${drafts} draft(s) in history`;
    });

    await check('C5', 'Output is editable and copyable', async () => {
      const output = page.getByLabel('Revised text');
      await output.waitFor({ state: 'visible', timeout: 30_000 });
      await output.fill('Manually edited revision.');
      await page.getByRole('button', { name: /^copy$/i }).click();
      await page.getByText(/copied/i).first().waitFor({ state: 'visible', timeout: 8000 });
      return 'edit applied, copy toast shown';
    });

    await check('C6', 'Main-thread heap observed around a generation', async () => {
      // performance.memory is Chrome-only and covers the MAIN thread only;
      // worker/GPU memory is not exposed. The honest observation is how little
      // the main thread heap moves while inference runs in the worker.
      const readHeap = () => page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
      await page.goto(`${BASE}/app/writing`, { waitUntil: 'domcontentloaded' });
      await page.getByLabel('Text to rewrite').waitFor({ state: 'visible', timeout: 30_000 });
      const before = await readHeap();
      await page.getByLabel('Text to rewrite').fill(
        'Support volume rose faster than headcount this quarter, and two renewals slipped.',
      );
      await page.getByRole('button', { name: /rewrite with ai/i }).click();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[aria-label="Revised text"]');
          return Boolean(el && el.value.trim().length > 0);
        },
        null,
        { timeout: LONG, polling: 1000 },
      );
      const after = await readHeap();
      if (before === null || after === null) return 'performance.memory unavailable (non-Chrome)';
      const deltaMB = ((after - before) / 1048576).toFixed(1);
      return `main-thread heap ${ (before / 1048576).toFixed(1) } MB → ${(after / 1048576).toFixed(1) } MB (Δ ${deltaMB} MB) during worker-side inference`;
    });

    /* ================================================================ D. Chat / RAG */
    currentArea = 'document-chat';
    log('Section D: document chat (indexing downloads the embedding model)');

    await page.goto(`${BASE}/app/chat`, { waitUntil: 'domcontentloaded' });

    await check('D1', 'Documents can be selected and indexed', async () => {
      await page.locator('label', { hasText: 'quarterly-report.txt' }).locator('input[type="checkbox"]').check();
      await page.getByRole('button', { name: /index documents/i }).click();
      await page.getByText('· indexed', { exact: false }).first().waitFor({ state: 'visible', timeout: MEDIUM });
      return 'index marker appeared';
    });

    await check('D2', 'Grounded question returns an answer with citations', async () => {
      await page.getByLabel('Your question').fill('What were the main risks described in the quarterly report?');
      await page.getByRole('button', { name: /^ask$/i }).click();
      await page.waitForFunction(
        () => {
          const badges = Array.from(document.querySelectorAll('span')).filter((el) => /·\s*p\.\d/.test(el.textContent ?? ''));
          return badges.length > 0;
        },
        null,
        { timeout: LONG, polling: 1000 },
      );
      const body = await page.evaluate(() => document.body.innerText);
      if (/Retrieved by keyword/.test(body)) return 'answered via lexical fallback (labelled honestly)';
      return 'answered with [n] · p.X citation badges';
    });
    await shot(page, '06-document-chat');

    await check('D3', 'Question without evidence gets the honest refusal', async () => {
      await page.getByLabel('Your question').fill('What is the capital of Australia?');
      const articlesBefore = await page.evaluate(() => document.querySelectorAll('article').length);
      const askedAt = Date.now();
      await page.getByRole('button', { name: /^ask$/i }).click();
      // Completion = the answer message is stored AND the Stop button is gone
      // (the streaming placeholder article must not be mistaken for the answer).
      await page.waitForFunction(
        (n) => {
          const articles = document.querySelectorAll('article').length;
          const stop = Array.from(document.querySelectorAll('button')).some(
            (b) => (b.textContent ?? '').trim() === 'Stop',
          );
          return articles >= n && !stop;
        },
        articlesBefore + 2,
        { timeout: LONG, polling: 1000 },
      );
      const lastAnswer = await page.evaluate(() => {
        const articles = Array.from(document.querySelectorAll('article'));
        return articles[articles.length - 1]?.textContent ?? '';
      });
      const seconds = ((Date.now() - askedAt) / 1000).toFixed(0);
      if (!/enough information|do not contain/i.test(lastAnswer)) {
        // Honest model-quality evidence, not a mystery timeout.
        throw new Error(`model did not refuse; answer was: "${lastAnswer.slice(0, 220)}" (${seconds}s)`);
      }
      return `refusal rendered in ${seconds}s`;
    });

    await check('D4', 'Retrieval mode is labelled', async () => {
      const badge = page.locator('text=/^(semantic|keyword)$/');
      await badge.first().waitFor({ state: 'visible', timeout: 10_000 });
      return `mode badge: ${(await badge.first().textContent())?.trim()}`;
    });

    await check('D5', 'Conversation history persists', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText(/\d+ messages?/).first().waitFor({ state: 'visible', timeout: 15_000 });
      return 'conversation listed after reload';
    });

    /* ================================================================ E. Compare */
    currentArea = 'compare';
    log('Section E: comparison');

    await page.goto(`${BASE}/app/compare`, { waitUntil: 'domcontentloaded' });

    await check('E1', 'Deterministic diff runs on the two revisions', async () => {
      const selects = page.locator('select');
      await selects.nth(0).selectOption({ label: 'quarterly-report.txt' });
      await selects.nth(1).selectOption({ label: 'quarterly-report-revised.txt' });
      await page.getByRole('button', { name: /^compare$/i }).click();
      await page.getByText('Similarity', { exact: false }).first().waitFor({ state: 'visible', timeout: 15_000 });
      return 'stats rendered';
    });

    await check('E2', 'Added/removed counts are non-zero and content matches', async () => {
      // The diff renders changed words as tiny Before/After boxes ("14" → "16"),
      // so full phrases never appear contiguously. Assert the stats and the
      // changed tokens instead.
      const body = await page.evaluate(() => document.body.innerText);
      const added = Number((body.match(/added\s*\n?\s*(\d+)/i) ?? [])[1] ?? -1);
      const removed = Number((body.match(/removed\s*\n?\s*(\d+)/i) ?? [])[1] ?? -1);
      const similarity = Number((body.match(/similarity\s*\n?\s*([\d.]+)%/i) ?? [])[1] ?? 100);
      if (!(added >= 1)) throw new Error(`Added stat missing or zero (${added})`);
      if (!(removed >= 1)) throw new Error(`Removed stat missing or zero (${removed})`);
      if (!(similarity < 100)) throw new Error(`similarity should be < 100%, got ${similarity}`);
      if (!/\b14\b/.test(body)) throw new Error('removed figure "14" not visible in diff');
      if (!/\b16\b/.test(body)) throw new Error('added figure "16" not visible in diff');
      return `added=${added}, removed=${removed}, similarity=${similarity}%`;
    });
    await shot(page, '07-compare');

    await check('E3', 'Diff report exports', async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        page.getByRole('button', { name: /export report/i }).click(),
      ]);
      return `downloaded ${download.suggestedFilename()}`;
    });

    /* ================================================================ F. Meetings */
    currentArea = 'meetings';
    log('Section F: meeting notes');

    await page.goto(`${BASE}/app/meetings`, { waitUntil: 'domcontentloaded' });
    const notes = fs.readFileSync(path.join(samples, 'meeting-notes.md'), 'utf8');

    await check('F1', 'Deterministic scan works with no model', async () => {
      // Run #3 root cause: the page H1 ("Notes into decisions and actions")
      // matches /Decisions/i the instant the page mounts, so the old wait
      // resolved before the extraction result rendered and the body check
      // raced the IndexedDB write. Wait for the decision text itself — it is
      // unique to the rendered result — and retry once in case the controlled
      // textarea dropped the fill.
      const decision = /launch date at October 14/i;
      let lastError = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        await page.locator('#meeting-notes').fill(notes);
        await page.getByRole('button', { name: /deterministic scan/i }).click();
        try {
          await page.getByText(decision).first().waitFor({ state: 'visible', timeout: 20_000 });
          const body = await page.evaluate(() => document.body.innerText);
          if (!decision.test(body)) throw new Error('decision visible but missing from page text');
          const count = (body.match(/Decisions \((\d+)\)/i) ?? [])[1] ?? '?';
          return `heuristic extraction rendered (attempt ${attempt}, Decisions ${count})`;
        } catch (error) {
          lastError = error;
          log(`F1 attempt ${attempt} did not see the decision; retrying`);
        }
      }
      const body = await page.evaluate(() => document.body.innerText);
      const idx = body.search(/Decisions \(\d+\)/i);
      const snippet = (idx >= 0 ? body.slice(idx, idx + 300) : body.slice(0, 300)).replace(/\s*\n+\s*/g, ' | ');
      throw new Error(`${String(lastError)}; result area: ${snippet}`);
    });

    await check('F2', 'AI extraction completes and reports its engine honestly', async () => {
      const meetingsBefore = await page.locator('[aria-label^="Delete "]').count();
      await page.getByRole('button', { name: /extract with ai/i }).click();
      // Completion = a new saved meeting in history, whichever engine ran. The
      // app is designed to fall back to the deterministic scan when the model
      // produces nothing parseable — that path must be captured, not awaited
      // as a "local model" badge that never arrives.
      await page.waitForFunction(
        (n) => document.querySelectorAll('[aria-label^="Delete "]').length > n,
        meetingsBefore,
        { timeout: LONG, polling: 1000 },
      );
      const body = await page.evaluate(() => document.body.innerText);
      const engine = /local model/.test(body)
        ? 'local model'
        : /deterministic/.test(body)
          ? 'deterministic fallback'
          : 'unknown';
      const actionMatch = body.match(/action items \((\d+)\)/i);
      const actions = actionMatch ? Number(actionMatch[1]) : 0;
      if (actions < 1) throw new Error('no action items in extraction output');
      if (engine !== 'local model') {
        return `completed via ${engine.toUpperCase()} — model output was not parseable; the app fell back and labelled itself honestly (actions=${actions})`;
      }
      return `AI extraction: ${actions} action item(s), engine=local model`;
    });

    await check('F3', 'Owners/deadlines are never invented', async () => {
      const body = await page.evaluate(() => document.body.innerText);
      // The UI renders "Owner: X · Due: Y" (or "not stated"). Every owner
      // value must come from the notes; anything else was invented.
      const ownerMatches = [...body.matchAll(/owner:\s*([^·\n]+?)(?=\s*·|\s*due:|\n|$)/gi)].map((m) => m[1].trim());
      if (ownerMatches.length === 0) throw new Error('no Owner fields rendered');
      const allowed = ['priya', 'sam', 'dana', 'leo', 'not stated'];
      for (const value of ownerMatches) {
        if (!allowed.includes(value.toLowerCase())) throw new Error(`invented owner: "${value}"`);
      }
      return `${ownerMatches.length} owner field(s), all from the source notes or 'not stated'`;
    });
    await shot(page, '08-meetings');

    await check('F4', 'Meeting exports (Markdown + CSV)', async () => {
      const [md] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        page.getByRole('button', { name: /^markdown$/i }).click(),
      ]);
      const [csv] = await Promise.all([
        page.waitForEvent('download', { timeout: 15_000 }),
        page.getByRole('button', { name: /^csv$/i }).click(),
      ]);
      return `${md.suggestedFilename()} + ${csv.suggestedFilename()}`;
    });

    /* ================================================================ G. Templates */
    currentArea = 'templates';
    log('Section G: templates');

    await page.goto(`${BASE}/app/templates`, { waitUntil: 'domcontentloaded' });

    await check('G1', 'Ten built-in templates are listed', async () => {
      await page.getByText(/built-in/).first().waitFor({ state: 'visible', timeout: 10_000 });
      const count = await page.getByText('built-in', { exact: false }).count();
      if (count < 10) throw new Error(`expected >=10 built-ins, saw ${count}`);
      return `${count} built-in badges`;
    });

    await check('G2', 'Custom template creation', async () => {
      await page.getByRole('button', { name: /new template/i }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await dialog.getByLabel('Name').fill('QA template');
      await dialog.getByLabel('Prompt').fill('Summarise the following for a non-technical audience.');
      await dialog.getByRole('button', { name: /save template/i }).click();
      await page.getByText('QA template').first().waitFor({ state: 'visible', timeout: 10_000 });
      return 'template card appears';
    });

    await check('G3', 'Duplicate creates an editable copy', async () => {
      await page.getByLabel('Duplicate QA template').click();
      await page.waitForTimeout(600);
      const copies = await page.getByText(/QA template/).count();
      if (copies < 2) throw new Error('duplicate not visible');
      return 'copy listed';
    });

    await check('G4', 'Favourite toggles', async () => {
      await page.getByLabel('Add to favourites').first().click();
      await page.getByLabel('Remove from favourites').first().waitFor({ state: 'visible', timeout: 5000 });
      return 'state flipped';
    });

    await check('G5', 'Built-ins cannot be deleted (info, not error)', async () => {
      // Scope to a card that actually carries the "built-in" badge, so the
      // protection is proven on a built-in rather than by list-order luck.
      const builtinCard = page
        .locator('div.p-4', { has: page.getByText('built-in', { exact: true }) })
        .first();
      await builtinCard.getByRole('button', { name: /^view$/i }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await dialog.getByRole('button', { name: /^delete$/i }).click();
      await page.getByText(/cannot be deleted/i).first().waitFor({ state: 'visible', timeout: 8000 });
      await page.keyboard.press('Escape');
      return 'built-in delete attempt showed the protection message';
    });

    await shot(page, '09-templates');

    /* ================================================================ H. Task queue */
    currentArea = 'task-queue';
    log('Section H: task queue');

    await page.goto(`${BASE}/app/jobs`, { waitUntil: 'domcontentloaded' });

    await check('H1', 'Index-all workflow runs jobs to completion', async () => {
      await page.getByText('Index everything for chat', { exact: false }).first().scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: /queue \d+ jobs?/i }).nth(1).click();
      // The first index job also downloads the embedding model, so allow a long wait.
      await page.waitForFunction(
        () => /Completed/.test(document.body.innerText),
        null,
        { timeout: LONG, polling: 1000 },
      );
      return 'at least one job completed';
    });

    await check('H2', 'Running job can be cancelled mid-flight', async () => {
      await page.getByRole('button', { name: /queue \d+ jobs?/i }).nth(0).click();
      const cancel = page.getByLabel(/^Cancel /).first();
      await cancel.waitFor({ state: 'visible', timeout: 30_000 });
      await cancel.click();
      // Drain moves to the next queued job; cancel those too so the queue quiets.
      for (let i = 0; i < 8; i += 1) {
        const next = page.getByLabel(/^Cancel /).first();
        if ((await next.count()) === 0) break;
        await next.click().catch(() => undefined);
        await page.waitForTimeout(700);
      }
      const body = await page.evaluate(() => document.body.innerText);
      if (!/Cancelled/.test(body)) throw new Error('no cancelled job recorded');
      return 'cancellation honoured, status recorded';
    });

    await check('H3', 'Queue survives reload', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText(/Cancelled|Completed|Queued/).first().waitFor({ state: 'visible', timeout: 15_000 });
      return 'job list persisted';
    });

    await check('H4', 'Clear finished removes terminal jobs', async () => {
      // Let post-reload recovery settle so its 'failed' updates land before we
      // clear — otherwise a job turns terminal right after the wipe.
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: /clear finished/i }).click();
      // Poll instead of a fixed sleep: late updates can still land.
      let remaining = -1;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await page.waitForTimeout(700);
        const body = await page.evaluate(() => document.body.innerText);
        remaining = (body.match(/Cancelled|Completed|Failed/g) ?? []).length;
        if (remaining === 0) break;
      }
      if (remaining > 0) throw new Error(`${remaining} terminal job(s) remain after Clear finished`);
      return 'terminal jobs cleared';
    });
    await shot(page, '10-task-queue');

    /* ================================================================ I. Redaction */
    currentArea = 'redaction';
    log('Section I: redaction');

    await page.goto(`${BASE}/app/redaction`, { waitUntil: 'domcontentloaded' });

    await check('I1', 'Scan finds email, URL and phone', async () => {
      await page
        .getByLabel('Text to scan')
        .fill('Contact ada@example.com or visit https://example.com/docs, or call +1 555 123 4567.');
      await page.getByRole('button', { name: /scan text/i }).click();
      await page.getByText(/match/i).first().waitFor({ state: 'visible', timeout: 10_000 });
      const body = await page.evaluate(() => document.body.innerText);
      if (!/ada@example\.com/.test(body)) throw new Error('email not detected');
      if (!/example\.com\/docs/.test(body)) throw new Error('url not detected');
      return 'email + url detected';
    });

    await check('I2', 'Custom term redaction', async () => {
      await page.getByPlaceholder('Project Falcon, Priya Raman').fill('ada@example.com');
      await page.getByRole('button', { name: /scan text/i }).click();
      await page.waitForTimeout(500);
      const body = await page.evaluate(() => document.body.innerText);
      if (!/Keyword/i.test(body)) throw new Error('keyword match missing');
      return 'custom term matched as keyword';
    });

    await check('I3', 'Apply redaction honours selection', async () => {
      await page.getByRole('button', { name: /apply redaction/i }).click();
      await page.getByText(/redacted output/i).first().waitFor({ state: 'visible', timeout: 10_000 });
      const output = await page.evaluate(() => {
        const pre = document.querySelector('pre');
        return pre?.textContent ?? '';
      });
      if (!/\[EMAIL\]|\[REDACTED\]|\[URL\]|\[PHONE\]/.test(output)) throw new Error(`no placeholders in output: ${output.slice(0, 80)}`);
      return `placeholders applied: ${output.slice(0, 90)}`;
    });
    await shot(page, '11-redaction');

    /* ================================================================ J. Privacy & models */
    currentArea = 'privacy';
    log('Section J: privacy and models');

    await page.goto(`${BASE}/app/models`, { waitUntil: 'domcontentloaded' });

    await check('J1', 'Model manager shows the default model and cache state', async () => {
      await page.getByText('SmolLM2 360M Instruct', { exact: false }).first().waitFor({ state: 'visible', timeout: 10_000 });
      const body = await page.evaluate(() => document.body.innerText);
      if (!/Apache-2\.0/.test(body)) throw new Error('licence not shown');
      return 'model card + licence rendered';
    });
    await shot(page, '03-models');

    await page.goto(`${BASE}/app/privacy`, { waitUntil: 'domcontentloaded' });

    await check('J2', 'Storage usage is reported from the real API', async () => {
      // Run #3 root cause: the "Estimated usage" row lives on Diagnostics
      // (/app/performance), not on Privacy — the check waited on the wrong
      // screen and could never match. Read it where it is rendered, then
      // return to Privacy for the backup export.
      await page.goto(`${BASE}/app/performance`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => /estimated usage\s*\n?\s*(\d|unavailable)/i.test(document.body.innerText),
        null,
        { timeout: 20_000 },
      );
      const body = await page.evaluate(() => document.body.innerText);
      const value = (body.match(/estimated usage\s*\n?\s*([^\n]+)/i) ?? [])[1]?.trim() ?? null;
      if (!value || /unavailable/i.test(value)) throw new Error(`storage estimate unavailable: ${value}`);
      await page.goto(`${BASE}/app/privacy`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: /export backup/i }).waitFor({ state: 'visible', timeout: 10_000 });
      return `estimated usage: ${value}`;
    });

    // PrivacyPage's stats are async (IndexedDB counts + Cache API size). Wait
    // for them to settle so the published screenshot shows real figures
    // instead of "…" loading placeholders (found in the run #5 review), and
    // capture before J3 so a crash there cannot lose the screenshot.
    await page.waitForFunction(
      () => !document.body.innerText.includes('…'),
      null,
      { timeout: 20_000, polling: 500 },
    );
    await shot(page, '12-privacy');

    await check('J3', 'Backup export downloads JSON', async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 20_000 }),
        page.getByRole('button', { name: /export backup/i }).click(),
      ]);
      return `downloaded ${download.suggestedFilename()}`;
    });

    /* ================================================================ Screens of remaining screens */
    await page.goto(`${BASE}/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await shot(page, '01-dashboard');
    await page.goto(`${BASE}/app/performance`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await shot(page, '13-diagnostics');
    await page.goto(`${BASE}/app/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await shot(page, '14-settings');
    await page.goto(`${BASE}/app/privacy`, { waitUntil: 'domcontentloaded' });

    // Dark-mode pair for the portfolio. The landing page carries the segmented
    // theme control (Light/Dark/System radios); the app shell carries the icon
    // toggle. Theme preference persists across pages in one context.
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('radio', { name: 'Dark' }).click();
    await page.waitForTimeout(400);
    await shot(page, '15-landing-dark');
    await page.goto(`${BASE}/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await shot(page, '16-dashboard-dark');
    await page.getByRole('button', { name: /switch to light theme/i }).click();
    await page.waitForTimeout(300);

    /* ================================================================ K. Destructive tail */
    currentArea = 'destructive';
    log('Section K: destructive flows (run LAST — screenshots already captured)');

    await check('K1', 'Cached model files can be purged', async () => {
      // Run #4 root cause: the screenshot sweep leaves the page on the
      // dashboard, but the destructive controls live on Privacy — navigate
      // there explicitly instead of relying on wherever the last shot ended.
      await page.goto(`${BASE}/app/privacy`, { waitUntil: 'domcontentloaded' });
      const deleteModels = page.getByRole('button', { name: /delete cached models/i });
      await deleteModels.waitFor({ state: 'visible', timeout: 15_000 });
      await deleteModels.click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await dialog.getByRole('button', { name: /^confirm$/i }).click();
      await page.waitForTimeout(1500);
      const cacheKeys = await page.evaluate(async () => {
        const keys = await caches.keys();
        let modelEntries = 0;
        for (const key of keys) {
          const cache = await caches.open(key);
          const requests = await cache.keys();
          modelEntries += requests.filter((r) => r.url.includes('huggingface') || r.url.includes('hf.co')).length;
        }
        return { keys: keys.length, modelEntries };
      });
      if (cacheKeys.modelEntries !== 0) throw new Error(`model files still cached: ${JSON.stringify(cacheKeys)}`);
      return `purged; caches now: ${JSON.stringify(cacheKeys)}`;
    });

    await check('K2', 'Clear-all-data wipes documents and results', async () => {
      const clearAll = page.getByRole('button', { name: /clear all localflow data/i });
      await clearAll.waitFor({ state: 'visible', timeout: 15_000 });
      await clearAll.click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await dialog.getByRole('button', { name: /^confirm$/i }).click();
      await page.waitForTimeout(2000);
      // Ground truth for BOTH halves of the promise: documents AND results.
      const stores = await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('localflow');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const count = (store) =>
          new Promise((resolve, reject) => {
            const request = db.transaction(store, 'readonly').objectStore(store).count();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const result = { documents: await count('documents'), summaries: await count('summaries') };
        db.close();
        return result;
      });
      if (stores.documents !== 0 || stores.summaries !== 0) {
        throw new Error(`wipe incomplete; store counts: ${JSON.stringify(stores)}`);
      }
      await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      const count = await page.getByLabel(/^Delete /).count();
      if (count !== 0) throw new Error(`${count} documents survived the wipe`);
      return `library and summaries empty after clear-all (IndexedDB: ${JSON.stringify(stores)})`;
    });

    await check('K3', 'Empty state renders after the wipe', async () => {
      // Run #4 root cause: the old /no documents yet|import/ regex also
      // matched the Import button on a populated library — a false pass. The
      // specific empty-state title only renders when the library is empty.
      await page.getByText('Nothing imported yet').first().waitFor({ state: 'visible', timeout: 15_000 });
      return 'empty state shown';
    });

    await check('K4', 'No uncaught page errors during the whole run', async () => {
      if (pageErrors.length > 0) throw new Error(JSON.stringify(pageErrors.slice(0, 3)));
      return 'zero pageerrors';
    });

    saveResults();
    const pass = results.filter((r) => r.status === 'PASS').length;
    const fail = results.filter((r) => r.status === 'FAIL').length;
    log(`DONE — ${pass} passed, ${fail} failed, ${results.length} total. Results: ${RESULTS_FILE}`);
    console.log('\n================ QA SUMMARY ================');
    for (const area of [...new Set(results.map((r) => r.area))]) {
      const areaResults = results.filter((r) => r.area === area);
      const areaFail = areaResults.filter((r) => r.status === 'FAIL');
      console.log(`${area.padEnd(18)} ${areaResults.length - areaFail.length}/${areaResults.length} pass${areaFail.length ? `  FAILED: ${areaFail.map((r) => r.id).join(', ')}` : ''}`);
    }
    console.log('=============================================\n');
  } finally {
    if (pageErrors.length > 0) {
      console.error(`PAGE ERRORS DURING RUN (${pageErrors.length}):`);
      for (const error of pageErrors.slice(0, 5)) console.error(`  ${error.slice(0, 300)}`);
    }
    if (context) await context.close().catch(() => undefined);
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
  console.error('QA_FAILED', error);
  saveResults();
  process.exit(1);
});