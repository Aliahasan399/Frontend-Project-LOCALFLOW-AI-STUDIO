/**
 * Fast UI-level import verification: pushes every sample fixture through the
 * real import flow (file input → document worker → IndexedDB → library card)
 * and reports pass/fail per format, including the graceful-handling cases.
 *
 * Usage: node scripts/ui-import-check.mjs
 */
import { chromium } from '@playwright/test';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const samples = path.join(projectRoot, 'samples');
const PORT = 4321;
const BASE = `http://localhost:${PORT}`;
const PROFILE = path.join(projectRoot, '.import-check-profile');

const log = (message) => console.log(`[import-check] ${message}`);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], {
  cwd: projectRoot,
  stdio: 'ignore',
  shell: true,
  detached: true,
});

let failures = 0;
const check = (label, ok, detail = '') => {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failures += 1;
    console.log(`FAIL  ${label} ${detail}`);
  }
};

async function waitForServer(url, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('preview server did not start');
}

try {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  await waitForServer(BASE);
  log('preview server ready');

  const context = await chromium.launchPersistentContext(PROFILE, { headless: true });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);

  const consoleErrors = [];
  page.on('pageerror', (error) => consoleErrors.push(String(error)));

  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });

  for (const fileName of ['quarterly-report.txt', 'quarterly-report.pdf', 'quarterly-report.docx', 'sales.csv', 'meeting-notes.md']) {
    const startedAt = Date.now();
    await page.locator('input[type="file"]').setInputFiles(path.join(samples, fileName));
    try {
      await page.getByLabel(`Delete ${fileName}`).waitFor({ state: 'visible', timeout: 30_000 });
      check(`${fileName} imports into the library`, true, `(${Date.now() - startedAt}ms)`);
    } catch {
      // Capture whatever error surface the app showed.
      const errorText = await page
        .getByText(/could not|rejected|failed|error/i, { exact: false })
        .first()
        .textContent({ timeout: 3000 })
        .catch(() => '(no error surface found)');
      check(`${fileName} imports into the library`, false, `— app showed: ${String(errorText).slice(0, 160)}`);
    }
  }

  // Open the DOCX workspace and confirm real text landed in IndexedDB.
  try {
    await page.locator('a:text-is("quarterly-report.docx")').first().click();
    await page.waitForURL(/\/app\/documents\/.+/, { timeout: 10_000 });
    // The workspace opens on the Summary pane; extracted text lives under its tab.
    await page.getByRole('tab', { name: 'Extracted text' }).click();
    await page.getByText('Revenue grew 14 percent', { exact: false }).first().waitFor({ state: 'visible', timeout: 15_000 });
    check('DOCX workspace shows extracted report text', true);
  } catch (error) {
    check('DOCX workspace shows extracted report text', false, String(error).split('\n')[0].slice(0, 140));
  }

  // Graceful handling: invalid PDF.
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'invalid.pdf'));
  try {
    await page
      .getByText(/could not|rejected|failed/i, { exact: false })
      .first()
      .waitFor({ state: 'visible', timeout: 20_000 });
    check('invalid.pdf is rejected with a visible message', true);
  } catch {
    check('invalid.pdf is rejected with a visible message', false);
  }

  // Graceful handling: empty file.
  await page.goto(`${BASE}/app/documents`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="file"]').setInputFiles(path.join(samples, 'empty.txt'));
  try {
    await page
      .getByText(/empty|no readable text|rejected/i, { exact: false })
      .first()
      .waitFor({ state: 'visible', timeout: 20_000 });
    check('empty.txt is handled with a visible message', true);
  } catch {
    check('empty.txt is handled with a visible message', false);
  }

  check('no uncaught page errors during import flows', consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 3)));

  await context.close();
} catch (error) {
  failures += 1;
  console.log(`FAIL  harness error: ${String(error).slice(0, 300)}`);
} finally {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  // execSync (not spawn): the kill must complete before this process exits.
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

console.log(failures === 0 ? 'ALL IMPORT CHECKS PASSED' : `${failures} IMPORT CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);