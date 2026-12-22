import {
  ArrowRight,
  BookOpenCheck,
  Boxes,
  Cpu,
  FileSearch,
  Gauge,
  GitCompareArrows,
  HardDrive,
  Lock,
  PenLine,
  ScanText,
  ShieldCheck,
  Sparkles,
  Layers,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/app/providers/ThemeProvider';
import { ThemeToggle } from '@/components/navigation/ThemeToggle';

const CAPABILITIES = [
  {
    icon: ScanText,
    title: 'Extract without a server',
    body: 'PDF and DOCX text is parsed inside a worker. Page numbers survive extraction so citations stay honest.',
  },
  {
    icon: Sparkles,
    title: 'Summarise on your machine',
    body: 'Transformers.js runs quantised instruct models through WebGPU when available, WASM when not.',
  },
  {
    icon: FileSearch,
    title: 'Ask grounded questions',
    body: 'Chunks are embedded locally, stored in IndexedDB, and retrieved by cosine similarity — not keyword tricks.',
  },
  {
    icon: GitCompareArrows,
    title: 'Compare real versions',
    body: 'A deterministic word-level diff runs first. The model may explain changes; it never replaces them.',
  },
  {
    icon: Gauge,
    title: 'Measure what happened',
    body: 'Backend, load time, tokens per second, queue depth and cache size are read from the runtime, not invented.',
  },
  {
    icon: ShieldCheck,
    title: 'Keep the boundary visible',
    body: 'One outbound request type is allowed: fetching a model you explicitly selected. Everything else stays local.',
  },
];

const WORKFLOW_STEPS = [
  { step: '01', label: 'Import', body: 'Drop in a PDF, DOCX, Markdown, CSV or plain text file.' },
  { step: '02', label: 'Extract', body: 'A document worker returns normalised text with page markers.' },
  { step: '03', label: 'Infer', body: 'The AI worker loads one model at a time and streams tokens.' },
  { step: '04', label: 'Keep', body: 'Results are written to IndexedDB and exported in your format.' },
];

export function LandingPage() {
  const { resolved } = useTheme();

  return (
    <div className="min-h-full bg-[var(--color-paper)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-[var(--color-paper-raised)] focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-[var(--color-line)] bg-[var(--color-paper)]/92 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5">
          <Link to="/" className="flex items-center gap-2.5" aria-label="LocalFlow AI Studio home">
            <span className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-ink)] text-[var(--color-paper)]">
              <Layers className="size-4" aria-hidden />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-[0.9375rem] font-semibold tracking-tight">LocalFlow</span>
              <span className="text-[0.6875rem] uppercase tracking-[0.14em] text-[var(--color-ink-muted)]">
                AI Studio
              </span>
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 text-sm md:flex">
            <a href="#capabilities" className="text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]">
              Capabilities
            </a>
            <a href="#pipeline" className="text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]">
              Pipeline
            </a>
            <a href="#boundary" className="text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]">
              Privacy
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              to="/app"
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-pine)] px-3 text-[0.8125rem] font-medium text-white transition-colors hover:bg-[var(--color-pine-strong)]"
            >
              Open studio
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="relative overflow-hidden">
          <div className="paper-grid pointer-events-none absolute inset-0 opacity-[0.35]" aria-hidden />
          <div className="relative mx-auto grid w-full max-w-6xl gap-12 px-5 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
            <div className="flex flex-col justify-center">
              <div className="mb-6 flex flex-wrap items-center gap-2">
                <Badge tone="pine" withDot>
                  Runs in your browser
                </Badge>
                <Badge tone="muted">No account required</Badge>
              </div>

              <h1 className="max-w-[18ch] text-[clamp(2.4rem,5vw,3.9rem)] leading-[1.02]">
                Your documents. Your AI. Your device.
              </h1>

              <p className="mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-[var(--color-ink-soft)]">
                LocalFlow is a document workspace where the language model runs on your hardware.
                Summarise reports, rewrite drafts, ask a source-grounded question, or compare two
                revisions — without uploading the file to anyone.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg">
                  <Link to="/app" className="inline-flex items-center gap-2">
                    Enter the studio
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
                <Button variant="secondary" size="lg">
                  <Link to="/app/models">Inspect the models</Link>
                </Button>
              </div>

              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-[var(--color-line)] pt-6">
                <div>
                  <dt className="eyebrow">Inference</dt>
                  <dd className="mt-1 text-sm text-[var(--color-ink-soft)]">WebGPU → WASM fallback</dd>
                </div>
                <div>
                  <dt className="eyebrow">Storage</dt>
                  <dd className="mt-1 text-sm text-[var(--color-ink-soft)]">IndexedDB + Cache API</dd>
                </div>
                <div>
                  <dt className="eyebrow">Backend</dt>
                  <dd className="mt-1 text-sm text-[var(--color-ink-soft)]">None required</dd>
                </div>
              </dl>
            </div>

            <div className="relative">
              <div
                className="relative rounded-[var(--radius-xl)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] p-1.5 shadow-lift"
                aria-hidden
              >
                <div className="rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-paper)]">
                  <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-[var(--color-line-strong)]" />
                      <span className="size-2 rounded-full bg-[var(--color-line-strong)]" />
                      <span className="size-2 rounded-full bg-[var(--color-line-strong)]" />
                    </div>
                    <span className="font-mono text-[0.6875rem] text-[var(--color-ink-muted)]">
                      localflow://documents/quarterly-review.pdf
                    </span>
                  </div>

                  <div className="grid gap-0 sm:grid-cols-[1fr_15rem]">
                    <div className="space-y-3 p-4">
                      <p className="eyebrow">Executive summary</p>
                      <p className="text-[0.9375rem] leading-relaxed text-[var(--color-ink-soft)]">
                        Revenue grew 14% quarter over quarter, driven by retention in the mid-market
                        segment. Support volume rose faster than headcount, and two enterprise renewals
                        slipped into the next period.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone="neutral">p.4 · Revenue</Badge>
                        <Badge tone="neutral">p.11 · Retention</Badge>
                        <Badge tone="neutral">p.17 · Risks</Badge>
                      </div>
                      <div className="mt-2 space-y-1.5 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-3">
                        <div className="flex items-center justify-between text-[0.6875rem] text-[var(--color-ink-muted)]">
                          <span>Qwen2.5-0.5B-Instruct · q4f16</span>
                          <span className="font-mono">webgpu</span>
                        </div>
                        <div className="h-1 overflow-hidden rounded-full bg-[var(--color-paper-sunken)]">
                          <div className="h-full w-2/3 rounded-full bg-[var(--color-pine)]" />
                        </div>
                        <p className="font-mono text-[0.625rem] text-[var(--color-ink-muted)]">
                          writing tokens… 41.2 tok/s
                        </p>
                      </div>
                    </div>

                    <div className="hidden border-l border-[var(--color-line)] p-4 sm:block">
                      <p className="eyebrow mb-3">Device</p>
                      <ul className="space-y-2.5 text-[0.75rem] text-[var(--color-ink-soft)]">
                        <li className="flex items-center gap-2">
                          <Cpu className="size-3.5 text-[var(--color-pine)]" aria-hidden /> WebGPU adapter
                        </li>
                        <li className="flex items-center gap-2">
                          <Boxes className="size-3.5 text-[var(--color-pine)]" aria-hidden /> 2 workers
                        </li>
                        <li className="flex items-center gap-2">
                          <HardDrive className="size-3.5 text-[var(--color-pine)]" aria-hidden /> 312 MB cached
                        </li>
                        <li className="flex items-center gap-2">
                          <Lock className="size-3.5 text-[var(--color-pine)]" aria-hidden /> 0 uploads
                        </li>
                      </ul>
                      <div className="mt-4 rounded-[var(--radius-sm)] border border-[var(--color-line)] p-2.5">
                        <p className="text-[0.625rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                          Network in this session
                        </p>
                        <p className="mt-1 text-[0.75rem]">Hugging Face CDN · models only</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-center text-[0.75rem] text-[var(--color-ink-muted)]">
                Interface preview. The numbers shown on the real dashboard come from your machine.
              </p>
            </div>
          </div>
        </section>

        <section id="capabilities" className="border-t border-[var(--color-line)]">
          <div className="mx-auto w-full max-w-6xl px-5 py-16">
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">Capabilities</p>
                <h2 className="mt-2 max-w-lg text-[clamp(1.6rem,3vw,2.2rem)]">
                  Six tools that share one local runtime.
                </h2>
              </div>
              <p className="max-w-sm text-sm text-[var(--color-ink-muted)]">
                Every card below maps to a working module in the studio. There is no marketing-only
                feature list.
              </p>
            </div>

            <div className="grid gap-px overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-line)] sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map(({ icon: Icon, title, body }) => (
                <article key={title} className="bg-[var(--color-paper-raised)] p-6">
                  <Icon className="size-5 text-[var(--color-pine)]" aria-hidden />
                  <h3 className="mt-4 text-[1rem] font-semibold">{title}</h3>
                  <p className="mt-2 text-[0.8125rem] leading-relaxed text-[var(--color-ink-muted)]">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="pipeline" className="border-t border-[var(--color-line)] bg-[var(--color-paper-raised)]">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-16 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <p className="eyebrow">Pipeline</p>
              <h2 className="mt-2 text-[clamp(1.6rem,3vw,2.2rem)]">One job, four honest stages.</h2>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--color-ink-soft)]">
                Long documents are chunked, summarised hierarchically, and recombined. When the model
                cannot see the whole file, the interface says so instead of silently truncating.
              </p>
              <div className="mt-6 flex items-center gap-2 text-[0.75rem] text-[var(--color-ink-muted)]">
                <BookOpenCheck className="size-4" aria-hidden />
                Source references are stored with every result.
              </div>
            </div>

            <ol className="grid gap-3 sm:grid-cols-2">
              {WORKFLOW_STEPS.map((item) => (
                <li
                  key={item.step}
                  className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper)] p-4"
                >
                  <span className="font-mono text-[0.6875rem] text-[var(--color-pine)]">{item.step}</span>
                  <p className="mt-1 text-sm font-semibold">{item.label}</p>
                  <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-muted)]">{item.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="boundary" className="border-t border-[var(--color-line)]">
          <div className="mx-auto w-full max-w-6xl px-5 py-16">
            <div className="grid gap-8 rounded-[var(--radius-lg)] border border-[var(--color-pine)] bg-[var(--color-pine-soft)] p-8 lg:grid-cols-[auto_1fr]">
              <div className="flex size-12 items-center justify-center rounded-full bg-[var(--color-pine)] text-white">
                <ShieldCheck className="size-6" aria-hidden />
              </div>
              <div>
                <h2 className="text-[1.4rem]">The network boundary, stated plainly.</h2>
                <div className="mt-4 grid gap-4 text-[0.875rem] leading-relaxed text-[var(--color-ink-soft)] sm:grid-cols-2">
                  <p>
                    <strong className="text-[var(--color-ink)]">What leaves the browser:</strong> requests
                    for model weights you choose to download, and static application assets on first visit.
                  </p>
                  <p>
                    <strong className="text-[var(--color-ink)]">What never leaves:</strong> document text,
                    prompts, embeddings, chat history, summaries, and any generated output.
                  </p>
                  <p>
                    <strong className="text-[var(--color-ink)]">What is not claimed:</strong> local storage
                    is not encrypted at rest, and browser extensions or a compromised device are outside
                    the app's control.
                  </p>
                  <p>
                    <strong className="text-[var(--color-ink)]">What you can verify:</strong> the diagnostics
                    centre logs every outbound request class the application can make.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--color-line)]">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-[1.6rem]">Start with a file you already have.</h2>
              <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
                No account, no API key, no upload queue. The first model download needs a connection.
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" size="lg">
                <Link to="/app" className="inline-flex items-center gap-2">
                  Open LocalFlow
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              </Button>
              <Button variant="outline" size="lg" leadingIcon={<PenLine className="size-4" aria-hidden />}>
                <Link to="/app/writing">Try the writing studio</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--color-line)]">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-8 text-[0.75rem] text-[var(--color-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>LocalFlow AI Studio · {new Date().getFullYear()} · Built as a browser-native engineering case study.</p>
          <p className="font-mono">
            theme: {resolved} · build: static · backend: none
          </p>
        </div>
      </footer>
    </div>
  );
}
