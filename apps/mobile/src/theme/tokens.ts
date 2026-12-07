/**
 * HUSHH design tokens. The single source of truth for color, spacing, radius,
 * typography and motion. No screen or component may hardcode a color value.
 */

export const palette = {
  dark: {
    background: '#0E1015',
    surface: '#171A21',
    elevated: '#20242D',
    accent: '#C8F477',
    secondary: '#A99BFF',
    textPrimary: '#F5F5F0',
    textSecondary: '#9A9EAA',
    danger: '#FF6B78',
    success: '#72D9A3',
    border: '#262A33',
    overlay: 'rgba(14, 16, 21, 0.72)',
    waveformTrack: '#2A2F3A',
    waveformProgress: '#C8F477',
    recording: '#FF6B78',
  },
  light: {
    background: '#F5F4EF',
    surface: '#FFFFFF',
    elevated: '#ECECE5',
    accent: '#9BCB43',
    secondary: '#7769D8',
    textPrimary: '#17191E',
    textSecondary: '#727682',
    danger: '#FF6B78',
    success: '#72D9A3',
    border: '#E3E2DA',
    overlay: 'rgba(245, 244, 239, 0.82)',
    waveformTrack: '#DDDCD5',
    waveformProgress: '#9BCB43',
    recording: '#FF6B78',
  },
} as const;

export type ThemeName = 'dark' | 'light';
export type ThemePalette = (typeof palette)[ThemeName];

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 40, lineHeight: 46, fontWeight: '700' as const, letterSpacing: -0.6 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.3 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '500' as const },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const, letterSpacing: 0.2 },
  caption: { fontSize: 11, lineHeight: 15, fontWeight: '500' as const, letterSpacing: 0.3 },
} as const;

export const motion = {
  fast: 140,
  normal: 240,
  slow: 420,
  spring: { damping: 18, stiffness: 200, mass: 0.7 },
} as const;

export const touch = {
  minTarget: 44,
  buttonHeight: 52,
  voiceButton: 96,
} as const;

/** Every themeable value, resolved through this object. */
export interface Theme {
  name: ThemeName;
  colors: ThemePalette;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  motion: typeof motion;
  touch: typeof touch;
}

export const darkTheme: Theme = {
  name: 'dark',
  colors: palette.dark,
  spacing,
  radius,
  typography,
  motion,
  touch,
};

export const lightTheme: Theme = {
  name: 'light',
  colors: palette.light,
  spacing,
  radius,
  typography,
  motion,
  touch,
};