import { cx } from '@/lib/cx';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cx('animate-pulse rounded-[var(--radius-sm)] bg-[var(--color-paper-sunken)]', className)}
    />
  );
}
