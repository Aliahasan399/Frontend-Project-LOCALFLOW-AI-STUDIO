import { create } from 'zustand';

export interface JobRecord {
  id: string;
  kind: string;
  label: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  detail?: string;
  startedAt: number;
  finishedAt?: number;
}

interface JobState {
  jobs: JobRecord[];
  start: (job: Omit<JobRecord, 'startedAt' | 'status'>) => void;
  update: (id: string, patch: Partial<Pick<JobRecord, 'status' | 'detail' | 'label'>>) => void;
  finish: (id: string, status: JobRecord['status'], detail?: string) => void;
  clearFinished: () => void;
}

/** A small in-memory activity log; real counters live in each module. */
export const useJobs = create<JobState>((set) => ({
  jobs: [],
  start: (job) =>
    set((state) => ({
      jobs: [{ ...job, status: 'running' as const, startedAt: Date.now() }, ...state.jobs].slice(0, 25),
    })),
  update: (id, patch) =>
    set((state) => ({ jobs: state.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)) })),
  finish: (id, status, detail) =>
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === id ? { ...job, status, finishedAt: Date.now(), ...(detail ? { detail } : {}) } : job,
      ),
    })),
  clearFinished: () => set((state) => ({ jobs: state.jobs.filter((job) => job.status === 'running') })),
}));
