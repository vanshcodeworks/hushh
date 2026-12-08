import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '~/theme';

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export interface DurationLabelProps {
  durationMs: number;
  color?: string;
  /** mono-sm (compact) or mono-md (player-sized). */
  size?: 'sm' | 'md';
  style?: StyleProp<TextStyle>;
  /** Human wording for screen readers. */
  accessibilityLabel?: string;
}

export function DurationLabel({
  durationMs,
  color,
  size = 'sm',
  style,
  accessibilityLabel,
}: DurationLabelProps): React.ReactElement {
  const theme = useTheme();
  const label = formatDuration(durationMs);
  const mono = size === 'sm' ? theme.typography['mono-sm'] : theme.typography['mono-md'];
  return (
    <Text
      allowFontScaling
      accessibilityLabel={accessibilityLabel ?? `${label} duration`}
      style={[mono, { color: color ?? theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }, style]}
    >
      {label}
    </Text>
  );
}