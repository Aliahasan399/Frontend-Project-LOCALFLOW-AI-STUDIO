import { useMemo, useState } from 'react';
import { AlertTriangle, Copy, Download, ScanText } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/feedback/ToastProvider';
import { applyRedaction, countByKind, detectSensitive, type RedactionMatch, type SensitiveKind } from '@/core/documents/redaction';
import { downloadText } from '@/lib/download';
import { cx } from '@/lib/cx';

const KIND_LABEL: Record<SensitiveKind, string> = {
  email: 'Email',
  phone: 'Phone',
  'id-like': 'ID-like number',
  url: 'URL',
  name: 'Name',
  keyword: 'Keyword',
};

const PLACEHOLDERS: Record<SensitiveKind, string> = {
  email: '[EMAIL]',
  phone: '[PHONE]',
  'id-like': '[ID]',
  url: '[URL]',
  name: '[NAME]',
  keyword: '[REDACTED]',
};

export default function RedactionPage() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [extraTerms, setExtraTerms] = useState('');
  const [includePhones, setIncludePhones] = useState(true);
  const [matches, setMatches] = useState<RedactionMatch[] | null>(null);
  const [result, setResult] = useState('');

  const counts = useMemo(() => (matches ? countByKind(matches) : null), [matches]);

  const scan = () => {
    if (!text.trim()) {
      toast.error('Nothing to scan', 'Paste the text you want to check.');
      return;
    }

    const found = detectSensitive(text, {
      includePhones,
      extraTerms: extraTerms
        .split(/[,\n]/)
        .map((term) => term.trim())
        .filter(Boolean),
    });

    setMatches(found);
    setResult('');
    toast.info(`${found.length} possible match${found.length === 1 ? '' : 'es'}`, 'Review them before applying.');
  };

  const toggle = (id: string) => {
    setMatches((current) =>
      current ? current.map((match) => (match.id === id ? { ...match, selected: !match.selected } : match)) : current,
    );
  };

  const apply = () => {
    if (!matches) return;
    setResult(applyRedaction(text, matches, (kind) => PLACEHOLDERS[kind]));
    toast.success('Redaction applied', 'The original text above is unchanged.');
  };

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(result);
      toast.success('Redacted text copied');
    } catch {
      toast.error('Clipboard blocked');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header>
        <p className="eyebrow">Redaction</p>
        <h1 className="mt-1.5 text-[1.9rem]">Find sensitive details before sharing</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
          Pattern detection only. It cannot find every kind of personal information, so review the output before
          sending anything.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader title="Original text" eyebrow="Input" />
          <div className="flex-1 p-3">
            <Textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setMatches(null);
                setResult('');
              }}
              rows={16}
              className="min-h-72 resize-none border-0 bg-transparent px-1 text-[0.875rem] focus:outline-none"
              placeholder="Paste a document, an email, or a support ticket…"
              aria-label="Text to scan"
            />
          </div>
          <div className="space-y-2 border-t border-[var(--color-line)] p-3">
            <label className="flex flex-col gap-1 text-[0.75rem]">
              <span className="font-medium">Also redact these words (comma separated)</span>
              <input
                value={extraTerms}
                onChange={(event) => setExtraTerms(event.target.value)}
                placeholder="Project Falcon, Priya Raman"
                className="h-8 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[0.75rem] text-[var(--color-ink-soft)]">
                <input
                  type="checkbox"
                  checked={includePhones}
                  onChange={(event) => setIncludePhones(event.target.checked)}
                  className="size-3.5 accent-[var(--color-pine)]"
                />
                Include phone numbers
              </label>
              <Button variant="primary" size="sm" onClick={scan} leadingIcon={<ScanText className="size-3.5" aria-hidden />}>
                Scan text
              </Button>
            </div>
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Detected matches"
            eyebrow={counts ? `${matches?.filter((m) => m.selected).length ?? 0} selected` : 'Review'}
            actions={
              matches && matches.length ? (
                <Button variant="primary" size="sm" onClick={apply}>
                  Apply redaction
                </Button>
              ) : null
            }
          />
          <div className="max-h-72 overflow-y-auto p-2">
            {!matches ? (
              <p className="px-2 py-8 text-center text-[0.8125rem] text-[var(--color-ink-muted)]">
                Run a scan to see candidate matches.
              </p>
            ) : matches.length === 0 ? (
              <p className="px-2 py-8 text-center text-[0.8125rem] text-[var(--color-ink-muted)]">
                No patterns matched. This does not guarantee the text is free of personal data.
              </p>
            ) : (
              <ul className="space-y-1">
                {matches.map((match) => (
                  <li key={match.id}>
                    <label
                      className={cx(
                        'flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-[0.75rem]',
                        match.selected ? 'bg-[var(--color-paper-sunken)]' : 'opacity-60',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={match.selected}
                        onChange={() => toggle(match.id)}
                        className="size-3.5 accent-[var(--color-pine)]"
                      />
                      <Badge tone="neutral">{KIND_LABEL[match.kind]}</Badge>
                      <span className="min-w-0 flex-1 truncate font-mono">{match.value}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {counts ? (
            <div className="flex flex-wrap gap-1.5 border-t border-[var(--color-line)] p-2.5">
              {(Object.keys(counts) as SensitiveKind[])
                .filter((kind) => counts[kind] > 0)
                .map((kind) => (
                  <Badge key={kind} tone="muted">
                    {KIND_LABEL[kind]}: {counts[kind]}
                  </Badge>
                ))}
            </div>
          ) : null}
        </Card>
      </div>

      {result ? (
        <Card>
          <CardHeader
            title="Redacted output"
            eyebrow="Safe to copy"
            actions={
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" leadingIcon={<Copy className="size-3.5" aria-hidden />} onClick={() => void copyResult()}>
                  Copy
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<Download className="size-3.5" aria-hidden />}
                  onClick={() => downloadText(result, 'redacted.txt')}
                >
                  Export
                </Button>
              </div>
            }
          />
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap p-4 text-[0.8125rem] leading-relaxed">
            {result}
          </pre>
        </Card>
      ) : null}

      <div className="rounded-[var(--radius-md)] border border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-3.5">
        <p className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--color-amber)]">
          <AlertTriangle className="size-4" aria-hidden /> This is not certified anonymisation
        </p>
        <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
          Regex detection misses names, addresses, unusual identifiers and anything phrased unexpectedly. Always
          read the redacted text before sharing it.
        </p>
      </div>
    </div>
  );
}
