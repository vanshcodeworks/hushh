import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';

/**
 * Status pill — the "Listening" / "Encrypted · Trust Checked" affordance. A
 * rounded-full capsule with an optional leading dot or icon and a status tint.
 * The default reads the Home/Live pill (`surface` chip + `outlineVariant`
 * hairline + a `success` dot, `label-sm`); `filled` renders the solid variant
 * ("Protected" on `success`). No icon font — pair with an <IconGlyph>.
 */
export type StatusTone = 'success' | 'error' | 'primary' | 'neutral' | 'secondary';

export interface StatusPillProps {
  label: string;
  tone?: StatusTone;
  /** Show a colored status dot before the label. Default true. */
  dot?: boolean;
  /** Solid chip (success/primary/error background) instead of hairline. Default false. */
  filled?: boolean;
  /** Optional leading element, e.g. an IconGlyph. */
  icon?: React.ReactNode;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const DOT_COLOR: Record<StatusTone, (t: ReturnType<typeof useTheme>) => string> = {
  success: (t) => t.colors.success,
  error: (t) => t.colors.error,
  primary: (t) => t.colors.primary,
  secondary: (t) => t.colors.secondary,
  neutral: (t) => t.colors.outline,
};

export function StatusPill({
  label,
  tone = 'success',
  dot = true,
  filled = false,
  icon,
  size = 'sm',
  style,
  testID,
}: StatusPillProps): React.ReactElement {
  const theme = useTheme();
  const accent = DOT_COLOR[tone](theme);
  const solidBg = tone === 'neutral' ? theme.colors.surface : accent;
  const solidFg = filled ? onColorFor(tone, theme) : theme.colors.onSurface;

  const pad = size === 'sm' ? theme.spacing.xs : theme.spacing.sm;
  const hPad = size === 'sm' ? theme.spacing.sm : theme.spacing.md;

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={label}
      testID={testID}
      style={[
        styles.pill,
        {
          borderRadius: theme.radius.full,
          paddingHorizontal: hPad,
          paddingVertical: pad,
          backgroundColor: filled ? solidBg : theme.colors.surface,
          borderWidth: filled ? 0 : 1,
          borderColor: theme.colors.outlineVariant,
        },
        style,
      ]}
    >
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      {dot ? <View style={[styles.dot, { backgroundColor: accent }]} /> : null}
      <Text
        allowFontScaling
        numberOfLines={1}
        style={[
          theme.typography['label-sm'],
          { color: filled ? solidFg : theme.colors.onSurfaceVariant },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function onColorFor(tone: StatusTone, theme: ReturnType<typeof useTheme>): string {
  if (tone === 'success') return theme.colors.onSuccess;
  if (tone === 'error') return theme.colors.onError;
  if (tone === 'primary') return theme.colors.onPrimary;
  if (tone === 'secondary') return theme.colors.onSecondary;
  return theme.colors.onSurface;
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
  },
  icon: { alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});