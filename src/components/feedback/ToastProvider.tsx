import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cx } from '@/lib/cx';

type ToastTone = 'success' | 'error' | 'info' | 'warning';

interface ToastRecord {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  push: (toast: Omit<ToastRecord, 'id'>) => string;
  dismiss: (id: string) => void;
  success: (title: string, description?: string) => string;
  error: (title: string, description?: string) => string;
  info: (title: string, description?: string) => string;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONE_STYLES: Record<ToastTone, string> = {
  success: 'border-l-[var(--color-pine)]',
  error: 'border-l-[var(--color-danger)]',
  warning: 'border-l-[var(--color-amber)]',
  info: 'border-l-[var(--color-line-strong)]',
};

const TONE_ICONS: Record<ToastTone, ReactNode> = {
  success: <CheckCircle2 className="size-4 text-[var(--color-pine)]" aria-hidden />,
  error: <AlertTriangle className="size-4 text-[var(--color-danger)]" aria-hidden />,
  warning: <AlertTriangle className="size-4 text-[var(--color-amber)]" aria-hidden />,
  info: <Info className="size-4 text-[var(--color-ink-muted)]" aria-hidden />,
};

const AUTO_DISMISS_MS = 6000;

function createToastApi(setToasts: (update: (current: ToastRecord[]) => ToastRecord[]) => void): ToastApi {
  let counter = 0;

  const dismiss = (id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  };

  const push = (toast: Omit<ToastRecord, 'id'>) => {
    counter += 1;
    const id = `toast-${counter}`;
    setToasts((current) => [...current.slice(-3), { ...toast, id }]);
    return id;
  };

  return {
    push,
    dismiss,
    success: (title, description) => push({ tone: 'success', title, ...(description ? { description } : {}) }),
    error: (title, description) => push({ tone: 'error', title, ...(description ? { description } : {}) }),
    info: (title, description) => push({ tone: 'info', title, ...(description ? { description } : {}) }),
  };
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const api = useMemo(() => createToastApi(setToasts), []);
  const timers = useRef(new Map<string, number>());

  // Toasts are polite by default; errors are announced assertively inside the viewport.
  useEffect(() => {
    for (const toast of toasts) {
      if (timers.current.has(toast.id)) continue;
      const handle = window.setTimeout(() => {
        setToasts((current) => current.filter((item) => item.id !== toast.id));
        timers.current.delete(toast.id);
      }, AUTO_DISMISS_MS);
      timers.current.set(toast.id, handle);
    }
    return () => undefined;
  }, [toasts]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((handle) => window.clearTimeout(handle));
      pending.clear();
    };
  }, []);

  const dismiss = useCallback((id: string) => api.dismiss(id), [api]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        // aria-live alone makes this a live region; each toast carries its own
        // role="status"/"alert". An aria-label here would be prohibited on a
        // generic div (axe: aria-prohibited-attr).
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role={toast.tone === 'error' ? 'alert' : 'status'}
              className={cx(
                'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-[var(--radius-md)] border border-l-2 border-[var(--color-line)] bg-[var(--color-paper-raised)] p-3 shadow-lift',
                TONE_STYLES[toast.tone],
              )}
            >
              <span className="mt-0.5">{TONE_ICONS[toast.tone]}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--color-ink)]">{toast.title}</p>
                {toast.description ? (
                  <p className="mt-0.5 text-[0.8125rem] text-[var(--color-ink-muted)]">{toast.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-paper-sunken)] hover:text-[var(--color-ink)]"
                aria-label={`Dismiss notification: ${toast.title}`}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside a ToastProvider');
  return context;
}
