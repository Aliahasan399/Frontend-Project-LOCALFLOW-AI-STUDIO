import { useCallback, useEffect, useMemo, useState } from 'react';
import { applyTheme, readThemePreference, watchSystemTheme, type ThemePreference } from '@/lib/theme';

export interface ThemeContextValue {
  preference: ThemePreference;
  resolved: 'light' | 'dark';
  setPreference: (value: ThemePreference) => void;
  toggle: () => void;
}

/**
 * Owns the resolved theme. `resolved` is read from the DOM after applying so
 * the value can never disagree with what is painted.
 */
export function useThemeController(): ThemeContextValue {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readThemePreference());
  const [resolved, setResolved] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );

  const setPreference = useCallback((value: ThemePreference) => {
    setPreferenceState(value);
    applyTheme(value);
    setResolved(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  }, []);

  const toggle = useCallback(() => {
    setPreference(resolved === 'dark' ? 'light' : 'dark');
  }, [resolved, setPreference]);

  useEffect(() => {
    return watchSystemTheme(() => {
      applyTheme(readThemePreference());
      setResolved(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    });
  }, []);

  return useMemo(
    () => ({ preference, resolved, setPreference, toggle }),
    [preference, resolved, setPreference, toggle],
  );
}

export type ThemeController = ReturnType<typeof useThemeController>;
