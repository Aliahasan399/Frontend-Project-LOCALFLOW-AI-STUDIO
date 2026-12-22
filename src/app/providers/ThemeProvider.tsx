import { createContext, useContext, type ReactNode } from 'react';
import type { ThemeController } from './theme-controller';

const ThemeContext = createContext<ThemeController | null>(null);

export function ThemeProvider({ value, children }: { value: ThemeController; children: ReactNode }) {
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeController {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
