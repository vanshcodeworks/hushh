import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '~/theme';
import { formatDuration } from './DurationLabel';
import { IconGlyph } from './IconGlyph';

/**
 * Duration chip — the mono duration pill ("0:18", "2–10s"). Tabular `mono`
 * figures so the width never jitters; a hairline `surface` chipt by default,
 * or a tonal variant for accent values (Ping length, capsule countdown).
 */
export interface DurationChipProps {
  durationMs?: number;
  /** Overrides the formatted figure, e.g. "2–10s" or "6d 11h". */
  label?: string;
  tone?: 'neutral' | 'primary' | 'secondary';
  size?: 'sm' | 'md';
  icon?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const TONE: Record<'neutral' | 'primary' | 'secondary', (t: ReturnType<typeof useTheme>) => string> = {
  neutral: (t) => t.colors.onSurfaceVariant,
  primary: (t) => t.colors.primary,
  secondary: (t) => t.colors.secondary,
};

export function DurationChip({
  durationMs,
  label,
  tone = 'neutral',
  size = 'sm',
  icon = false,
  style,
  testID,
}: DurationChipProps): React.ReactElement {
  const theme = useTheme();
  const text = label ?? (typeof durationMs === 'number' ? formatDuration(durationMs) : '0:00');
  const color = TONE[tone](theme);
  const mono = size === 'sm' ? theme.typography['mono-sm'] : theme.typography['mono-md'];

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={text}
      testID={testID}
      style={[
        styles.chip,
        {
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          paddingHorizontal: size === 'sm' ? theme.spacing.sm : theme.spacing.md,
          paddingVertical: theme.spacing.xs,
        },
        style,
      ]}
    >
      {icon ? <IconGlyph name="clock" size={size === 'sm' ? 12 : 14} color={color} /> : null}
      <Text allowFontScaling numberOfLines={1} style={[mono, { color }]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderWidth: 1,
  },
});