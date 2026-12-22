import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, ListChecks, Sparkles, Square, Trash2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Field';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { type MeetingRecord } from '@/core/storage/database';
import { deleteMeeting, listMeetings, saveMeeting, updateMeeting } from '@/core/storage/repositories/conversations';
import {
  buildMeetingMessages,
  heuristicExtraction,
  meetingToCsv,
  meetingToMarkdown,
  parseMeetingExtraction,
  type MeetingExtraction,
} from '@/core/ai/meetings/extraction';
import { runLocalTask, TaskCancelledError } from '@/core/ai/tasks/run-task';
import { modelsByTask } from '@/core/ai/model-registry/models';
import { selectInitialBackend } from '@/core/ai/capabilities';
import { useConsent } from '@/stores/consent';
import { useModelRuntime } from '@/stores/model-runtime';
import { ModelConsentDialog } from '@/features/models/ModelConsentDialog';
import { downloadText } from '@/lib/download';
import { formatDuration } from '@/lib/format';
import { cx } from '@/lib/cx';

const DEFAULT_MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

export default function MeetingsPage() {
  const toast = useToast();
  const runtime = useModelRuntime();
  const hasConsent = useConsent((state) => state.hasConsent);

  const [title, setTitle] = useState('Weekly sync');
  const [notes, setNotes] = useState('');
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const [consentOpen, setConsentOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const active = meetings.find((meeting) => meeting.id === activeId) ?? null;

  const refresh = useCallback(async () => {
    const rows = await listMeetings();
    setMeetings(rows);
    return rows;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const extract = async (useModel: boolean) => {
    const trimmed = notes.trim();
    if (!trimmed) {
      toast.error('No notes to extract', 'Paste your meeting notes first.');
      return;
    }

    let extraction: MeetingExtraction;
    let usedModel = false;
    let durationMs = 0;

    if (useModel) {
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;

      const backend =
        runtime.backend ??
        selectInitialBackend({
          secureContext: window.isSecureContext,
          webgpuApi: 'gpu' in navigator,
          wasm: true,
          simd: true,
          isMobile: false,
          deviceMemoryGb: null,
          hardwareConcurrency: navigator.hardwareConcurrency,
        });

      try {
        const result = await runLocalTask({
          modelId,
          backend,
          messages: buildMeetingMessages(trimmed),
          maxNewTokens: 480,
          temperature: 0.1,
          signal: controller.signal,
          modelAlreadyLoaded: runtime.status === 'ready' && runtime.modelId === modelId,
          onModelLoad: (progress) => useModelRuntime.getState().reportProgress(progress),
        });

        extraction = parseMeetingExtraction(result.text);
        durationMs = result.durationMs;
        usedModel = true;

        if (!extraction.decisions.length && !extraction.actionItems.length) {
          toast.info(
            'The model found nothing structured',
            'Switching to the deterministic scan so you still get usable output.',
          );
          extraction = heuristicExtraction(trimmed);
          usedModel = false;
        }
      } catch (error) {
        if (error instanceof TaskCancelledError) {
          setRunning(false);
          abortRef.current = null;
          return;
        }
        toast.error(
          'Extraction failed',
          error instanceof Error ? error.message : 'Falling back to the deterministic scan.',
        );
        extraction = heuristicExtraction(trimmed);
      } finally {
        setRunning(false);
        abortRef.current = null;
      }
    } else {
      extraction = heuristicExtraction(trimmed);
    }

    const record: MeetingRecord = {
      id: crypto.randomUUID(),
      title: title.trim() || 'Meeting notes',
      sourceName: 'pasted notes',
      notes: trimmed,
      extraction,
      modelId: usedModel ? modelId : null,
      usedModel,
      createdAt: Date.now(),
      durationMs,
    };

    await saveMeeting(record);
    await refresh();
    setActiveId(record.id);
    toast.success(usedModel ? 'Meeting extracted' : 'Notes structured deterministically');
  };

  const start = () => {
    if (!hasConsent(modelId)) {
      setConsentOpen(true);
      return;
    }
    void extract(true);
  };

  const toggleAction = async (actionId: string) => {
    if (!active) return;
    const extraction: MeetingExtraction = {
      ...active.extraction,
      actionItems: active.extraction.actionItems.map((item) =>
        item.id === actionId ? { ...item, done: !item.done } : item,
      ),
    };
    await updateMeeting(active.id, { extraction });
    await refresh();
  };

  const removeMeeting = async (id: string) => {
    await deleteMeeting(id);
    if (activeId === id) setActiveId(null);
    await refresh();
    toast.success('Meeting deleted');
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header>
        <p className="eyebrow">Meeting assistant</p>
        <h1 className="mt-1.5 text-[1.9rem]">Notes into decisions and actions</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
          Owners and deadlines are only filled in when the notes state them. Nothing is invented.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Notes" eyebrow="Source" />
          <div className="space-y-3 p-4">
            <div>
              <label htmlFor="meeting-title" className="text-[0.8125rem] font-medium">
                Title
              </label>
              <input
                id="meeting-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="mt-1.5 h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2.5 text-[0.8125rem]"
              />
            </div>

            <div>
              <label htmlFor="meeting-notes" className="text-[0.8125rem] font-medium">
                Paste your notes
              </label>
              <Textarea
                id="meeting-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={12}
                className="mt-1.5 min-h-56"
                placeholder={
                  'Decided to move the release to March 4.\nPriya to draft the migration guide by Friday.\nOpen question: do we keep the legacy export?'
                }
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                onClick={start}
                isLoading={running}
                leadingIcon={<Sparkles className="size-4" aria-hidden />}
              >
                Extract with AI
              </Button>
              <Button variant="secondary" onClick={() => void extract(false)} disabled={running}>
                Deterministic scan
              </Button>
              {running ? (
                <Button
                  variant="outline"
                  size="sm"
                  leadingIcon={<Square className="size-3" aria-hidden />}
                  onClick={() => abortRef.current?.abort()}
                >
                  Stop
                </Button>
              ) : null}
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
          </div>
        </Card>

        <Card>
          <CardHeader
            title={active ? active.title : 'Extraction'}
            eyebrow="Result"
            actions={
              active ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    leadingIcon={<Download className="size-3.5" aria-hidden />}
                    onClick={() =>
                      downloadText(
                        meetingToMarkdown(active.extraction, { title: active.title, createdAt: active.createdAt }),
                        `${active.title.replace(/\s+/g, '-').toLowerCase()}.md`,
                        'text/markdown',
                      )
                    }
                  >
                    Markdown
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      downloadText(meetingToCsv(active.extraction), `${active.title.replace(/\s+/g, '-').toLowerCase()}-actions.csv`, 'text/csv')
                    }
                  >
                    CSV
                  </Button>
                </div>
              ) : null
            }
          />
          <div className="space-y-4 p-4">
            {!active ? (
              <EmptyState
                icon={<ListChecks className="size-4" aria-hidden />}
                title="No extraction yet"
                description="Paste notes and run an extraction, or use the deterministic scan without any model."
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
                  <Badge tone={active.usedModel ? 'pine' : 'neutral'}>
                    {active.usedModel ? 'local model' : 'deterministic'}
                  </Badge>
                  {active.durationMs ? <span>{formatDuration(active.durationMs)}</span> : null}
                </div>

                {active.extraction.overview ? (
                  <section>
                    <p className="eyebrow">Overview</p>
                    <p className="mt-1 text-[0.875rem] text-[var(--color-ink-soft)]">{active.extraction.overview}</p>
                  </section>
                ) : null}

                <section>
                  <p className="eyebrow">Decisions ({active.extraction.decisions.length})</p>
                  {active.extraction.decisions.length ? (
                    <ul className="mt-1 space-y-1 text-[0.8125rem]">
                      {active.extraction.decisions.map((decision) => (
                        <li key={decision} className="flex gap-2">
                          <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--color-pine)]" aria-hidden />
                          {decision}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">None recorded.</p>
                  )}
                </section>

                <section>
                  <p className="eyebrow">Action items ({active.extraction.actionItems.length})</p>
                  {active.extraction.actionItems.length ? (
                    <ul className="mt-1 space-y-1.5">
                      {active.extraction.actionItems.map((item) => (
                        <li key={item.id} className="flex items-start gap-2 text-[0.8125rem]">
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={() => void toggleAction(item.id)}
                            className="mt-0.5 size-3.5 accent-[var(--color-pine)]"
                            aria-label={`Mark done: ${item.description}`}
                          />
                          <span className={cx(item.done && 'text-[var(--color-ink-muted)] line-through')}>
                            {item.description}
                            <span className="mt-0.5 block text-[0.6875rem] text-[var(--color-ink-muted)]">
                              Owner: {item.owner ?? 'not stated'} · Due: {item.deadline ?? 'not stated'}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">None recorded.</p>
                  )}
                </section>

                <section>
                  <p className="eyebrow">Open questions ({active.extraction.openQuestions.length})</p>
                  {active.extraction.openQuestions.length ? (
                    <ul className="mt-1 list-disc pl-4 text-[0.8125rem]">
                      {active.extraction.openQuestions.map((question) => (
                        <li key={question}>{question}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">None recorded.</p>
                  )}
                </section>
              </>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Saved meetings" eyebrow="History" />
        {meetings.length === 0 ? (
          <p className="p-4 text-[0.8125rem] text-[var(--color-ink-muted)]">No extractions saved yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-line)]">
            {meetings.map((meeting) => (
              <li key={meeting.id} className="flex items-center gap-2 px-4 py-2.5">
                <button type="button" onClick={() => setActiveId(meeting.id)} className="min-w-0 flex-1 text-left">
                  <p className="truncate text-[0.8125rem] font-medium">{meeting.title}</p>
                  <p className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                    {meeting.extraction.actionItems.length} actions ·{' '}
                    {new Date(meeting.createdAt).toLocaleDateString()}
                  </p>
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete ${meeting.title}`}
                  className="text-[var(--color-danger)]"
                  onClick={() => void removeMeeting(meeting.id)}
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
                  selectInitialBackend({
                    secureContext: window.isSecureContext,
                    webgpuApi: 'gpu' in navigator,
                    wasm: true,
                    simd: true,
                    isMobile: false,
                    deviceMemoryGb: null,
                    hardwareConcurrency: navigator.hardwareConcurrency,
                  }),
                onLoaded: () => {
                  setConsentOpen(false);
                  void extract(true);
                },
              }
            : null
        }
        onDismiss={() => setConsentOpen(false)}
      />
    </div>
  );
}
