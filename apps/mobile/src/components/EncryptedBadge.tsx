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
  const color = verified ? theme.colors.success : theme.colors.textSecondary;
  const padding = size === 'sm' ? 4 : 6;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={verified ? 'encrypted and identity verified' : 'encrypted, identity not verified'}
      style={[
        styles.badge,
        {
          paddingVertical: padding,
          paddingHorizontal: padding + 2,
          borderRadius: theme.radius.sm,
          borderColor: color,
        },
      ]}
    >
      <Text
        allowFontScaling
        style={{
          ...theme.typography.caption,
          color,
          textTransform: 'uppercase',
          letterSpacing: 0.6,
        }}
      >
        {verified ? 'verified' : 'private'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
});