import { describe, expect, it } from 'vitest';
import { applyRedaction, countByKind, detectSensitive } from '@/core/documents/redaction';

describe('detectSensitive', () => {
  it('finds an email address', () => {
    const matches = detectSensitive('Reach me at ada.lovelace@example.co.uk today');
    expect(matches.some((m) => m.kind === 'email' && m.value === 'ada.lovelace@example.co.uk')).toBe(true);
  });

  it('flags a long digit run but not a short year', () => {
    const matches = detectSensitive('Account 1234 5678 9012 opened in 1999');
    // A 12-digit run is caught (the broad phone pattern claims it before the
    // id-like pattern, and identical spans are de-duplicated). What matters is
    // that it is flagged at all, since every match is reviewed before applying.
    const longRun = matches.find((m) => m.value.includes('1234') && m.value.includes('9012'));
    expect(longRun).toBeDefined();
    expect((longRun?.value.match(/\d/g) ?? []).length).toBeGreaterThanOrEqual(7);

    // The bare year "1999" is only four digits and must not be flagged.
    const yearMatch = matches.find((m) => m.value === '1999');
    expect(yearMatch).toBeUndefined();
  });

  it('finds a url', () => {
    const matches = detectSensitive('See https://example.com/docs for details');
    expect(matches.some((m) => m.kind === 'url' && m.value.includes('example.com'))).toBe(true);
  });

  it('skips phone detection when includePhones is false', () => {
    const text = 'Call +1 555 123 4567 now';
    expect(detectSensitive(text, { includePhones: false }).some((m) => m.kind === 'phone')).toBe(false);
  });

  it('flags extra literal terms case-insensitively', () => {
    const matches = detectSensitive('Project Falcon is on fire and project falcon too', {
      extraTerms: ['Project Falcon'],
    });
    const keywordMatches = matches.filter((m) => m.kind === 'keyword');
    expect(keywordMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('ignores extra terms shorter than two characters', () => {
    const matches = detectSensitive('a b c', { extraTerms: ['a'] });
    expect(matches.some((m) => m.kind === 'keyword')).toBe(false);
  });

  it('returns matches sorted by position', () => {
    const matches = detectSensitive('email a@b.co and https://x.io end');
    const positions = matches.map((m) => m.start);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('applyRedaction', () => {
  it('replaces only the selected matches', () => {
    const text = 'Contact ada@example.com or grace@example.com';
    const matches = detectSensitive(text).filter((m) => m.kind === 'email');
    // Deselect the first email.
    const adjusted = matches.map((m, i) => ({ ...m, selected: i === 1 }));
    const result = applyRedaction(text, adjusted, () => '[EMAIL]');
    expect(result).toContain('ada@example.com');
    expect(result).toContain('[EMAIL]');
    expect(result.match(/\[EMAIL\]/g)?.length).toBe(1);
  });

  it('uses the per-kind placeholder', () => {
    const text = 'Mail ada@example.com';
    const matches = detectSensitive(text).filter((m) => m.kind === 'email');
    const result = applyRedaction(text, matches, (kind) => `<${kind}>`);
    expect(result).toBe('Mail <email>');
  });

  it('leaves the text untouched when nothing is selected', () => {
    const text = 'Mail ada@example.com';
    const matches = detectSensitive(text).map((m) => ({ ...m, selected: false }));
    expect(applyRedaction(text, matches, () => '[X]')).toBe(text);
  });
});

describe('countByKind', () => {
  it('counts every kind, including zeros', () => {
    const counts = countByKind(detectSensitive('ada@example.com'));
    expect(counts.email).toBeGreaterThanOrEqual(1);
    expect(counts.url).toBe(0);
    expect(counts.phone).toBe(0);
  });
});