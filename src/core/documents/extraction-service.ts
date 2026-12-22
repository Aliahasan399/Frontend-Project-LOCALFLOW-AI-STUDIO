import type { DocumentKind, ExtractedDocument } from '@/core/types';
import { WorkerBridge, nextRequestId } from '@/workers/client';
import type { DocumentWorkerRequest, DocumentWorkerResponse } from '@/workers/workers.protocol';

const TERMINAL = ['document/result', 'document/error'];

let bridge: WorkerBridge<DocumentWorkerRequest, DocumentWorkerResponse> | null = null;

function getBridge(): WorkerBridge<DocumentWorkerRequest, DocumentWorkerResponse> {
  if (!bridge) {
    bridge = new WorkerBridge({
      kind: 'document',
      terminalTypes: TERMINAL,
      createWorker: () =>
        new Worker(new URL('../../workers/document/document.worker.ts', import.meta.url), {
          type: 'module',
          name: 'localflow-document',
        }),
    });
  }
  return bridge;
}

export interface ExtractionOutcome {
  document: ExtractedDocument;
  durationMs: number;
}

export interface ExtractionProgress {
  stage: string;
  page?: number;
  totalPages?: number;
}

export class DocumentExtractionError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'DocumentExtractionError';
    this.code = code;
  }
}

/**
 * Extracts a file in the document worker. The File is structured-cloned, which
 * is cheap: the bytes are transferred by reference, not copied into the UI.
 */
export async function extractDocument(
  file: File,
  kind: DocumentKind,
  onProgress?: (progress: ExtractionProgress) => void,
): Promise<ExtractionOutcome> {
  const requestId = nextRequestId('doc');
  const response = await getBridge().send({ type: 'document/extract', requestId, file, kind }, (message) => {
    if (message.type === 'document/progress') {
      onProgress?.({
        stage: message.stage,
        ...(message.page !== undefined ? { page: message.page } : {}),
        ...(message.totalPages !== undefined ? { totalPages: message.totalPages } : {}),
      });
    }
  });

  if (response.type === 'document/error') {
    throw new DocumentExtractionError(response.message, response.code);
  }

  if (response.type !== 'document/result') {
    throw new DocumentExtractionError('The extraction worker returned an unexpected message.', 'unexpected');
  }

  return { document: response.document, durationMs: response.durationMs };
}

export function documentWorkerRestartCount(): number {
  return bridge?.restartCount ?? 0;
}

export function terminateDocumentWorker(): void {
  bridge?.terminate();
  bridge = null;
}

/**
 * A stable fingerprint so the same file imported twice is recognised.
 * SubtleCrypto.digest needs a secure context; on http://localhost that holds,
 * but we degrade to a cheap non-cryptographic hash if it is missing.
 */
export async function fingerprintFile(file: File): Promise<string> {
  const header = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
  const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 64 * 1024)).arrayBuffer());

  const combined = new Uint8Array(header.length + tail.length + 24);
  combined.set(header, 0);
  combined.set(tail, header.length);
  // Include size and name so two different files sharing head/tail bytes differ.
  const meta = new TextEncoder().encode(`${file.name}|${file.size}`);
  combined.set(meta.subarray(0, 24), header.length + tail.length);

  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', combined as unknown as BufferSource);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // Deterministic fallback (FNV-1a): adequate for duplicate detection only.
  let hash = 0x811c9dc5;
  for (const byte of combined) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
