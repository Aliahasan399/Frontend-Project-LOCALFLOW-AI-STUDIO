import type { ReactNode } from 'react';
import { cx } from '@/lib/cx';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cx(
        'flex flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border border-dashed border-[var(--color-line-strong)] px-6 py-12 text-center',
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-full bg-[var(--color-paper-sunken)] text-[var(--color-ink-muted)]">
        {icon}
      </div>
      <div className="max-w-sm">
        <p className="text-sm font-semibold text-[var(--color-ink)]">{title}</p>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--color-ink-muted)]">{description}</p>
      </div>
      {action}
    </div>
  );
}
