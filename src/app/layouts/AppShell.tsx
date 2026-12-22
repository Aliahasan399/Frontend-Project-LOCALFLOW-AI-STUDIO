import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  Command,
  FileText,
  GitCompareArrows,
  LayoutDashboard,
  Layers,
  Library,
  ListChecks,
  PenLine,
  ScanText,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { cx } from '@/lib/cx';
import { useOnlineStatus } from '@/lib/pwa';
import { usePreferences } from '@/stores/preferences';
import { ThemeToggle } from '@/components/navigation/ThemeToggle';
import { CommandPalette } from '@/components/navigation/CommandPalette';

export interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

export const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Workspace',
    items: [
      { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/app/documents', label: 'Documents', icon: FileText },
      { to: '/app/chat', label: 'Document chat', icon: BookOpen },
      { to: '/app/writing', label: 'Writing studio', icon: PenLine },
    ],
  },
  {
    label: 'Tools',
    items: [
      { to: '/app/compare', label: 'Compare', icon: GitCompareArrows },
      { to: '/app/meetings', label: 'Meeting notes', icon: ListChecks },
      { to: '/app/redaction', label: 'Redaction', icon: ScanText },
      { to: '/app/templates', label: 'Templates', icon: Library },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/app/models', label: 'Models', icon: Layers },
      { to: '/app/jobs', label: 'Task queue', icon: Activity },
      { to: '/app/performance', label: 'Diagnostics', icon: Sparkles },
      { to: '/app/privacy', label: 'Privacy', icon: ShieldCheck },
      { to: '/app/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function AppShell() {
  const { sidebarCollapsed, toggleSidebar } = usePreferences();
  const online = useOnlineStatus();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  // Global shortcut for the command palette. Ignored while typing in a field.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable === true;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }

      if (event.key === 'Escape' && !typing) setMobileOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  return (
    <div className="flex h-full bg-[var(--color-paper)]">
      <a
        href="#app-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-[var(--color-paper-raised)] focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to main content
      </a>

      {/* Mobile scrim */}
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={closeMobile}
        />
      ) : null}

      <aside
        aria-label="Primary"
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-[var(--spacing-sidebar)] flex-col border-r border-[var(--color-line)] bg-[var(--color-paper)] transition-transform lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          sidebarCollapsed ? 'lg:w-[4.25rem]' : 'lg:w-[var(--spacing-sidebar)]',
        )}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-[var(--color-line)] px-4">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 overflow-hidden"
            // Only label the icon-only (collapsed) state; when expanded the
            // visible wordmark is the accessible name, which keeps the
            // visible-text and accessible-name in agreement.
            aria-label={sidebarCollapsed ? 'LocalFlow AI Studio' : undefined}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-ink)] text-[var(--color-paper)]">
              <Layers className="size-4" aria-hidden />
            </span>
            {!sidebarCollapsed ? (
              <span className="flex flex-col leading-none">
                <span className="text-[0.9375rem] font-semibold tracking-tight">LocalFlow</span>
                <span className="text-[0.625rem] uppercase tracking-[0.14em] text-[var(--color-ink-muted)]">
                  AI Studio
                </span>
              </span>
            ) : null}
          </NavLink>
          <button
            type="button"
            onClick={closeMobile}
            className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-paper-sunken)] lg:hidden"
            aria-label="Close navigation"
          >
            <ChevronsLeft className="size-4" aria-hidden />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className={cx(
              'mb-3 flex w-full items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] px-2.5 py-1.5 text-[0.8125rem] text-[var(--color-ink-muted)] hover:border-[var(--color-line-strong)] hover:text-[var(--color-ink)]',
              sidebarCollapsed && 'justify-center px-0',
            )}
          >
            <Command className="size-3.5 shrink-0" aria-hidden />
            {!sidebarCollapsed ? (
              <>
                <span className="flex-1 text-left">Search or jump to</span>
                <kbd className="rounded border border-[var(--color-line)] px-1 font-mono text-[0.625rem]">⌘K</kbd>
              </>
            ) : null}
          </button>

          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-4">
              {!sidebarCollapsed ? <p className="eyebrow px-2.5 pb-1.5">{group.label}</p> : null}
              <ul className="space-y-0.5">
                {group.items.map(({ to, label, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink
                      to={to}
                      end={end}
                      onClick={closeMobile}
                      title={sidebarCollapsed ? label : undefined}
                      className={({ isActive }) =>
                        cx(
                          'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[0.8125rem] transition-colors',
                          isActive
                            ? 'bg-[var(--color-paper-sunken)] font-medium text-[var(--color-ink)]'
                            : 'text-[var(--color-ink-soft)] hover:bg-[var(--color-paper-sunken)] hover:text-[var(--color-ink)]',
                          sidebarCollapsed && 'justify-center px-0',
                        )
                      }
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {!sidebarCollapsed ? <span className="truncate">{label}</span> : null}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-[var(--color-line)] p-2">
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[0.75rem] text-[var(--color-ink-muted)] hover:bg-[var(--color-paper-sunken)] hover:text-[var(--color-ink)] lg:flex"
            aria-pressed={sidebarCollapsed}
          >
            {sidebarCollapsed ? (
              <ChevronsRight className="size-4" aria-hidden />
            ) : (
              <ChevronsLeft className="size-4" aria-hidden />
            )}
            {!sidebarCollapsed ? <span>Collapse sidebar</span> : null}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-line)] bg-[var(--color-paper)]/95 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="inline-flex size-9 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-line)] text-[var(--color-ink-soft)] lg:hidden"
              aria-label="Open navigation"
            >
              <Layers className="size-4" aria-hidden />
            </button>
            <div className="hidden items-center gap-2 text-[0.75rem] text-[var(--color-ink-muted)] sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] px-2 py-0.5">
                <span className="size-1.5 rounded-full bg-[var(--color-pine)]" aria-hidden />
                Local inference only
              </span>
              {!online ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-amber)] bg-[var(--color-amber-soft)] px-2 py-0.5 text-[var(--color-amber)]"
                  role="status"
                >
                  <span className="size-1.5 rounded-full bg-[var(--color-amber)]" aria-hidden />
                  Offline · cached shell active
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] px-2.5 text-[0.75rem] text-[var(--color-ink-muted)] hover:border-[var(--color-line-strong)] hover:text-[var(--color-ink)] md:hidden"
              aria-label="Open command palette"
            >
              <Command className="size-3.5" aria-hidden />
            </button>
            <ThemeToggle variant="icon" />
          </div>
        </header>

        <main id="app-main" ref={mainRef} className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>

      {paletteOpen ? (
        <CommandPalette key="open" onClose={() => setPaletteOpen(false)} />
      ) : null}
    </div>
  );
}
