/**
 * Verifies the generated sample fixtures parse with the exact libraries the
 * app uses (pdfjs-dist for PDF, mammoth for DOCX). Runs in Node; the app runs
 * the same code in its document worker.
 *
 * Usage: node scripts/verify-fixtures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const samples = path.resolve(here, '..', 'samples');

let failures = 0;
const check = (label, condition, detail = '') => {
  if (condition) {
    console.log(`PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${label} ${detail}`);
  }
};

/* --------------------------------------------------------------------- PDF */

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const pdfBytes = new Uint8Array(fs.readFileSync(path.join(samples, 'quarterly-report.pdf')));
// standardFontDataUrl is only needed for font rendering; text extraction works
// without it (pdfjs logs a benign warning in Node).
const loadingTask = pdfjs.getDocument({ data: pdfBytes, isEvalSupported: false });
const pdfDoc = await loadingTask.promise;

check('PDF is multi-page (>= 2)', pdfDoc.numPages >= 2, `(got ${pdfDoc.numPages})`);

let pdfText = '';
const perPageLengths = [];
for (let i = 1; i <= pdfDoc.numPages; i += 1) {
  const page = await pdfDoc.getPage(i);
  const content = await page.getTextContent();
  const pageText = content.items.map((item) => item.str).join(' ');
  perPageLengths.push(pageText.length);
  pdfText += `${pageText}\n`;
  // Cleanup so the browser can release the page.
  page.cleanup();
}
await loadingTask.destroy();

check('PDF contains the revenue sentence', pdfText.includes('Revenue grew 14 percent'));
check('PDF contains the recommendations section', pdfText.includes('Recommendations'));
check(
  'every page carries text',
  perPageLengths.length >= 2 && perPageLengths.every((len) => len > 200),
  JSON.stringify(perPageLengths),
);

/* -------------------------------------------------------------------- DOCX */

const mammoth = (await import('mammoth')).default;
const docxResult = await mammoth.extractRawText({ path: path.join(samples, 'quarterly-report.docx') });
const docxText = docxResult.value;

check('DOCX contains the revenue sentence', docxText.includes('Revenue grew 14 percent'));
check('DOCX contains the recommendations section', docxText.includes('Recommendations'));
check('DOCX extraction has no errors', docxResult.messages.length === 0, JSON.stringify(docxResult.messages));

/* ------------------------------------------------------- invalid-file path */

let rejected = false;
try {
  const broken = new Uint8Array(fs.readFileSync(path.join(samples, 'invalid.pdf')));
  const task = pdfjs.getDocument({ data: broken, isEvalSupported: false });
  const doc = await task.promise;
  await task.destroy();
  void doc;
} catch {
  rejected = true;
}
check('invalid.pdf is rejected by the parser', rejected);

/* ------------------------------------------------------------- plain files */

const txt = fs.readFileSync(path.join(samples, 'quarterly-report.txt'), 'utf8');
check('TXT matches PDF content anchor', txt.includes('Revenue grew 14 percent'));
const revised = fs.readFileSync(path.join(samples, 'quarterly-report-revised.txt'), 'utf8');
check('Revised TXT differs from original', revised !== txt && revised.includes('Revenue grew 16 percent'));

console.log(failures === 0 ? 'ALL FIXTURE CHECKS PASSED' : `${failures} FIXTURE CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);