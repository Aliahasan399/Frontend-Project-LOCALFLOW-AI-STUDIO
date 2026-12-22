import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';

type Tone = 'neutral' | 'pine' | 'clay' | 'amber' | 'danger' | 'muted';

const TONES: Record<Tone, string> = {
  neutral: 'bg-[var(--color-paper-sunken)] text-[var(--color-ink-soft)] border-[var(--color-line)]',
  pine: 'bg-[var(--color-pine-soft)] text-[var(--color-pine-strong)] border-transparent',
  clay: 'bg-[var(--color-clay-soft)] text-[var(--color-clay)] border-transparent',
  amber: 'bg-[var(--color-amber-soft)] text-[var(--color-amber)] border-transparent',
  danger: 'bg-[var(--color-danger-soft)] text-[var(--color-danger)] border-transparent',
  muted: 'bg-transparent text-[var(--color-ink-muted)] border-[var(--color-line)]',
};

interface BadgeProps {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  /** Non-text status dots help people who cannot distinguish the tint alone. */
  withDot?: boolean;
}

export function Badge({ children, tone = 'neutral', className, withDot = false }: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium tracking-wide',
        TONES[tone],
        className,
      )}
    >
      {withDot ? <span className="size-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}
