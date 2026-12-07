import React, { useMemo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';

export interface ContactAvatarProps {
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
  /** Show a small dot when the user is available. */
  availability?: 'available' | 'busy' | 'offline' | 'hidden';
  verified?: boolean;
}

/** Deterministic initial-based avatar with an availability dot. */
export function ContactAvatar({
  displayName,
  avatarUrl,
  size = 48,
  availability = 'hidden',
  verified = false,
}: ContactAvatarProps): React.ReactElement {
  const theme = useTheme();
  const initial = useMemo(() => (displayName.trim()[0] ?? '?').toUpperCase(), [displayName]);
  const dot =
    availability === 'available'
      ? theme.colors.success
      : availability === 'busy'
        ? theme.colors.recording
        : theme.colors.textSecondary;

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={[styles.wrap, { width: size, height: size }]}
    >
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={[styles.image, { width: size, height: size, borderRadius: size / 2 }]} />
      ) : (
        <View
          style={[
            styles.fallback,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: theme.colors.elevated,
            },
          ]}
        >
          <Text allowFontScaling style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
            {initial}
          </Text>
        </View>
      )}
      {availability !== 'hidden' ? (
        <View
          style={[styles.dot, { width: size / 3, height: size / 3, backgroundColor: dot, borderColor: theme.colors.background }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  image: { resizeMode: 'cover' },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', bottom: 0, right: 0, borderRadius: 999, borderWidth: 2 },
});