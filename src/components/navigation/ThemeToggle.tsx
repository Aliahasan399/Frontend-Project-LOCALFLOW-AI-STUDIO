import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/app/providers/ThemeProvider';
import type { ThemePreference } from '@/lib/theme';
import { cx } from '@/lib/cx';

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

/** Compact segmented control used on the landing page and in settings. */
export function ThemeToggle({ variant = 'segmented' }: { variant?: 'segmented' | 'icon' }) {
  const { preference, resolved, setPreference, toggle } = useTheme();

  if (variant === 'icon') {
    const Icon = resolved === 'dark' ? Moon : Sun;
    return (
      <button
        type="button"
        onClick={toggle}
        aria-label={`Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`}
        className="inline-flex size-9 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-line)] text-[var(--color-ink-soft)] hover:border-[var(--color-line-strong)] hover:text-[var(--color-ink)]"
      >
        <Icon className="size-4" aria-hidden />
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="inline-flex rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-0.5"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setPreference(value)}
            title={`${label} theme`}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] px-2 py-1 text-[0.6875rem] transition-colors',
              active
                ? 'bg-[var(--color-paper-sunken)] font-medium text-[var(--color-ink)]'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
