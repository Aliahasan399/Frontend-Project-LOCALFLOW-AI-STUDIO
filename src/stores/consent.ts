import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Consent is recorded per model and per terms edition. If we ever change what
 * the download means (new host, new licence, new size class), bumping
 * TERMS_VERSION forces a fresh, informed decision.
 */
export const TERMS_VERSION = 1;

export interface ConsentRecord {
  modelId: string;
  termsVersion: number;
  acceptedAt: number;
}

interface ConsentState {
  records: Record<string, ConsentRecord>;
  accept: (modelId: string) => void;
  revoke: (modelId: string) => void;
  hasConsent: (modelId: string) => boolean;
}

export const useConsent = create<ConsentState>()(
  persist(
    (set, get) => ({
      records: {},
      accept: (modelId) =>
        set((state) => ({
          records: {
            ...state.records,
            [modelId]: { modelId, termsVersion: TERMS_VERSION, acceptedAt: Date.now() },
          },
        })),
      revoke: (modelId) =>
        set((state) => {
          const next = { ...state.records };
          delete next[modelId];
          return { records: next };
        }),
      hasConsent: (modelId) => {
        const record = get().records[modelId];
        return Boolean(record && record.termsVersion === TERMS_VERSION);
      },
    }),
    { name: 'localflow.model-consent', version: 1 },
  ),
);
