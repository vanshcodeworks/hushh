import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';

export interface EncryptedBadgeProps {
  /** True only when the contact fingerprint has been compared. */
  verified?: boolean;
  size?: 'sm' | 'md';
}

/** Honest security indicator: connected is not the same as verified. */
export function EncryptedBadge({ verified = false, size = 'sm' }: EncryptedBadgeProps): React.ReactElement {
  const theme = useTheme();
  const color = verified ? theme.colors.success : theme.colors.onSurfaceVariant;
  const mono = size === 'sm' ? theme.typography['mono-sm'] : theme.typography['mono-md'];
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={verified ? 'encrypted and identity verified' : 'encrypted, identity not verified'}
      style={[
        styles.badge,
        {
          borderRadius: theme.radius.full,
          borderColor: color,
          backgroundColor: theme.colors.surface,
          paddingHorizontal: size === 'sm' ? theme.spacing.sm : theme.spacing.md,
          paddingVertical: theme.spacing.xs,
        },
      ]}
    >
      <Text allowFontScaling style={[mono, { color }]}>{verified ? 'verified' : 'encrypted'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
});