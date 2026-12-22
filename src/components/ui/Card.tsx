import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '@/lib/cx';

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        'rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] shadow-card',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
  as?: 'h2' | 'h3';
}

export function CardHeader({ title, description, actions, eyebrow, as = 'h3' }: CardHeaderProps) {
  const Heading = as;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-line)] px-5 py-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <Heading className="text-[1.0625rem] font-semibold tracking-tight text-[var(--color-ink)]">
          {title}
        </Heading>
        {description ? (
          <p className="mt-1 max-w-prose text-[0.8125rem] text-[var(--color-ink-muted)]">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
