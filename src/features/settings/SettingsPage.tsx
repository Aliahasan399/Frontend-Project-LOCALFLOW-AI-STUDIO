import { useState } from 'react';
import { Check, RotateCcw, Settings as SettingsIcon } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/feedback/ToastProvider';
import { usePreferences } from '@/stores/preferences';
import { useTheme } from '@/app/providers/ThemeProvider';
import { SUMMARY_STYLES } from '@/core/ai/summarization/prompts';
import { cx } from '@/lib/cx';
import type { ThemePreference } from '@/lib/theme';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; description: string }> = [
  { value: 'system', label: 'System', description: 'Follow the operating system setting.' },
  { value: 'light', label: 'Light', description: 'Paper workspace with dark ink.' },
  { value: 'dark', label: 'Dark', description: 'Low-light workspace with muted surfaces.' },
];

export default function SettingsPage() {
  const toast = useToast();
  const theme = useTheme();
  const preferences = usePreferences();
  const [confirmReset, setConfirmReset] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const flashSaved = () => {
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1800);
  };

  const onChangeTheme = (value: ThemePreference) => {
    theme.setPreference(value);
    flashSaved();
    toast.success('Theme updated');
  };

  const reset = () => {
    preferences.setSidebarCollapsed(false);
    preferences.setDefaultSummaryStyle('executive');
    preferences.setShowDetailPanels(true);
    theme.setPreference('system');
    setConfirmReset(false);
    flashSaved();
    toast.success('Preferences reset', 'Theme, default summary style and layout are back to defaults.');
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Settings</p>
          <h1 className="mt-1.5 text-[1.9rem]">Preferences</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            Stored in this browser only. No account, no sync.
          </p>
        </div>
        <span
          aria-live="polite"
          className={cx(
            'inline-flex items-center gap-1.5 rounded-full border border-[var(--color-pine)] bg-[var(--color-pine-soft)] px-2.5 py-1 text-[0.6875rem] text-[var(--color-pine-strong)] transition-opacity',
            savedFlash ? 'opacity-100' : 'opacity-0',
          )}
        >
          <Check className="size-3" aria-hidden />
          Saved
        </span>
      </header>

      <Card>
        <CardHeader title="Appearance" description="Applies immediately to every screen." />
        <fieldset className="p-4">
          <legend className="sr-only">Theme</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {THEME_OPTIONS.map((option) => {
              const active = theme.preference === option.value;
              return (
                <label
                  key={option.value}
                  className={cx(
                    'flex cursor-pointer flex-col gap-1 rounded-[var(--radius-md)] border p-3 transition-colors',
                    active
                      ? 'border-[var(--color-pine)] bg-[var(--color-pine-soft)]'
                      : 'border-[var(--color-line)] hover:border-[var(--color-line-strong)]',
                  )}
                >
                  <span className="flex items-center gap-2 text-[0.8125rem] font-medium">
                    <input
                      type="radio"
                      name="theme"
                      value={option.value}
                      checked={active}
                      onChange={() => onChangeTheme(option.value)}
                      className="size-3.5 accent-[var(--color-pine)]"
                    />
                    {option.label}
                  </span>
                  <span className="text-[0.6875rem] text-[var(--color-ink-muted)]">{option.description}</span>
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
            Resolved theme: {theme.resolved}. System preference changes are followed until you pick Light or Dark.
          </p>
        </fieldset>
      </Card>

      <Card>
        <CardHeader title="Default summary style" description="Pre-selected when you open a document." />
        <div className="p-4">
          <label htmlFor="default-style" className="text-[0.8125rem] font-medium">
            Style
          </label>
          <select
            id="default-style"
            value={preferences.defaultSummaryStyle}
            onChange={(event) => {
              preferences.setDefaultSummaryStyle(event.target.value);
              flashSaved();
            }}
            className="mt-1.5 h-9 w-full max-w-sm rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
          >
            {SUMMARY_STYLES.map((style) => (
              <option key={style.id} value={style.id}>
                {style.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[0.6875rem] text-[var(--color-ink-muted)]">
            {SUMMARY_STYLES.find((style) => style.id === preferences.defaultSummaryStyle)?.description}
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Layout" />
        <div className="divide-y divide-[var(--color-line)]">
          <label className="flex cursor-pointer items-start justify-between gap-4 p-4">
            <span>
              <span className="block text-[0.8125rem] font-medium">Show detail panels</span>
              <span className="mt-0.5 block text-[0.75rem] text-[var(--color-ink-muted)]">
                Keeps metadata sidebars visible on document screens.
              </span>
            </span>
            <input
              type="checkbox"
              checked={preferences.showDetailPanels}
              onChange={(event) => {
                preferences.setShowDetailPanels(event.target.checked);
                flashSaved();
              }}
              className="mt-1 size-4 accent-[var(--color-pine)]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-4 p-4">
            <span>
              <span className="block text-[0.8125rem] font-medium">Collapse sidebar</span>
              <span className="mt-0.5 block text-[0.75rem] text-[var(--color-ink-muted)]">
                Gives documents more horizontal room on desktop.
              </span>
            </span>
            <input
              type="checkbox"
              checked={preferences.sidebarCollapsed}
              onChange={(event) => {
                preferences.setSidebarCollapsed(event.target.checked);
                flashSaved();
              }}
              className="mt-1 size-4 accent-[var(--color-pine)]"
            />
          </label>
        </div>
      </Card>

      <Card>
        <CardHeader title="Reset" description="Restores defaults without touching documents or summaries." />
        <div className="flex items-center justify-between gap-3 p-4">
          <p className="text-[0.8125rem] text-[var(--color-ink-soft)]">
            Theme, default summary style and layout only.
          </p>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RotateCcw className="size-3.5" aria-hidden />}
            onClick={() => setConfirmReset(true)}
          >
            Reset preferences
          </Button>
        </div>
      </Card>

      <p className="flex items-center gap-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
        <SettingsIcon className="size-3.5" aria-hidden />
        Preferences are stored in localStorage; documents and results are stored in IndexedDB.
      </p>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset preferences?"
        description="Your documents, summaries and downloaded models are not affected."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={reset}>
              Reset
            </Button>
          </>
        }
      />
    </div>
  );
}
