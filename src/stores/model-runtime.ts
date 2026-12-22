import { create } from 'zustand';
import type { AiBackend } from '@/core/types';
import type { LoadProgress } from '@/core/ai/inference/client';
import { inspectModelCache, purgeModelCache } from '@/core/ai/model-cache';

/**
 * Runtime state for the one model the AI worker holds.
 *
 * The cache status is read from the real Cache API, but "ready" is only true
 * once the worker confirms the pipeline initialised. That separation stops the
 * UI claiming a model works because a file happens to be on disk.
 */
export type ModelStatus =
  | 'unknown'
  | 'not-downloaded'
  | 'downloading'
  | 'downloaded'
  | 'loading'
  | 'ready'
  | 'failed'
  | 'cache-unavailable';

interface ModelRuntimeState {
  modelId: string | null;
  status: ModelStatus;
  backend: AiBackend | null;
  progress: { loaded: number; total: number; file?: string; stage: 'download' | 'initialise' } | null;
  loadDurationMs: number | null;
  error: { message: string; code: string; recoverable: boolean } | null;
  cacheFileCount: number;
  cacheKnownBytes: number;

  setModelId: (modelId: string) => void;
  beginDownload: () => void;
  reportProgress: (progress: LoadProgress) => void;
  markDownloaded: (backend: AiBackend, durationMs: number) => void;
  markLoading: () => void;
  markReady: (backend: AiBackend, durationMs: number) => void;
  markFailed: (error: { message: string; code: string; recoverable: boolean }) => void;
  markCacheUnavailable: () => void;
  refreshCacheStatus: (modelId: string) => Promise<void>;
  removeCachedModel: (modelId: string) => Promise<void>;
  reset: () => void;
}

const initialState = {
  modelId: null,
  status: 'unknown' as ModelStatus,
  backend: null,
  progress: null,
  loadDurationMs: null,
  error: null,
  cacheFileCount: 0,
  cacheKnownBytes: 0,
};

export const useModelRuntime = create<ModelRuntimeState>((set) => ({
  ...initialState,

  setModelId: (modelId) => set({ modelId }),
  beginDownload: () =>
    set({ status: 'downloading', error: null, progress: { loaded: 0, total: 0, stage: 'download' } }),
  reportProgress: (progress) =>
    set({
      progress: {
        loaded: progress.loaded,
        total: progress.total,
        stage: progress.stage,
        ...(progress.file ? { file: progress.file } : {}),
      },
    }),
  markDownloaded: (backend, durationMs) =>
    set({
      status: 'downloaded',
      backend,
      progress: null,
      loadDurationMs: durationMs,
      error: null,
    }),
  markLoading: () => set({ status: 'loading', error: null }),
  markReady: (backend, durationMs) =>
    set((state) => ({
      status: 'ready',
      backend,
      progress: null,
      // A cached warm start reports 0 ms; keep the original cold-load figure.
      loadDurationMs: durationMs > 0 ? durationMs : state.loadDurationMs,
      error: null,
    })),
  markFailed: (error) => set({ status: 'failed', error, progress: null }),
  markCacheUnavailable: () => set({ status: 'cache-unavailable' }),

  refreshCacheStatus: async (modelId) => {
    const inspection = await inspectModelCache(modelId);
    set((state) => ({
      cacheFileCount: inspection.fileCount,
      cacheKnownBytes: inspection.knownBytes,
      status:
        inspection.status === 'unavailable'
          ? 'cache-unavailable'
          : state.status === 'ready' || state.status === 'loading' || state.status === 'downloading'
            ? state.status
            : inspection.status === 'empty'
              ? 'not-downloaded'
              : 'downloaded',
    }));
  },

  removeCachedModel: async (modelId) => {
    await purgeModelCache(modelId);
    set({
      status: 'not-downloaded',
      backend: null,
      progress: null,
      loadDurationMs: null,
      cacheFileCount: 0,
      cacheKnownBytes: 0,
    });
  },

  reset: () => set({ ...initialState }),
}));
