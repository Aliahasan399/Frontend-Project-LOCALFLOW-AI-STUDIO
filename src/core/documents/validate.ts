import type { DocumentKind } from '@/core/types';

export interface FileValidationResult {
  ok: boolean;
  kind?: DocumentKind;
  error?: string;
}

const MAX_BYTES = 40 * 1024 * 1024;

const EXTENSION_MAP: Record<string, DocumentKind> = {
  pdf: 'pdf',
  docx: 'docx',
  txt: 'txt',
  md: 'md',
  markdown: 'md',
  csv: 'csv',
};

/**
 * Extensions alone are trivially spoofed, so we also check the leading bytes
 * for the two binary formats we support. Text formats are validated later,
 * during decoding, because there is no reliable magic number.
 */
export function validateFile(file: Pick<File, 'name' | 'size' | 'type'>, signature?: Uint8Array): FileValidationResult {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const kind = EXTENSION_MAP[extension];

  if (!kind) {
    return {
      ok: false,
      error: `Unsupported file type ".${extension || 'unknown'}". LocalFlow reads PDF, DOCX, TXT, MD and CSV.`,
    };
  }

  if (file.size === 0) {
    return { ok: false, kind, error: 'That file is empty.' };
  }

  if (file.size > MAX_BYTES) {
    return { ok: false, kind, error: 'Files larger than 40 MB are rejected to protect browser memory.' };
  }

  if (signature && kind === 'pdf') {
    const isPdf = signature[0] === 0x25 && signature[1] === 0x50 && signature[2] === 0x44 && signature[3] === 0x46;
    if (!isPdf) {
      return { ok: false, kind, error: 'The file is named .pdf but its header is not a PDF. It was not imported.' };
    }
  }

  if (signature && kind === 'docx') {
    const isZip = signature[0] === 0x50 && signature[1] === 0x4b;
    if (!isZip) {
      return { ok: false, kind, error: 'The file is named .docx but it is not a ZIP container. It was not imported.' };
    }
  }

  return { ok: true, kind };
}

export const ACCEPTED_EXTENSIONS = '.pdf,.docx,.txt,.md,.markdown,.csv';
export const MAX_FILE_BYTES = MAX_BYTES;

export function formatAcceptList(): string {
  return Object.keys(EXTENSION_MAP)
    .map((ext) => `.${ext}`)
    .join(', ');
}
