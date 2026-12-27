import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Loader2, RefreshCw, Send, Square, Trash2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { type ChatMessageRecord, type ConversationRecord } from '@/core/storage/database';
import { listDocuments } from '@/core/storage/repositories/documents';
import {
  appendMessage,
  createConversation,
  deleteConversation,
  getConversation,
  getIndexes,
  listConversations,
  putIndex,
} from '@/core/storage/repositories/conversations';
import { buildRagMessages, indexDocument, isInsufficientEvidence, retrieve, type ChunkIndexRecord, type RetrievedPassage } from '@/core/ai/rag/retrieval';
import { runLocalTask, TaskCancelledError } from '@/core/ai/tasks/run-task';
import { modelsByTask } from '@/core/ai/model-registry/models';
import { selectInitialBackend } from '@/core/ai/capabilities';
import { useConsent } from '@/stores/consent';
import { useModelRuntime } from '@/stores/model-runtime';
import { ModelConsentDialog } from '@/features/models/ModelConsentDialog';
import { formatBytes } from '@/lib/format';
import { cx } from '@/lib/cx';
import type { StoredDocument } from '@/core/types';

const DEFAULT_MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

const EXCERPT_CHARACTERS = 220;

/**
 * Builds a stored citation from a retrieved passage. Citations always come
 * from the retrieval pipeline — never from parsing model output — so a model
 * cannot invent a document, page or reference that reaches the UI.
 */
function toCitation(passage: RetrievedPassage, index: number): NonNullable<ChatMessageRecord['citations']>[number] {
  const excerpt =
    passage.text.length > EXCERPT_CHARACTERS
      ? `${passage.text.slice(0, EXCERPT_CHARACTERS)}…`
      : passage.text;
  return {
    index: index + 1,
    documentId: passage.documentId,
    documentName: passage.documentName,
    pageStart: passage.pageStart,
    pageEnd: passage.pageEnd,
    score: passage.score,
    excerpt,
  };
}

export default function DocumentChatPage() {
  const toast = useToast();
  const runtime = useModelRuntime();
  const hasConsent = useConsent((state) => state.hasConsent);

  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [indexes, setIndexes] = useState<ChunkIndexRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [conversation, setConversation] = useState<ConversationRecord | null>(null);
  const [question, setQuestion] = useState('');
  const [streamed, setStreamed] = useState('');
  const [running, setRunning] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const [consentOpen, setConsentOpen] = useState(false);
  const [citations, setCitations] = useState<RetrievedPassage[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [docs, idx, convs] = await Promise.all([listDocuments(), getIndexes(), listConversations()]);
    setDocuments(docs.rows);
    setIndexes(idx);
    setConversations(convs);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [conversation, streamed]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const indexedIds = new Set(indexes.map((index) => index.documentId));
  const needsIndex = selectedIds.filter((id) => !indexedIds.has(id));
  const allEmbedded = indexes
    .filter((index) => selectedIds.includes(index.documentId))
    .every((index) => index.embedded);

  const buildIndexes = async () => {
    if (!needsIndex.length) {
      toast.info('Already indexed', 'Every selected document has an index.');
      return;
    }

    setIndexing(true);
    try {
      for (const id of needsIndex) {
        const doc = documents.find((entry) => entry.id === id);
        if (!doc) continue;
        const record = await indexDocument(doc, { useEmbeddings: true });
        await putIndex(record);
      }

      const refreshed = await getIndexes();
      setIndexes(refreshed);
      const embeddedCount = refreshed.filter((r) => r.embedded).length;

      if (embeddedCount === refreshed.length) {
        toast.success('Indexed with embeddings', 'Semantic retrieval is ready for these documents.');
      } else {
        toast.info(
          'Indexed with limited retrieval',
          'The embedding model could not load, so retrieval uses keyword scoring. Answers will still cite pages.',
        );
      }
    } catch (error) {
      toast.error('Indexing failed', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      setIndexing(false);
    }
  };

  const ensureConversation = async (): Promise<ConversationRecord> => {
    if (conversation) return conversation;
    const created = await createConversation(selectedIds);
    setConversation(created);
    return created;
  };

  const submit = async () => {
    const text = question.trim();
    if (!text) return;
    if (!selectedIds.length) {
      toast.error('Select a document first', 'Chat answers only from documents you choose.');
      return;
    }
    if (!hasConsent(modelId)) {
      setConsentOpen(true);
      return;
    }
    if (needsIndex.length) {
      toast.info('Index these documents first', 'Use "Index documents" so answers can cite pages.');
      return;
    }

    setRunning(true);
    setStreamed('');
    setCitations([]);
    setQuestion('');

    const controller = new AbortController();
    abortRef.current = controller;

    const convo = await ensureConversation();
    const userMessage: ChatMessageRecord = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    await appendMessage(convo.id, userMessage);
    const refreshed = await getConversation(convo.id);
    if (refreshed) setConversation(refreshed);

    const backend = runtime.backend ?? selectInitialBackend({ secureContext: window.isSecureContext, webgpuApi: 'gpu' in navigator, wasm: true, simd: true, isMobile: false, deviceMemoryGb: null, hardwareConcurrency: navigator.hardwareConcurrency });

    try {
      const retrieved = await retrieve({
        query: text,
        indexes: indexes.filter((index) => selectedIds.includes(index.documentId)),
        topK: 4,
      });

      // Deterministic insufficient-evidence gate (QA finding D3): when
      // retrieval produced no usable passages — or in vector mode the best
      // cosine score sits below the weak-evidence floor — refuse without
      // asking the model. A small model handed noise will answer from
      // pretrained knowledge and dress the answer up with citation markers.
      if (isInsufficientEvidence(retrieved.passages, retrieved.mode)) {
        const answer = 'The documents do not contain enough information to answer that.';
        await appendMessage(convo.id, {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: answer,
          createdAt: Date.now(),
          mode: retrieved.mode,
          // Store the weak evidence that was considered and rejected so the
          // refusal is auditable, not magical.
          citations: retrieved.passages.map((passage, index) => toCitation(passage, index)),
        });
        const latest = await getConversation(convo.id);
        if (latest) setConversation(latest);
        toast.info(
          retrieved.passages.length ? 'Evidence too weak to ground an answer' : 'No matching passages',
          retrieved.passages.length
            ? 'The best-matching passages were not relevant, so the model was not asked to guess.'
            : 'Try different wording or index more documents.',
        );
        return;
      }

      setCitations(retrieved.passages);

      const result = await runLocalTask({
        modelId,
        backend,
        messages: buildRagMessages(text, retrieved.passages),
        maxNewTokens: 320,
        temperature: 0.1,
        signal: controller.signal,
        modelAlreadyLoaded: runtime.status === 'ready' && runtime.modelId === modelId,
        onToken: (accumulated) => setStreamed(accumulated),
        onModelLoad: (progress) => useModelRuntime.getState().reportProgress(progress),
      });

      await appendMessage(convo.id, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.text,
        createdAt: Date.now(),
        mode: retrieved.mode,
        citations: retrieved.passages.map((passage, index) => toCitation(passage, index)),
      });

      const latest = await getConversation(convo.id);
      if (latest) setConversation(latest);
      setConversations(await listConversations());
    } catch (error) {
      if (error instanceof TaskCancelledError) {
        toast.info('Cancelled');
      } else {
        const message = error instanceof Error ? error.message : 'The model failed.';
        toast.error('Answer failed', message);
      }
    } finally {
      setRunning(false);
      setStreamed('');
      abortRef.current = null;
    }
  };

  const startNewConversation = () => {
    setConversation(null);
    setCitations([]);
    setStreamed('');
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-4 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Document chat</p>
          <h1 className="mt-1.5 text-[1.9rem]">Ask your documents</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            Answers are built from retrieved passages and cite the page they came from. If the evidence is
            missing, the model says so instead of guessing.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={startNewConversation}>
            New conversation
          </Button>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Sources" eyebrow="Select documents" />
            <div className="max-h-64 overflow-y-auto p-2">
              {documents.length === 0 ? (
                <p className="px-2 py-4 text-[0.75rem] text-[var(--color-ink-muted)]">
                  Import a document first.
                </p>
              ) : (
                documents.map((doc) => {
                  const checked = selectedIds.includes(doc.id);
                  return (
                    <label
                      key={doc.id}
                      className={cx(
                        'flex cursor-pointer items-start gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-[0.75rem]',
                        checked ? 'bg-[var(--color-paper-sunken)]' : 'hover:bg-[var(--color-paper)]',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          setSelectedIds((current) =>
                            event.target.checked
                              ? [...current, doc.id]
                              : current.filter((id) => id !== doc.id),
                          )
                        }
                        className="mt-0.5 size-3.5 accent-[var(--color-pine)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{doc.name}</span>
                        <span className="block text-[0.6875rem] text-[var(--color-ink-muted)]">
                          {doc.pageCount}p · {formatBytes(doc.characterCount)}
                          {indexedIds.has(doc.id) ? ' · indexed' : ''}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="border-t border-[var(--color-line)] p-2">
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                isLoading={indexing}
                leadingIcon={<RefreshCw className="size-3.5" aria-hidden />}
                onClick={() => void buildIndexes()}
                disabled={!selectedIds.length}
              >
                Index documents
              </Button>
              {needsIndex.length ? (
                <p className="mt-1.5 text-[0.6875rem] text-[var(--color-amber)]">
                  {needsIndex.length} selected document(s) still need an index.
                </p>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="History" eyebrow="Conversations" />
            <ul className="max-h-56 overflow-y-auto p-1.5">
              {conversations.length === 0 ? (
                <li className="px-2 py-3 text-[0.75rem] text-[var(--color-ink-muted)]">No conversations yet.</li>
              ) : (
                conversations.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void getConversation(entry.id).then(setConversation)}
                      className={cx(
                        'min-w-0 flex-1 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[0.75rem] hover:bg-[var(--color-paper-sunken)]',
                        conversation?.id === entry.id && 'bg-[var(--color-paper-sunken)] font-medium',
                      )}
                    >
                      <span className="block truncate">{entry.title}</span>
                      <span className="block text-[0.6875rem] text-[var(--color-ink-muted)]">
                        {entry.messages.length} messages
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete conversation ${entry.title}`}
                      onClick={async () => {
                        await deleteConversation(entry.id);
                        if (conversation?.id === entry.id) setConversation(null);
                        setConversations(await listConversations());
                      }}
                      className="rounded p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-danger)]"
                    >
                      <Trash2 className="size-3" aria-hidden />
                    </button>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>

        <Card className="flex min-h-[32rem] flex-col">
          <CardHeader
            title={conversation?.title ?? 'New conversation'}
            eyebrow="Grounded in your documents"
            actions={
              <div className="flex items-center gap-2">
                <Badge tone={allEmbedded && selectedIds.length ? 'pine' : 'neutral'}>
                  {allEmbedded && selectedIds.length ? 'semantic' : 'keyword'}
                </Badge>
                <select
                  aria-label="Model"
                  value={modelId}
                  onChange={(event) => setModelId(event.target.value)}
                  className="h-7 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-1.5 text-[0.6875rem]"
                >
                  {modelsByTask('text-generation').map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
            }
          />

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
            {!conversation || conversation.messages.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="size-4" aria-hidden />}
                title="Nothing asked yet"
                description="Select documents, index them, then ask a question. Answers cite the page they came from."
              />
            ) : (
              conversation.messages.map((message) => (
                <article
                  key={message.id}
                  className={cx(
                    'max-w-[46rem] rounded-[var(--radius-md)] border px-3.5 py-2.5',
                    message.role === 'user'
                      ? 'ml-auto border-[var(--color-line)] bg-[var(--color-paper-sunken)]'
                      : 'border-[var(--color-line)] bg-[var(--color-paper-raised)]',
                  )}
                >
                  <p className="prose-flow whitespace-pre-wrap text-[0.875rem] leading-relaxed">
                    {message.content}
                  </p>
                  {message.citations?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[var(--color-line)] pt-2">
                      {message.citations.map((citation) => (
                        <Badge key={`${message.id}-${citation.index}`} tone="neutral">
                          [{citation.index}] {citation.documentName} · p.{citation.pageStart}
                          {citation.pageEnd !== citation.pageStart ? `–${citation.pageEnd}` : ''}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  {message.citations?.some((citation) => citation.excerpt) ? (
                    <details className="mt-2 border-t border-[var(--color-line)] pt-2">
                      <summary className="cursor-pointer text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                        Retrieved evidence ({message.citations.length})
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {message.citations.map((citation) => (
                          <li key={citation.index} className="text-[0.75rem]">
                            <p className="font-medium text-[var(--color-ink)]">
                              [{citation.index}] {citation.documentName} · p.{citation.pageStart}
                              {citation.pageEnd !== citation.pageStart ? `–${citation.pageEnd}` : ''}
                            </p>
                            {citation.excerpt ? (
                              <p className="mt-0.5 whitespace-pre-wrap text-[var(--color-ink-muted)]">
                                “{citation.excerpt}”
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {message.mode === 'lexical' ? (
                    <p className="mt-1.5 text-[0.6875rem] text-[var(--color-amber)]">
                      Retrieved by keyword, not embeddings.
                    </p>
                  ) : null}
                </article>
              ))
            )}

            {running ? (
              <article className="max-w-[46rem] rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] px-3.5 py-2.5">
                {citations.length ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {citations.map((citation, index) => (
                      <Badge key={index} tone="neutral">
                        [{index + 1}] p.{citation.pageStart}
                        {citation.pageEnd !== citation.pageStart ? `–${citation.pageEnd}` : ''}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-[0.75rem] text-[var(--color-ink-muted)]">
                    <Loader2 className="size-3 animate-spin" aria-hidden /> Retrieving passages…
                  </p>
                )}
                <p className="prose-flow whitespace-pre-wrap text-[0.875rem] leading-relaxed">
                  {streamed || '…'}
                </p>
              </article>
            ) : null}
          </div>

          <form
            className="flex items-end gap-2 border-t border-[var(--color-line)] p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void submit();
                }
              }}
              rows={2}
              placeholder="What does the report say about retention?"
              aria-label="Your question"
              className="min-h-11 flex-1 resize-none rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-3 py-2 text-sm placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-pine)] focus:outline-none"
            />
            {running ? (
              <Button
                variant="outline"
                leadingIcon={<Square className="size-3" aria-hidden />}
                onClick={() => abortRef.current?.abort()}
              >
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                leadingIcon={<Send className="size-4" aria-hidden />}
                disabled={!question.trim()}
              >
                Ask
              </Button>
            )}
          </form>
        </Card>
      </div>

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
                  void submit();
                },
              }
            : null
        }
        onDismiss={() => setConsentOpen(false)}
      />
    </div>
  );
}
