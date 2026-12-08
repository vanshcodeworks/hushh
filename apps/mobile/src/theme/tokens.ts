/**
 * HUSHH design tokens — "Tactile Bento".
 *
 * Source of truth: docs/design/stitch/hushh_design_system.md (the Stitch design
 * system). Light is the primary theme; dark is a full companion, not an inversion.
 *
 * Rule: no screen or component may hardcode a colour, size or duration.
 */

export const palette = {
  light: {
    background: '#F6F3EC',
    onBackground: '#16181D',
    surface: '#FFFFFF',
    onSurface: '#16181D',
    surfaceElevated: '#ECE7DC',
    onSurfaceElevated: '#16181D',
    onSurfaceVariant: '#555B66',
    outline: '#727682',
    outlineVariant: '#DDD7CA',
    primary: '#2845D6',
    onPrimary: '#FFFFFF',
    secondary: '#5B4AE0',
    onSecondary: '#FFFFFF',
    success: '#147247',
    onSuccess: '#FFFFFF',
    error: '#B82534',
    onError: '#FFFFFF',
    limePulse: '#C8F477',
    irisGlow: '#7769D8',
  },
  dark: {
    background: '#0E1015',
    onBackground: '#F5F5F0',
    surface: '#171A21',
    onSurface: '#F5F5F0',
    surfaceElevated: '#20242D',
    onSurfaceElevated: '#F5F5F0',
    onSurfaceVariant: '#9A9EAA',
    outline: '#696E7A',
    outlineVariant: '#2A2F3A',
    primary: '#C8F477',
    onPrimary: '#131F00',
    secondary: '#A99BFF',
    onSecondary: '#13102E',
    success: '#147247',
    onSuccess: '#FFFFFF',
    error: '#B82534',
    onError: '#FFFFFF',
    limePulse: '#C8F477',
    irisGlow: '#A99BFF',
  },
} as const;

export type ThemeName = 'light' | 'dark';
export type Tokens = (typeof palette)[ThemeName];

/** Font families. Loaded once in the root layout via useFonts. */
export const fontFamily = {
  display: 'Outfit',
  body: 'PlusJakartaSans',
  mono: 'IBMPlexMono',
} as const;

/** Named text styles from the design system. */
export const typography = {
  'display-lg': { fontFamily: fontFamily.display, fontSize: 40, lineHeight: 44, letterSpacing: -0.5, fontWeight: '700' },
  'display-lg-mobile': { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.5, fontWeight: '700' },
  'headline-lg': { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.3, fontWeight: '700' },
  'headline-md': { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 28, letterSpacing: -0.2, fontWeight: '600' },
  'title-lg': { fontFamily: fontFamily.body, fontSize: 18, lineHeight: 24, letterSpacing: 0, fontWeight: '600' },
  'title-md': { fontFamily: fontFamily.body, fontSize: 16, lineHeight: 22, letterSpacing: 0, fontWeight: '600' },
  'body-lg': { fontFamily: fontFamily.body, fontSize: 16, lineHeight: 24, letterSpacing: 0, fontWeight: '400' },
  'body-md': { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, letterSpacing: 0, fontWeight: '400' },
  'label-lg': { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, letterSpacing: 0.1, fontWeight: '600' },
  'label-sm': { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 16, letterSpacing: 0.2, fontWeight: '500' },
  'mono-md': { fontFamily: fontFamily.mono, fontSize: 13, lineHeight: 18, letterSpacing: 0.3, fontWeight: '500' },
  'mono-sm': { fontFamily: fontFamily.mono, fontSize: 12, lineHeight: 14, letterSpacing: 0.3, fontWeight: '500' },
} as const;

export type TypographyToken = keyof typeof typography;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  '3xl': 32,
  section: 28,
  pageMargin: 20,
} as const;

export const radius = {
  sm: 8,
  DEFAULT: 12,
  md: 16,
  lg: 20,
  xl: 24,
  '2xl': 28,
  full: 9999,
} as const;

/** Exact motion curves from the design system. */
export const motion = {
  tapFeedback: { duration: 100, easing: [0.2, 0, 0, 1] as const },
  stateTransition: { duration: 180, easing: [0.2, 0, 0, 1] as const },
  sheetEnter: { duration: 260, easing: [0.16, 1, 0.3, 1] as const },
  callPulse: { duration: 1400, easing: [0.42, 0, 0.58, 1] as const },
} as const;

/** Tactile press feedback used on every interactive surface. */
export const tapScale = 0.95;

export const touch = {
  minTarget: 44,
  referenceWidth: 390,
} as const;

export interface Theme {
  name: ThemeName;
  colors: Tokens;
  fontFamily: typeof fontFamily;
  typography: typeof typography;
  spacing: typeof spacing;
  radius: typeof radius;
  motion: typeof motion;
  tapScale: number;
  touch: typeof touch;
}

export function createTheme(name: ThemeName): Theme {
  return {
    name,
    colors: palette[name],
    fontFamily,
    typography,
    spacing,
    radius,
    motion,
    tapScale,
    touch,
  };
}

export const lightTheme = createTheme('light');
export const darkTheme = createTheme('dark');