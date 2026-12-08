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
  /** Optional accent ring, matching Circle labels (primary/secondary/success). */
  ring?: 'primary' | 'secondary' | 'success' | 'none';
}

/** Deterministic initial-based avatar with an availability dot and optional ring. */
export function ContactAvatar({
  displayName,
  avatarUrl,
  size = 48,
  availability = 'hidden',
  verified = false,
  ring = 'none',
}: ContactAvatarProps): React.ReactElement {
  const theme = useTheme();
  const initial = useMemo(() => (displayName.trim()[0] ?? '?').toUpperCase(), [displayName]);
  const dot =
    availability === 'available'
      ? theme.colors.success
      : availability === 'busy'
        ? theme.colors.error
        : theme.colors.onSurfaceVariant;
  const ringColor =
    ring === 'primary'
      ? theme.colors.primary
      : ring === 'secondary'
        ? theme.colors.secondary
        : ring === 'success'
          ? theme.colors.success
          : undefined;

  const baseSize = size / 2;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={[styles.wrap, { width: size, height: size }]}
    >
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={[
            styles.image,
            { width: size, height: size, borderRadius: baseSize, borderWidth: ring ? 2 : 0, borderColor: ringColor },
          ]}
        />
      ) : (
        <View
          style={[
            styles.fallback,
            {
              width: size,
              height: size,
              borderRadius: baseSize,
              backgroundColor: theme.colors.surfaceElevated,
              borderWidth: ring ? 2 : 0,
              borderColor: ringColor,
            },
          ]}
        >
          <Text allowFontScaling style={[theme.typography['title-md'], { color: theme.colors.onSurfaceElevated }]}>
            {initial}
          </Text>
        </View>
      )}
      {availability !== 'hidden' ? (
        <View
          style={[
            styles.dot,
            {
              width: Math.max(10, size / 4),
              height: Math.max(10, size / 4),
              backgroundColor: dot,
              borderColor: theme.colors.surface,
              borderRadius: Math.max(10, size / 4) / 2,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  image: { resizeMode: 'cover' },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', bottom: 0, right: 0, borderWidth: 2 },
});