import { type LucideIcon, ArrowLeft, BookOpen, GitCompareArrows, ListChecks, Library, Activity, PenLine, ScanText, Construction } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface FeatureCopy {
  title: string;
  icon: LucideIcon;
  purpose: string;
  planned: string[];
  dependency: string;
}

const FEATURES: Record<string, FeatureCopy> = {
  chat: {
    title: 'Document chat',
    icon: BookOpen,
    purpose:
      'Ask questions about one or several documents and get answers grounded in retrieved passages, with page references you can check.',
    planned: [
      'Local embeddings with all-MiniLM-L6-v2',
      'Vector records in IndexedDB',
      'Cosine similarity retrieval',
      'Answers citing the exact page and passage',
    ],
    dependency: 'Depends on the summarisation runtime, which is already working.',
  },
  writing: {
    title: 'Writing studio',
    icon: PenLine,
    purpose:
      'Rewrite, tighten or correct a draft while keeping the original text intact until you accept the change.',
    planned: [
      'Tone presets from professional to plain',
      'Grammar and clarity passes',
      'Side-by-side original and revision',
      'Export without overwriting the source',
    ],
    dependency: 'Uses the same local inference worker as summarisation.',
  },
  compare: {
    title: 'Document comparison',
    icon: GitCompareArrows,
    purpose:
      'See exactly what changed between two versions: added, removed and edited paragraphs, with change statistics.',
    planned: [
      'Deterministic word-level diff',
      'Optional local-AI explanation of changes',
      'Jump between differences',
      'Exportable comparison report',
    ],
    dependency: 'Diffing is independent of the model and can ship first.',
  },
  meetings: {
    title: 'Meeting assistant',
    icon: ListChecks,
    purpose:
      'Turn pasted notes into decisions, action items and open questions — without inventing owners or deadlines.',
    planned: [
      'Structured extraction with explicit evidence only',
      'Editable task checklist',
      'Owner and deadline fields kept empty when absent',
      'Markdown and CSV export',
    ],
    dependency: 'Builds on the summarisation prompt layer.',
  },
  templates: {
    title: 'Prompt library',
    icon: Library,
    purpose:
      'Save and reuse prompts for recurring work such as weekly reports, literature reviews and meeting notes.',
    planned: [
      'Create, duplicate and favourite templates',
      'Categories for study, business and research',
      'Templates feed directly into the inference worker',
    ],
    dependency: 'Requires the writing studio prompts to be final.',
  },
  jobs: {
    title: 'Task queue',
    icon: Activity,
    purpose:
      'Run extraction and inference as tracked background jobs with honest progress, retry and cancellation.',
    planned: [
      'Queued, running, completed and failed states',
      'Stage-based progress instead of fake percentages',
      'Retry and cancel per job',
      'Batch workflows across documents',
    ],
    dependency: 'Workers and cancellation already exist; this adds orchestration.',
  },
  redaction: {
    title: 'Redaction',
    icon: ScanText,
    purpose:
      'Detect likely emails, phone numbers and identifiers so you can replace them before sharing a document.',
    planned: [
      'Pattern detection with review before applying',
      'Custom names and keywords',
      'Placeholder substitution',
      'Clear statement that detection is imperfect',
    ],
    dependency: 'Runs entirely on extracted text; no model required.',
  },
};

export default function ComingSoonPage({ slug }: { slug: string }) {
  const feature = FEATURES[slug];

  if (!feature) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <h1 className="text-xl">Unknown screen</h1>
        <Button variant="secondary" className="mt-4">
          <Link to="/app">Return to overview</Link>
        </Button>
      </div>
    );
  }

  const Icon = feature.icon;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-5 lg:p-8">
      <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft className="size-4" aria-hidden />}>
        <Link to="/app">Overview</Link>
      </Button>

      <div className="flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)]">
          <Icon className="size-5 text-[var(--color-pine)]" aria-hidden />
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[1.8rem]">{feature.title}</h1>
            <Badge tone="amber" withDot>
              In development
            </Badge>
          </div>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[var(--color-ink-soft)]">{feature.purpose}</p>
        </div>
      </div>

      <Card className="p-5">
        <p className="eyebrow">Planned behaviour</p>
        <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-muted)]">
          This module is not built yet. Nothing on this screen pretends otherwise.
        </p>
        <ul className="mt-3 space-y-2 text-[0.8125rem] text-[var(--color-ink-soft)]">
          {feature.planned.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <Construction className="mt-0.5 size-3.5 shrink-0 text-[var(--color-ink-muted)]" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
        <p className="mt-3 border-t border-[var(--color-line)] pt-3 text-[0.75rem] text-[var(--color-ink-muted)]">
          {feature.dependency}
        </p>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary">
          <Link to="/app">Return to overview</Link>
        </Button>
        <Button variant="secondary">
          <Link to="/app/documents">Open documents</Link>
        </Button>
      </div>
    </div>
  );
}
