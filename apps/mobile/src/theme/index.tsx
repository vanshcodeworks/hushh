import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import {
  Outfit_400Regular,
  Outfit_500Medium,
  Outfit_600SemiBold,
  Outfit_700Bold,
  useFonts,
} from '@expo-google-fonts/outfit';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  useFonts as useJakartaFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  useFonts as useMonoFonts,
} from '@expo-google-fonts/ibm-plex-mono';
import { darkTheme, lightTheme, type Theme, type ThemeName } from './tokens';

export type ThemePreference = ThemeName | 'system';

interface ThemeContextValue {
  theme: Theme;
  colorScheme: ThemeName;
  preference: ThemePreference;
  fontsLoaded: boolean;
  setPreference: (next: ThemePreference) => void;
  toggleScheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Loads the three families the design system specifies: Outfit (display),
 * Plus Jakarta Sans (body/UI) and IBM Plex Mono (durations, security codes).
 */
function useDesignFonts(): boolean {
  const [outfitLoaded] = useFonts({
    Outfit_400Regular,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
  });
  const [jakartaLoaded] = useJakartaFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
  });
  const [monoLoaded] = useMonoFonts({
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  });
  return outfitLoaded && jakartaLoaded && monoLoaded;
}

export function ThemeProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const system = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('system');
  const fontsLoaded = useDesignFonts();
  const resolved: ThemeName = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(() => {
    const theme = resolved === 'dark' ? darkTheme : lightTheme;
    return {
      theme,
      colorScheme: resolved,
      preference,
      fontsLoaded,
      setPreference,
      toggleScheme: () => setPreference(resolved === 'dark' ? 'light' : 'dark'),
    };
  }, [resolved, preference, fontsLoaded]);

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

/** True once the design-system fonts are ready, so screens can gate rendering. */
export function useFontsReady(): boolean {
  return useThemeControls().fontsLoaded;
}

export { darkTheme, lightTheme };
export type { Theme, ThemeName };