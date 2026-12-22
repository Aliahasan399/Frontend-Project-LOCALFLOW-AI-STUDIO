import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cx } from '@/lib/cx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[var(--color-pine)] text-white hover:bg-[var(--color-pine-strong)] shadow-flat',
  secondary:
    'bg-[var(--color-paper-raised)] text-[var(--color-ink)] border border-[var(--color-line-strong)] hover:border-[var(--color-ink-muted)]',
  outline:
    'bg-transparent text-[var(--color-ink-soft)] border border-[var(--color-line)] hover:border-[var(--color-line-strong)] hover:text-[var(--color-ink)]',
  ghost: 'bg-transparent text-[var(--color-ink-soft)] hover:bg-[var(--color-paper-sunken)]',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[0.8125rem] gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

const BASE =
  'inline-flex select-none items-center justify-center rounded-[var(--radius-sm)] font-medium transition-colors';

export function LinkButton({
  to,
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}: LinkProps & { variant?: Variant; size?: Size; children: ReactNode }) {
  return (
    <Link to={to} className={cx(BASE, VARIANTS[variant], SIZES[size], className)} {...rest}>
      {children}
    </Link>
  );
}

export function ExternalLinkButton({
  href,
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant; size?: Size; children: ReactNode }) {
  return (
    <a
      href={href}
      className={cx(BASE, VARIANTS[variant], SIZES[size], className)}
      target="_blank"
      rel="noreferrer noopener"
      {...rest}
    >
      {children}
    </a>
  );
}
