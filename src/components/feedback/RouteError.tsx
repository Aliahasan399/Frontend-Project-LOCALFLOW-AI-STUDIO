import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface ErrorBoundaryProps {
  error: Error;
  reset: () => void;
  scope?: string;
}

/**
 * Shown when a route-level render throws. We log the error for developers and
 * give the user one recovery action that keeps their local data intact.
 */
export function RouteError({ error, reset, scope = 'this page' }: ErrorBoundaryProps) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-6">
      <div className="flex items-center gap-2 text-[var(--color-danger)]">
        <AlertTriangle className="size-5" aria-hidden />
        <h2 className="text-lg font-semibold">Something broke while rendering {scope}</h2>
      </div>
      <p className="text-sm text-[var(--color-ink-soft)]">
        Your documents and results are still stored locally. Reload the view to try again; if the
        problem repeats, export your data from the Privacy centre before clearing anything.
      </p>
      <p className="font-mono text-xs text-[var(--color-ink-muted)]">{error.message}</p>
      <Button variant="secondary" leadingIcon={<RotateCcw className="size-4" aria-hidden />} onClick={reset}>
        Reload this view
      </Button>
    </div>
  );
}
