import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, FileText, GitCompareArrows, Sparkles } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { LinkButton } from '@/components/ui/LinkButton';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { listDocuments } from '@/core/storage/repositories/documents';
import { diffWords, groupDiffIntoBlocks, type DiffSummary } from '@/core/documents/comparison';
import { downloadText } from '@/lib/download';
import { cx } from '@/lib/cx';
import type { StoredDocument } from '@/core/types';

export default function ComparePage() {
  const toast = useToast();
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [diff, setDiff] = useState<DiffSummary | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    void listDocuments().then((result) => {
      setDocuments(result.rows);
      setLeftId(result.rows[0]?.id ?? '');
      setRightId(result.rows[1]?.id ?? '');
    });
  }, []);

  const left = documents.find((doc) => doc.id === leftId);
  const right = documents.find((doc) => doc.id === rightId);

  const blocks = useMemo(() => (diff ? groupDiffIntoBlocks(diff) : []), [diff]);
  const changedBlocks = useMemo(
    () => blocks.map((block, index) => ({ block, index })).filter(({ block }) => block.kind !== 'equal'),
    [blocks],
  );

  const compare = useCallback(() => {
    if (!left || !right) {
      toast.error('Pick two documents', 'Comparison needs a before and an after.');
      return;
    }
    setDiff(diffWords(left.text, right.text));
    setActiveIndex(0);
  }, [left, right, toast]);

  const exportReport = () => {
    if (!diff || !left || !right) return;
    const lines = [
      `# Comparison: ${left.name} → ${right.name}`,
      '',
      `Generated ${new Date().toLocaleString()} · LocalFlow AI Studio`,
      '',
      `Similarity: ${(diff.similarity * 100).toFixed(1)}%`,
      `Added words: ${diff.addedWords}`,
      `Removed words: ${diff.removedWords}`,
      `Unchanged words: ${diff.unchangedWords}`,
      '',
      '## Changed sections',
      '',
    ];

    for (const { block } of changedBlocks) {
      lines.push(`### ${block.kind}`);
      if (block.before) lines.push(`Before: ${block.before}`);
      if (block.after) lines.push(`After: ${block.after}`);
      lines.push('');
    }

    downloadText(lines.join('\n'), `comparison-${left.id.slice(0, 6)}-${right.id.slice(0, 6)}.md`, 'text/markdown');
  };

  if (documents.length < 2) {
    return (
      <div className="mx-auto w-full max-w-3xl p-8">
        <EmptyState
          icon={<GitCompareArrows className="size-4" aria-hidden />}
          title="Two documents are needed"
          description="Import two versions of a file in Documents, then return here to see exactly what changed."
          action={
            <LinkButton to="/app/documents" variant="secondary">
              Open documents
            </LinkButton>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header>
        <p className="eyebrow">Compare</p>
        <h1 className="mt-1.5 text-[1.9rem]">What changed?</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
          A word-level diff runs locally and deterministically. The result is the real comparison, not a
          model's impression of one.
        </p>
      </header>

      <Card>
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-[0.75rem]">
            <span className="font-medium">Before</span>
            <select
              value={leftId}
              onChange={(event) => setLeftId(event.target.value)}
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
            >
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name}
                </option>
              ))}
            </select>
          </label>

          <span className="hidden pb-2 text-[var(--color-ink-muted)] sm:block">
            <ArrowLeftRight className="size-4" aria-hidden />
          </span>

          <label className="flex flex-col gap-1 text-[0.75rem]">
            <span className="font-medium">After</span>
            <select
              value={rightId}
              onChange={(event) => setRightId(event.target.value)}
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
            >
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name}
                </option>
              ))}
            </select>
          </label>

          <Button variant="primary" onClick={compare} leadingIcon={<GitCompareArrows className="size-4" aria-hidden />}>
            Compare
          </Button>
        </div>
      </Card>

      {diff ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="Similarity" value={`${(diff.similarity * 100).toFixed(1)}%`} />
            <Stat label="Added" value={String(diff.addedWords)} tone="pine" />
            <Stat label="Removed" value={String(diff.removedWords)} tone="clay" />
            <Stat label="Unchanged" value={String(diff.unchangedWords)} />
          </div>

          <Card>
            <CardHeader
              title="Differences"
              eyebrow={`${changedBlocks.length} changed section${changedBlocks.length === 1 ? '' : 's'}`}
              actions={
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={activeIndex === 0}
                    onClick={() => setActiveIndex((index) => Math.max(0, index - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={activeIndex >= changedBlocks.length - 1}
                    onClick={() => setActiveIndex((index) => Math.min(changedBlocks.length - 1, index + 1))}
                  >
                    Next
                  </Button>
                  <Button variant="secondary" size="sm" onClick={exportReport}>
                    Export report
                  </Button>
                </div>
              }
            />

            <div className="max-h-[38rem] overflow-y-auto p-4">
              {changedBlocks.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--color-ink-muted)]">
                  The two documents have identical text.
                </p>
              ) : (
                blocks.map((block, index) => (
                  <div
                    key={index}
                    className={cx(
                      'mb-2 rounded-[var(--radius-sm)] border px-3 py-2 text-[0.8125rem] leading-relaxed',
                      block.kind === 'equal' && 'border-transparent text-[var(--color-ink-muted)]',
                      block.kind === 'added' && 'border-[var(--color-pine)] bg-[var(--color-pine-soft)]',
                      block.kind === 'removed' && 'border-[var(--color-clay)] bg-[var(--color-clay-soft)]',
                      block.kind === 'changed' && 'border-[var(--color-amber)] bg-[var(--color-amber-soft)]',
                      index === changedBlocks[activeIndex]?.index && 'ring-1 ring-[var(--color-pine)]',
                    )}
                  >
                    {block.kind === 'equal' ? (
                      <p className="line-clamp-2 opacity-70">{block.before}</p>
                    ) : block.kind === 'changed' ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <p className="mb-0.5 text-[0.625rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                            Before
                          </p>
                          <p className="whitespace-pre-wrap">{block.before}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[0.625rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                            After
                          </p>
                          <p className="whitespace-pre-wrap">{block.after}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <Badge tone={block.kind === 'added' ? 'pine' : 'clay'}>
                          {block.kind === 'added' ? 'Added' : 'Removed'}
                        </Badge>
                        <p className="whitespace-pre-wrap">{block.before || block.after}</p>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="p-4">
            <p className="flex items-center gap-2 text-[0.8125rem] font-medium">
              <Sparkles className="size-4 text-[var(--color-ink-muted)]" aria-hidden /> Model-assisted explanation
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
              The diff above is the source of truth. A local-model explanation of what changed is a planned
              enhancement; it will always be shown separately from the deterministic comparison so the two are
              never confused.
            </p>
            <p className="mt-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
              <FileText className="mr-1 inline size-3" aria-hidden />
              Exports are Markdown and include the unchanged similarity statistics.
            </p>
          </Card>
        </>
      ) : (
        <Card className="p-8">
          <EmptyState
            icon={<GitCompareArrows className="size-4" aria-hidden />}
            title="Nothing compared yet"
            description="Choose a before and an after document, then run the comparison."
          />
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'neutral' | 'pine' | 'clay' }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-3">
      <p className="text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">{label}</p>
      <p
        className={cx(
          'mt-0.5 text-lg font-semibold',
          tone === 'pine' && 'text-[var(--color-pine)]',
          tone === 'clay' && 'text-[var(--color-clay)]',
        )}
      >
        {value}
      </p>
    </div>
  );
}
