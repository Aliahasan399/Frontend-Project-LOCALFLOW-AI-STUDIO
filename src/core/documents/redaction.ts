/**
 * Pattern-based redaction.
 *
 * Detection is intentionally conservative and always shown for review: nothing
 * is replaced until the user confirms. The UI states plainly that pattern
 * matching cannot find everything, so this is a helpful aid, not a guarantee of
 * anonymisation.
 */

export type SensitiveKind = 'email' | 'phone' | 'id-like' | 'url' | 'name' | 'keyword';

export interface RedactionMatch {
  id: string;
  kind: SensitiveKind;
  value: string;
  start: number;
  end: number;
  /** Whether the user wants this one replaced. */
  selected: boolean;
}

const PATTERNS: Array<{ kind: SensitiveKind; regex: RegExp }> = [
  { kind: 'email', regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  // International and local phone numbers with optional separators.
  { kind: 'phone', regex: /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?){2,4}\d{2,4}/g },
  // Long digit runs that look like identifiers, but not years or small numbers.
  { kind: 'id-like', regex: /\b(?:\d[ -]?){6,}\d\b/g },
  { kind: 'url', regex: /https?:\/\/[^\s<>"']+/g },
];

export interface DetectOptions {
  /** Extra literal words to treat as sensitive (names, project codes). */
  extraTerms?: string[];
  /** When false, phone detection is skipped because it has the most false positives. */
  includePhones?: boolean;
}

export function detectSensitive(text: string, options: DetectOptions = {}): RedactionMatch[] {
  const matches: RedactionMatch[] = [];
  const seen = new Set<string>();

  for (const { kind, regex } of PATTERNS) {
    if (kind === 'phone' && options.includePhones === false) continue;

    // Each pattern needs its own RegExp instance because of the global flag.
    const scanner = new RegExp(regex.source, regex.flags);
    let match: RegExpExecArray | null;

    while ((match = scanner.exec(text)) !== null) {
      const value = match[0];
      if (!value.trim()) continue;

      // Phone regex is broad; require enough digits to reduce noise.
      if (kind === 'phone' && (value.match(/\d/g) ?? []).length < 7) continue;

      const key = `${match.index}:${value}`;
      if (seen.has(key)) continue;
      seen.add(key);

      matches.push({
        id: `${kind}-${match.index}`,
        kind,
        value,
        start: match.index,
        end: match.index + value.length,
        selected: true,
      });
    }
  }

  for (const term of options.extraTerms ?? []) {
    const cleaned = term.trim();
    if (cleaned.length < 2) continue;

    const escaped = cleaned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scanner = new RegExp(escaped, 'gi');
    let match: RegExpExecArray | null;

    while ((match = scanner.exec(text)) !== null) {
      matches.push({
        id: `term-${match.index}-${cleaned}`,
        kind: 'keyword',
        value: match[0],
        start: match.index,
        end: match.index + match[0].length,
        selected: true,
      });
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

export function applyRedaction(
  text: string,
  matches: RedactionMatch[],
  placeholder: (kind: SensitiveKind) => string,
): string {
  const chosen = matches.filter((match) => match.selected).sort((a, b) => b.start - a.start);
  let result = text;

  for (const match of chosen) {
    result = `${result.slice(0, match.start)}${placeholder(match.kind)}${result.slice(match.end)}`;
  }

  return result;
}

export function countByKind(matches: RedactionMatch[]): Record<SensitiveKind, number> {
  const counts: Record<SensitiveKind, number> = {
    email: 0,
    phone: 0,
    'id-like': 0,
    url: 0,
    name: 0,
    keyword: 0,
  };

  for (const match of matches) counts[match.kind] += 1;
  return counts;
}
