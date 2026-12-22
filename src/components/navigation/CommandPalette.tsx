import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { NAV_GROUPS } from '@/app/layouts/AppShell';
import { cx } from '@/lib/cx';

/**
 * A focused command palette: routes only, no fake actions.
 *
 * The component is mounted only while open, so query and selection state reset
 * naturally on close instead of needing an effect to clear them.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(
    () => NAV_GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label }))),
    [],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (item) => item.label.toLowerCase().includes(needle) || item.group.toLowerCase().includes(needle),
    );
  }, [items, query]);

  // Clamp during render instead of writing state from an effect.
  const selection = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  const go = (to: string) => {
    navigate(to);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 p-4 pt-[12vh] backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] shadow-lift">
        <div className="flex items-center gap-2 border-b border-[var(--color-line)] px-3.5">
          <Search className="size-4 text-[var(--color-ink-muted)]" aria-hidden />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex(Math.min(selection + 1, filtered.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex(Math.max(selection - 1, 0));
              } else if (event.key === 'Enter') {
                const item = filtered[selection];
                if (item) go(item.to);
              } else if (event.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Jump to a screen…"
            aria-label="Search screens"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--color-ink-muted)]"
          />
          <kbd className="rounded border border-[var(--color-line)] px-1 font-mono text-[0.625rem] text-[var(--color-ink-muted)]">
            Esc
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-1.5" role="listbox" aria-label="Screens">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-[0.8125rem] text-[var(--color-ink-muted)]">
              No screen matches “{query}”.
            </li>
          ) : (
            filtered.map((item, index) => (
              <li key={item.to}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === selection}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => go(item.to)}
                  className={cx(
                    'flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[0.8125rem]',
                    index === selection
                      ? 'bg-[var(--color-paper-sunken)] text-[var(--color-ink)]'
                      : 'text-[var(--color-ink-soft)]',
                  )}
                >
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  <span className="text-[0.6875rem] text-[var(--color-ink-muted)]">{item.group}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
