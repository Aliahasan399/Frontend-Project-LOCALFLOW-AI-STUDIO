import { useCallback, useEffect, useRef, useState } from 'react';
import { CancelledError, runSummaryPipeline, type SummaryPipelineProgress, type SummaryPipelineResult } from '@/core/ai/summarization/pipeline';
import { selectInitialBackend } from '@/core/ai/capabilities';
import { useConsent } from '@/stores/consent';
import { useModelRuntime } from '@/stores/model-runtime';
import { useToast } from '@/components/feedback/ToastProvider';
import type { AiBackend, StoredDocument, SummaryStyle } from '@/core/types';

interface UseSummaryRunnerOptions {
  document: StoredDocument | null;
  modelId: string;
  style: SummaryStyle;
  customInstructions: string;
  /** Called once the pipeline finishes successfully, before the toast appears. */
  onComplete: (result: SummaryPipelineResult) => Promise<void> | void;
}

interface ConsentRequest {
  modelId: string;
  backend: AiBackend;
}

/**
 * Owns everything about a summarisation run: consent gating, backend choice,
 * streaming progress, cancellation and error text.
 *
 * Persistence stays in the page so this hook can be reused by any future
 * screen (batch workflows, templates) without dragging storage along.
 */
export function useSummaryRunner({
  document,
  modelId,
  style,
  customInstructions,
  onComplete,
}: UseSummaryRunnerOptions) {
  const toast = useToast();
  const hasConsent = useConsent((state) => state.hasConsent);
  const [progress, setProgress] = useState<SummaryPipelineProgress | null>(null);
  const [streamed, setStreamed] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingConsent, setPendingConsent] = useState<ConsentRequest | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  // Keep the latest callback without making it a dependency of `run`.
  const completeRef = useRef(onComplete);
  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);

  // Abort whatever is streaming if the page unmounts mid-run.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const run = useCallback(async () => {
    if (!document) return;
    // Structural single-run invariant: the button's disabled attribute is
    // markup timing — two start() calls inside one tick (before React commits
    // `running`) would otherwise run the pipeline twice and persist two
    // records. The ref makes "one run at a time" true regardless of render
    // scheduling.
    if (runningRef.current) return;
    runningRef.current = true;

    setRunning(true);
    setError(null);
    setStreamed('');

    const controller = new AbortController();
    abortRef.current = controller;

    const runtime = useModelRuntime.getState();
    const backend: AiBackend =
      runtime.status === 'ready' && runtime.backend
        ? runtime.backend
        : selectInitialBackend({
            secureContext: window.isSecureContext,
            webgpuApi: 'gpu' in navigator,
            wasm: typeof WebAssembly === 'object',
            simd: true,
            isMobile: false,
            deviceMemoryGb: null,
            hardwareConcurrency: navigator.hardwareConcurrency || null,
          });

    try {
      const result = await runSummaryPipeline({
        document,
        style,
        customInstructions,
        modelId,
        backend,
        signal: controller.signal,
        modelAlreadyLoaded: runtime.status === 'ready' && runtime.modelId === modelId,
        onProgress: (update) => {
          setProgress(update);
          if (update.streamingText !== undefined) setStreamed(update.streamingText);
        },
        onModelLoad: (loadProgress) => {
          useModelRuntime.getState().reportProgress(loadProgress);
        },
      });

      await completeRef.current(result);
    } catch (caught) {
      if (caught instanceof CancelledError) {
        toast.info('Cancelled', 'The document and any earlier summaries are untouched.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Summarisation failed.');
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
      setProgress(null);
      abortRef.current = null;
    }
  }, [customInstructions, document, modelId, style, toast]);

  /**
   * The user-facing entry point. Without recorded consent this opens the
   * download dialog and does *not* touch the network.
   */
  const start = useCallback(async () => {
    if (!document) return;

    if (!hasConsent(modelId)) {
      setPendingConsent({
        modelId,
        backend: selectInitialBackend({
          secureContext: window.isSecureContext,
          webgpuApi: 'gpu' in navigator,
          wasm: typeof WebAssembly === 'object',
          simd: true,
          isMobile: false,
          deviceMemoryGb: null,
          hardwareConcurrency: navigator.hardwareConcurrency || null,
        }),
      });
      return;
    }

    await run();
  }, [document, hasConsent, modelId, run]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return {
    run,
    start,
    cancel,
    progress,
    streamed,
    running,
    error,
    pendingConsent,
    setPendingConsent,
    clearError: () => setError(null),
  };
}
