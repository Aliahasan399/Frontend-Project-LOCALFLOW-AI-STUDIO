/// <reference lib="webworker" />
/**
 * Document extraction worker.
 *
 * Heavy parsing (PDF.js, Mammoth) never touches the UI thread. The worker
 * also does whitespace normalisation so the main thread only receives
 * finished text plus honest warnings.
 *
 * PDF.js 6 lifecycle notes:
 *  - `getDocument()` returns a PDFDocumentLoadingTask. The document itself is
 *    reached through `loadingTask.promise`.
 *  - Destruction belongs to the loading task, not the document proxy. Calling
 *    `loadingTask.destroy()` aborts in-flight fetches, frees the internal PDF
 *    worker and releases page resources, in that order.
 *  - Every exit path (success, parse failure, password failure, cancellation)
 *    destroys the loading task exactly once.
 */
import type { DocumentWorkerRequest, DocumentWorkerResponse } from '@/workers/workers.protocol';
import type { DocumentKind, ExtractedPage, ExtractionWarning } from '@/core/types';
import { finalizeExtraction } from '@/core/documents/normalize';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';

const scope = self as unknown as DedicatedWorkerGlobalScope;

/** Request ids the UI has asked us to abandon. */
const cancelled = new Set<string>();

function reply(message: DocumentWorkerResponse): void {
  scope.postMessage(message);
}

function isCancelled(requestId: string): boolean {
  return cancelled.has(requestId);
}

function cancellationError(): Error {
  const error = new Error('Extraction cancelled.');
  error.name = 'ExtractionCancelledError';
  return error;
}

async function decodeText(buffer: ArrayBuffer): Promise<{ text: string; encodingFallback: boolean }> {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return { text: decoder.decode(buffer), encodingFallback: false };
  } catch {
    // Older exports are often windows-1252; decoding with replacement characters
    // is better than rejecting a file the user can plainly read.
    const decoder = new TextDecoder('windows-1252');
    return { text: decoder.decode(buffer), encodingFallback: true };
  }
}

/* -------------------------------------------------------------------------- PDF */

/**
 * PDF.js exposes text as independently positioned runs. Joining them blindly
 * collapses headings into prose, so we start a new line whenever the baseline
 * moves by more than a couple of units and honour the `hasEOL` flag the
 * content stream already provides.
 */
function runsToText(items: readonly TextItem[]): string {
  const lines: string[] = [];
  let current = '';
  let previousY: number | null = null;

  for (const item of items) {
    const y = item.transform[5];

    if (typeof y === 'number' && previousY !== null && Math.abs(y - previousY) > 2) {
      if (current.trim()) lines.push(current.trim());
      current = '';
    }

    current += item.str;

    if (item.hasEOL) {
      if (current.trim()) lines.push(current.trim());
      current = '';
    }

    previousY = typeof y === 'number' ? y : null;
  }

  if (current.trim()) lines.push(current.trim());
  return lines.join('\n');
}

/**
 * Marked-content entries carry no text. Narrowing on `'str' in item` gives the
 * compiler a real TextItem rather than a structural guess.
 */
function textItemsOnly(content: TextContent): TextItem[] {
  return content.items.filter((item): item is TextItem => 'str' in item);
}

function isPasswordError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  // PDF.js uses PasswordException with name "PasswordException" or a
  // "No password given" message when the onPassword callback is absent.
  return error.name === 'PasswordException' || /password/i.test(error.message);
}

async function extractPdf(
  requestId: string,
  file: File,
): Promise<{ pages: ExtractedPage[]; warnings: ExtractionWarning[] }> {
  const pdfjs = await import('pdfjs-dist');

  // The worker script is bundled by Vite and served from our own origin, so the
  // version always matches the library that created the loading task.
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);

  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: false,
    disableFontFace: true,
  });

  const warnings: ExtractionWarning[] = [];
  const pages: ExtractedPage[] = [];

  try {
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      if (isCancelled(requestId)) throw cancellationError();

      reply({
        type: 'document/progress',
        requestId,
        stage: `Reading page ${pageNumber} of ${totalPages}`,
        page: pageNumber,
        totalPages,
      });

      // Sequential extraction is deliberate: 200-page reports otherwise open
      // dozens of page objects at once and spike memory on integrated GPUs.
      const page = await pdf.getPage(pageNumber);

      try {
        const content = await page.getTextContent();
        const text = runsToText(textItemsOnly(content));

        if (!text.trim()) {
          warnings.push({
            code: 'no-text-layer',
            message: `Page ${pageNumber} has no selectable text. It is likely a scan; OCR is not supported yet.`,
            page: pageNumber,
          });
        }

        pages.push({ number: pageNumber, text, empty: !text.trim() });
      } finally {
        // Releases the page's operator list and font cache in the worker.
        page.cleanup();
      }
    }

    return { pages, warnings };
  } catch (error) {
    if (error instanceof Error && error.name === 'ExtractionCancelledError') throw error;

    if (isPasswordError(error)) {
      const passwordError = new Error(
        'This PDF is password protected. Remove the password in a PDF reader and import it again.',
      );
      passwordError.name = 'PasswordProtectedError';
      throw passwordError;
    }

    throw error;
  } finally {
    // `destroy()` is idempotent and also clears outstanding page operations, so
    // this is safe even when the loop above threw on page three.
    await loadingTask.destroy().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------------- DOCX */

async function extractDocx(
  requestId: string,
  file: File,
): Promise<{ pages: ExtractedPage[]; warnings: ExtractionWarning[] }> {
  reply({ type: 'document/progress', requestId, stage: 'Converting DOCX to text' });

  const mammoth = await import('mammoth/mammoth.browser.js');
  const buffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });

  // Convert the semantic HTML Mammoth produces into plain text. We never keep
  // the HTML: imported HTML is untrusted and rendering it is unnecessary here.
  const container = new DOMParser().parseFromString(result.value, 'text/html');
  const blocks: string[] = [];

  for (const element of Array.from(
    container.body.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,td,th'),
  )) {
    const text = element.textContent?.trim();
    if (!text) continue;
    const tag = element.tagName.toLowerCase();

    if (tag.startsWith('h')) {
      blocks.push(`${'#'.repeat(Number(tag[1]) || 1)} ${text}`);
    } else if (tag === 'li') {
      blocks.push(`- ${text}`);
    } else {
      blocks.push(text);
    }
  }

  const warnings: ExtractionWarning[] = [];
  if (result.messages.length > 0) {
    warnings.push({
      code: 'docx-structure-lost',
      message: `Mammoth reported ${result.messages.length} conversion notice(s). Complex layouts such as text boxes may be missing.`,
    });
  }

  return { pages: [{ number: 1, text: blocks.join('\n\n'), empty: blocks.length === 0 }], warnings };
}

/* ------------------------------------------------------------------- plain text */

async function extractPlain(
  requestId: string,
  file: File,
  kind: DocumentKind,
): Promise<{ pages: ExtractedPage[]; warnings: ExtractionWarning[] }> {
  reply({ type: 'document/progress', requestId, stage: 'Decoding text' });
  const buffer = await file.arrayBuffer();
  const { text, encodingFallback } = await decodeText(buffer);

  const warnings: ExtractionWarning[] = [];
  if (encodingFallback) {
    warnings.push({
      code: 'encoding-fallback',
      message: 'The file was not valid UTF-8 and was decoded as Windows-1252. Check unusual characters.',
    });
  }

  // CSV is kept verbatim: commas and quotes carry meaning.
  const normalised =
    kind === 'csv'
      ? text
      : text
          .split(/\r?\n/)
          .map((line) => line.trimEnd())
          .join('\n');

  return { pages: [{ number: 1, text: normalised, empty: !normalised.trim() }], warnings };
}

/* ------------------------------------------------------------------- dispatch */

async function handleExtract(
  request: Extract<DocumentWorkerRequest, { type: 'document/extract' }>,
): Promise<void> {
  const startedAt = performance.now();
  reply({ type: 'document/progress', requestId: request.requestId, stage: 'Opening file' });

  const extraction =
    request.kind === 'pdf'
      ? await extractPdf(request.requestId, request.file)
      : request.kind === 'docx'
        ? await extractDocx(request.requestId, request.file)
        : await extractPlain(request.requestId, request.file, request.kind);

  const finished = finalizeExtraction(extraction.pages);
  const withWarnings = { ...finished, warnings: extraction.warnings };

  if (withWarnings.characterCount === 0) {
    reply({
      type: 'document/error',
      requestId: request.requestId,
      code: 'empty-document',
      message:
        'No readable text was found. Scanned or image-only files need OCR, which LocalFlow does not do yet.',
    });
    return;
  }

  reply({
    type: 'document/result',
    requestId: request.requestId,
    document: withWarnings,
    durationMs: Math.round(performance.now() - startedAt),
  });
}

scope.addEventListener('message', (event: MessageEvent<DocumentWorkerRequest>) => {
  const request = event.data;

  if (request.type === 'document/extract') {
    cancelled.delete(request.requestId);

    void handleExtract(request).catch((error: unknown) => {
      if (error instanceof Error && error.name === 'ExtractionCancelledError') {
        reply({
          type: 'document/error',
          requestId: request.requestId,
          message: 'Extraction cancelled.',
          code: 'cancelled',
        });
        return;
      }

      const message = error instanceof Error ? error.message : 'Unknown extraction failure';
      const code =
        error instanceof Error && error.name === 'PasswordProtectedError'
          ? 'password-protected'
          : 'extract-failed';

      reply({ type: 'document/error', requestId: request.requestId, message, code });
    }).finally(() => {
      cancelled.delete(request.requestId);
    });

    return;
  }

  if (request.type === 'document/cancel') {
    cancelled.add(request.targetRequestId);
  }
});
