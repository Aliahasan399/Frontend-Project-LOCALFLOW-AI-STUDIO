import { describe, expect, it } from 'vitest';
import { validateFile, ACCEPTED_EXTENSIONS } from '@/core/documents/validate';

const pdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00]);
const htmlHeader = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0x00, 0x00]);

function file(name: string, size = 2048) {
  return { name, size, type: '' };
}

describe('validateFile', () => {
  it('accepts each supported extension', () => {
    expect(validateFile(file('report.pdf'), pdfHeader).ok).toBe(true);
    expect(validateFile(file('notes.docx'), zipHeader).ok).toBe(true);
    expect(validateFile(file('readme.md')).ok).toBe(true);
    expect(validateFile(file('data.csv')).ok).toBe(true);
    expect(validateFile(file('todo.txt')).ok).toBe(true);
  });

  it('normalises the extension case', () => {
    expect(validateFile(file('REPORT.PDF'), pdfHeader).kind).toBe('pdf');
  });

  it('rejects unsupported extensions with a useful message', () => {
    const result = validateFile(file('archive.zip'), zipHeader);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Unsupported file type');
  });

  it('rejects a file whose contents are not a PDF', () => {
    const result = validateFile(file('fake.pdf'), htmlHeader);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('header is not a PDF');
  });

  it('rejects a DOCX that is not a zip container', () => {
    const result = validateFile(file('fake.docx'), htmlHeader);
    expect(result.ok).toBe(false);
  });

  it('rejects empty files', () => {
    const result = validateFile(file('empty.txt', 0));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('empty');
  });

  it('rejects files above the size ceiling', () => {
    const result = validateFile(file('huge.pdf', 41 * 1024 * 1024), pdfHeader);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('40 MB');
  });

  it('exposes an accept string for the file input', () => {
    expect(ACCEPTED_EXTENSIONS).toContain('.pdf');
    expect(ACCEPTED_EXTENSIONS).toContain('.docx');
  });
});
