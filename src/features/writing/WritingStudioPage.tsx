import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Download, FileText, RefreshCcw, Sparkles, Square, Trash2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Field';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { getDatabase, type DraftRecord } from '@/core/storage/database';
import { BASE_SYSTEM_PROMPT, runLocalTask, TaskCancelledError } from '@/core/ai/tasks/run-task';
import { modelsByTask } from '@/core/ai/model-registry/models';
import { selectInitialBackend } from '@/core/ai/capabilities';
import { useConsent } from '@/stores/consent';
import { useModelRuntime } from '@/stores/model-runtime';
import { ModelConsentDialog } from '@/features/models/ModelConsentDialog';
import { downloadText } from '@/lib/download';
import { formatDuration, slugify, wordCount } from '@/lib/format';
import { cx } from '@/lib/cx';

const DEFAULT_MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

interface Preset {
  id: string;
  label: string;
  tone: string;
  instruction: string;
  maxTokens: number;
}

const PRESETS: Preset[] = [
  {
    id: 'grammar',
    label: 'Grammar & spelling',
    tone: 'Correct errors only',
    instruction:
      'Correct grammar, spelling and punctuation. Preserve the writer\'s wording, structure and meaning. Return only the corrected text.',
    maxTokens: 512,
  },
  {
    id: 'clarity',
    label: 'Clarity',
    tone: 'Simpler, cleaner',
    instruction:
      'Rewrite for clarity. Keep every fact and qualifier. Remove repetition. Return only the rewritten text.',
    maxTokens: 512,
  },
  {
    id: 'concise',
    label: 'Concise',
    tone: 'Shorter',
    instruction:
      'Tighten this text to roughly 70% of its length without losing meaning. Return only the result.',
    maxTokens: 400,
  },
  {
    id: 'professional',
    label: 'Professional',
    tone: 'Formal, neutral',
    instruction:
      'Rewrite in a professional, neutral register suitable for a workplace email. Keep the meaning and do not add commitments. Return only the rewritten text.',
    maxTokens: 512,
  },
  {
    id: 'friendly',
    label: 'Friendly',
    tone: 'Warm, direct',
    instruction: 'Rewrite in a warm, approachable tone while staying professional. Return only the rewritten text.',
    maxTokens: 512,
  },
  {
    id: 'academic',
    label: 'Academic',
    tone: 'Precise, cited-safe',
    instruction:
      'Rewrite in an academic register with precise vocabulary. Do not introduce citations or claims that are not present. Return only the rewritten text.',
    maxTokens: 600,
  },
  {
    id: 'expand',
    label: 'Expand',
    tone: 'More detail',
    instruction:
      'Expand this text with more specific detail drawn only from what is present. If detail is missing, say so rather than inventing it.',
    maxTokens: 600,
  },
  {
    id: 'simplify',
    label: 'Simplify',
    tone: 'Plain language',
    instruction:
      'Rewrite in plain language for a general reader. Define jargon inline. Keep all nuance that affects meaning.',
    maxTokens: 600,
  },
];

interface RunState {
  status: 'idle' | 'running' | 'done' | 'error';
  streamed: string;
  durationMs: number | null;
  tokensPerSecond: number | null;
  message?: string;
}

export default function WritingStudioPage() {
  const toast = useToast();
  const runtime = useModelRuntime();
  const hasConsent = useConsent((state) => state.hasConsent);

  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [presetId, setPresetId] = useState('clarity');
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const [run, setRun] = useState<RunState>({ status: 'idle', streamed: '', durationMs: null, tokensPerSecond: null });
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const preset = PRESETS.find((entry) => entry.id === presetId) ?? PRESETS[0]!;

  useEffect(() => {
    void getDatabase().drafts.orderBy('updatedAt').reverse().toArray().then(setDrafts);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const refreshDrafts = async () => {
    setDrafts(await getDatabase().drafts.orderBy('updatedAt').reverse().toArray());
  };

  const persistDraft = useCallback(
    async (text: string) => {
      const id = activeDraftId ?? crypto.randomUUID();
      const now = Date.now();
      const record: DraftRecord = {
        id,
        title: input.trim().slice(0, 50) || 'Untitled draft',
        input,
        output: text,
        preset: presetId,
        createdAt: now,
        updatedAt: now,
      };
      await getDatabase().drafts.put(record);
      setActiveDraftId(id);
      setDrafts(await getDatabase().drafts.orderBy('updatedAt').reverse().toArray());
    },
    [activeDraftId, input, presetId],
  );

  const execute = useCallback(
    async (useModel: boolean) => {
      const trimmed = input.trim();
      if (!trimmed) {
        toast.error('Nothing to rewrite', 'Paste or type some text first.');
        return;
      }

      setRun({ status: 'running', streamed: '', durationMs: null, tokensPerSecond: null });
      setOutput('');

      const controller = new AbortController();
      abortRef.current = controller;

      const backend = runtime.backend ?? selectInitialBackend({ secureContext: window.isSecureContext, webgpuApi: 'gpu' in navigator, wasm: true, simd: true, isMobile: false, deviceMemoryGb: null, hardwareConcurrency: navigator.hardwareConcurrency });

      try {
        if (!useModel) {
          // Deterministic cleanup: real, if limited, and never pretends to be AI.
          const cleaned = trimmed
            .replace(/[ \t]+/g, ' ')
            .replace(/\s+([,.!?;:])/g, '$1')
            .split('\n')
            .map((line) => line.trim())
            .join('\n')
            .trim();
          setOutput(cleaned);
          setRun({ status: 'done', streamed: cleaned, durationMs: 0, tokensPerSecond: null });
          await persistDraft(cleaned);
          return;
        }

        const result = await runLocalTask({
          modelId,
          backend,
          messages: [
            { role: 'system', content: BASE_SYSTEM_PROMPT },
            {
              role: 'user',
              content: `${preset.instruction}\n\nText:\n"""\n${trimmed}\n"""`,
            },
          ],
          maxNewTokens: preset.maxTokens,
          temperature: 0.2,
          signal: controller.signal,
          modelAlreadyLoaded: runtime.status === 'ready' && runtime.modelId === modelId,
          onToken: (text) => setRun((current) => ({ ...current, streamed: text })),
          onModelLoad: (progress) => useModelRuntime.getState().reportProgress(progress),
        });

        setOutput(result.text);
        setRun({
          status: 'done',
          streamed: result.text,
          durationMs: result.durationMs,
          tokensPerSecond: result.tokensPerSecond,
        });
        await persistDraft(result.text);
      } catch (error) {
        if (error instanceof TaskCancelledError) {
          setRun({ status: 'idle', streamed: '', durationMs: null, tokensPerSecond: null });
          toast.info('Cancelled');
        } else {
          const message = error instanceof Error ? error.message : 'Rewrite failed.';
          setRun({ status: 'error', streamed: '', durationMs: null, tokensPerSecond: null, message });
          toast.error('The model could not complete the rewrite', message);
        }
      }
    },
    [input, modelId, preset, runtime, toast, persistDraft],
  );

  const start = () => {
    if (!hasConsent(modelId)) {
      setConsentOpen(true);
      return;
    }
    void execute(true);
  };

  const openDraft = async (draft: DraftRecord) => {
    setInput(draft.input);
    setOutput(draft.output);
    setPresetId(draft.preset);
    setActiveDraftId(draft.id);
    setRun({ status: 'done', streamed: draft.output, durationMs: null, tokensPerSecond: null });
  };

  const deleteDraft = async (id: string) => {
    await getDatabase().drafts.delete(id);
    if (activeDraftId === id) {
      setActiveDraftId(null);
      setOutput('');
    }
    await refreshDrafts();
    toast.success('Draft deleted');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      toast.success('Copied');
    } catch {
      toast.error('Clipboard blocked', 'Select the text and copy manually.');
    }
  };

  const inputWords = wordCount(input);
  const outputWords = wordCount(output);
  const delta = inputWords ? Math.round(((outputWords - inputWords) / inputWords) * 100) : 0;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Writing studio</p>
          <h1 className="mt-1.5 text-[1.9rem]">Rewrite with the local model</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            The original stays editable until you accept a revision. Nothing leaves this browser.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            leadingIcon={<RefreshCcw className="size-4" aria-hidden />}
            onClick={() => void execute(false)}
          >
            Clean formatting
          </Button>
          <Button
            variant="primary"
            leadingIcon={<Sparkles className="size-4" aria-hidden />}
            isLoading={run.status === 'running'}
            onClick={start}
          >
            {run.status === 'running' ? 'Rewriting…' : 'Rewrite with AI'}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[0.75rem] text-[var(--color-ink-muted)]">Preset</span>
        {PRESETS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setPresetId(entry.id)}
            className={cx(
              'rounded-full border px-2.5 py-1 text-[0.75rem] transition-colors',
              entry.id === presetId
                ? 'border-[var(--color-pine)] bg-[var(--color-pine-soft)] font-medium text-[var(--color-pine-strong)]'
                : 'border-[var(--color-line)] text-[var(--color-ink-soft)] hover:border-[var(--color-line-strong)]',
            )}
            title={entry.tone}
          >
            {entry.label}
          </button>
        ))}
        <select
          aria-label="Model"
          value={modelId}
          onChange={(event) => setModelId(event.target.value)}
          className="ml-auto h-8 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.75rem]"
        >
          {modelsByTask('text-generation').map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader
            title="Source"
            eyebrow="Input"
            actions={<span className="text-[0.6875rem] text-[var(--color-ink-muted)]">{inputWords} words</span>}
          />
          <div className="flex flex-1 flex-col p-3">
            <Textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Paste a paragraph, an email draft or an essay section…"
              className="min-h-[22rem] flex-1 resize-none border-0 bg-transparent px-1 text-[0.9375rem] leading-relaxed focus:outline-none"
              aria-label="Text to rewrite"
            />
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Revision"
            eyebrow="Output"
            actions={
              <div className="flex items-center gap-1">
                {output ? (
                  <span className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                    {outputWords} words · {delta >= 0 ? '+' : ''}
                    {delta}%
                  </span>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<Copy className="size-3.5" aria-hidden />}
                  onClick={() => void copy()}
                  disabled={!output}
                >
                  Copy
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<Download className="size-3.5" aria-hidden />}
                  onClick={() =>
                    downloadText(output, `${slugify(input.slice(0, 30) || 'revision')}-revision.txt`)
                  }
                  disabled={!output}
                >
                  Export
                </Button>
              </div>
            }
          />
          <div className="flex flex-1 flex-col p-3">
            {run.status === 'running' ? (
              <div className="space-y-2">
                <ProgressBar value={null} label="Rewriting" />
                <p className="prose-flow whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-[var(--color-ink-soft)]">
                  {run.streamed || 'Waiting for the first tokens…'}
                </p>
              </div>
            ) : (
              <Textarea
                value={output}
                onChange={(event) => setOutput(event.target.value)}
                placeholder="The revised text appears here. You can edit it before copying."
                className="min-h-[22rem] flex-1 resize-none border-0 bg-transparent px-1 text-[0.9375rem] leading-relaxed focus:outline-none"
                aria-label="Revised text"
              />
            )}
            {run.durationMs !== null ? (
              <p className="mt-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
                {formatDuration(run.durationMs)}
                {run.tokensPerSecond ? ` · ${run.tokensPerSecond} tok/s` : ''} · {preset.label}
              </p>
            ) : null}
            {run.status === 'error' ? (
              <div role="alert" className="mt-2 rounded border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-2 text-[0.75rem]">
                {run.message}
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      {run.status === 'running' ? (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            leadingIcon={<Square className="size-3" aria-hidden />}
            onClick={() => abortRef.current?.abort()}
          >
            Stop
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHeader title="Saved drafts" eyebrow="History" description="Stored locally; click to reopen." />
        {drafts.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<FileText className="size-4" aria-hidden />}
              title="No drafts yet"
              description="Every successful rewrite is saved here automatically."
            />
          </div>
        ) : (
          <ul className="divide-y divide-[var(--color-line)]">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex items-center gap-2 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => void openDraft(draft)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[0.8125rem] font-medium">{draft.title}</p>
                  <p className="truncate text-[0.75rem] text-[var(--color-ink-muted)]">
                    {draft.preset} · {wordCount(draft.output)} words
                  </p>
                </button>
                <Badge tone="neutral">{new Date(draft.updatedAt).toLocaleDateString()}</Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete draft ${draft.title}`}
                  onClick={() => void deleteDraft(draft.id)}
                  className="text-[var(--color-danger)]"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ModelConsentDialog
        action={
          consentOpen
            ? {
                modelId,
                backend:
                  runtime.backend ??
                  selectInitialBackend({ secureContext: window.isSecureContext, webgpuApi: 'gpu' in navigator, wasm: true, simd: true, isMobile: false, deviceMemoryGb: null, hardwareConcurrency: navigator.hardwareConcurrency }),
                onLoaded: () => {
                  setConsentOpen(false);
                  void execute(true);
                },
              }
            : null
        }
        onDismiss={() => setConsentOpen(false)}
      />
    </div>
  );
}
