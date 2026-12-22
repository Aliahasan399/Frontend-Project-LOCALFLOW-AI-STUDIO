import { cx } from '@/lib/cx';

interface ProgressBarProps {
  /** Real measured value from 0 to 100, or null when the runtime cannot report it. */
  value: number | null;
  label: string;
  className?: string;
  tone?: 'pine' | 'clay';
}

export function ProgressBar({ value, label, className, tone = 'pine' }: ProgressBarProps) {
  const indeterminate = value === null;
  const clamped = indeterminate ? 0 : Math.max(0, Math.min(100, value));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      aria-valuetext={indeterminate ? 'In progress, exact progress unavailable' : `${Math.round(clamped)}%`}
      className={cx(
        'relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-paper-sunken)]',
        className,
      )}
    >
      <div
        className={cx(
          'h-full rounded-full transition-[width] duration-300 ease-out',
          indeterminate ? 'animate-pulse' : '',
          tone === 'pine' ? 'bg-[var(--color-pine)]' : 'bg-[var(--color-clay)]',
        )}
        style={indeterminate ? { width: '35%' } : { width: `${clamped}%` }}
      />
    </div>
  );
}
