import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { darkTheme, lightTheme, type Theme, type ThemeName } from './tokens.js';

export type ThemePreference = ThemeName | 'system';

interface ThemeContextValue {
  theme: Theme;
  colorScheme: ThemeName;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
  toggleScheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const system = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('dark');
  const resolved: ThemeName = preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;

  const value = useMemo<ThemeContextValue>(() => {
    const theme = resolved === 'light' ? lightTheme : darkTheme;
    return {
      theme,
      colorScheme: resolved,
      preference,
      setPreference,
      toggleScheme: () => setPreference(resolved === 'light' ? 'dark' : 'light'),
    };
  }, [resolved, preference]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context.theme;
}

export function useThemeControls(): Omit<ThemeContextValue, 'theme'> {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  const { theme: _theme, ...controls } = context;
  return controls;
}

export { darkTheme, lightTheme };
export * from './tokens.js';