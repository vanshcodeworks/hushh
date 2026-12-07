import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, ErrorState, LoadingSkeleton, DurationLabel } from '~/components';
import { useWave } from '~/hooks/useWave';
import { useMeId } from '~/hooks/useMeId';
import { stateOf } from '@hushh/config';

/** Wave: private voice statuses for chosen contacts only. Never a public feed. */
export default function WaveScreen(): React.ReactElement {
  const theme = useTheme();
  const { waves, status, error, react, remove } = useWave();
  const meId = useMeId();

  if (stateOf('FEATURE_WAVE') === 'disabled') {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <EmptyState title="wave is unavailable" message="This feature is disabled in the current build." />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        wave
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        A voice status for the people you choose. It disappears on its own.
      </Text>

      {status === 'pending' ? (
        <LoadingSkeleton width="100%" height={88} />
      ) : error ? (
        <ErrorState message="we could not load your wave." onRetry={() => undefined} />
      ) : waves.length === 0 ? (
        <EmptyState title="no wave yet" message="Record a short status for your circle." />
      ) : (
        waves.map((wave) => (
          <View key={wave.id} style={[styles.card, { borderColor: theme.colors.border }]}>
            <DurationLabel durationMs={wave.durationMs} />
            <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              {wave.status} · expires {new Date(wave.expiresAt ?? '').toLocaleString()}
            </Text>
            {wave.caption ? (
              <Text style={{ ...theme.typography.body, color: theme.colors.textPrimary }}>{wave.caption}</Text>
            ) : null}
            <View style={styles.actions}>
              {['❤️', '🔥', '😂'].map((emoji) => (
                <HushButton
                  key={emoji}
                  label={emoji}
                  size="sm"
                  variant="ghost"
                  haptic={false}
                  onPress={() => void react(wave.id, emoji)}
                />
              ))}
              {wave.authorId === meId ? (
                <HushButton label="delete" size="sm" variant="ghost" onPress={() => void remove(wave.id)} />
              ) : null}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { gap: 6, borderWidth: 1, borderRadius: 16, padding: 12 },
  actions: { flexDirection: 'row', gap: 6 },
});