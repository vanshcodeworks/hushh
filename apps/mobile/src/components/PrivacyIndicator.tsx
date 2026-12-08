import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';

/**
 * Recording indicator. Android requires a visible notice while the microphone is
 * live; this is the in-app counterpart of the foreground-service notification.
 */
export interface PrivacyIndicatorProps {
  visible: boolean;
  label?: string;
  variant?: 'recording' | 'transmitting';
}

export function PrivacyIndicator({
  visible,
  label = 'recording',
  variant = 'recording',
}: PrivacyIndicatorProps): React.ReactElement | null {
  const theme = useTheme();
  if (!visible) return null;
  const color = variant === 'recording' ? theme.colors.error : theme.colors.primary;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.wrap,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.radius.full,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.xs,
        },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.onSurface }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
});