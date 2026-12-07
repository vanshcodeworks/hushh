/**
 * Wave: short broadcast voice notes. The list, reactions and deletion are real
 * service calls. Posting needs an encrypted audio object; when the crypto
 * adapter is not exposed by this build the screen says so instead of faking one.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { EmptyState, ErrorState, Waveform, formatDuration } from '~/components';
import { useTheme } from '~/theme';
import {
  LoadingBlock,
  NoticeBanner,
  isCryptoAvailable,
  unavailableMessage,
  useResource,
} from './_layout';
import { deleteWave, listWaves, reactToWave } from '~/services/wave';
import { getMe } from '~/services/auth';
import { errorMessage } from '~/services/api-client';
import type { Wave } from '@hushh/contracts';

const REACTIONS = ['❤️', '🔥', '😂'] as const;

export default function WaveRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const waves = useResource(['waves'], listWaves);
  const me = useResource(['me'], getMe);
  const cryptoReady = isCryptoAvailable();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const list = useMemo(() => waves.data ?? [], [waves.data]);

  const react = async (wave: Wave, emoji: string): Promise<void> => {
    setBusyId(wave.id);
    setNotice(null);
    try {
      await reactToWave(wave.id, { emoji });
      waves.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (wave: Wave): Promise<void> => {
    setBusyId(wave.id);
    setNotice(null);
    try {
      await deleteWave(wave.id);
      waves.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        wave
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        rollout state: {stateOf('FEATURE_WAVE')}
      </Text>

      <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          {cryptoReady ? 'posting is available' : 'posting is not available yet'}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
          {cryptoReady
            ? 'Waves you have already received are listed below with real view and reaction counts.'
            : 'Recording and encrypting a Wave needs the crypto adapter, which @hushh/crypto does not expose in this build. Existing Waves are still listed and can be reacted to.'}
        </Text>
        {!cryptoReady ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="why posting is unavailable"
            onPress={() => setNotice(unavailableMessage('FEATURE_WAVE', 'Posting a Wave'))}
            style={styles.why}
          >
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
              why can't I post?
            </Text>
          </Pressable>
        ) : null}
      </View>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {waves.loading ? <LoadingBlock rows={3} /> : null}
      {!waves.loading && waves.offline ? (
        <ErrorState offline message="You are offline. Waves cannot be loaded right now." onRetry={waves.reload} />
      ) : null}
      {!waves.loading && !waves.offline && waves.error ? (
        <ErrorState message={waves.error} onRetry={waves.reload} />
      ) : null}
      {!waves.loading && !waves.offline && !waves.error && list.length === 0 ? (
        <EmptyState
          title="no waves"
          message="Waves are short broadcast notes that disappear. Nothing has been posted to you yet."
          actionLabel="open home"
          onAction={() => router.push('/(main)/home')}
        />
      ) : null}

      {list.map((wave) => {
        const mine = wave.authorId === me.data?.id;
        const counts = Object.entries(wave.reactionCounts)
          .map(([emoji, count]) => `${emoji} ${count}`)
          .join('  ');
        return (
          <View
            key={wave.id}
            style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <View style={styles.cardHeader}>
              <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {mine ? 'your wave' : 'a wave for you'}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {formatDuration(wave.durationMs)} · {wave.viewCount} view{wave.viewCount === 1 ? '' : 's'} ·{' '}
                {new Date(wave.createdAt).toLocaleString()}
              </Text>
            </View>
            {wave.caption ? (
              <Text allowFontScaling numberOfLines={2} style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
                {wave.caption}
              </Text>
            ) : null}
            <Waveform values={wave.waveform} height={30} accessibilityLabel={`wave waveform, ${formatDuration(wave.durationMs)}`} />
            {counts ? (
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {counts}
              </Text>
            ) : null}
            <View style={styles.actions}>
              {REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`react with ${emoji}`}
                  disabled={busyId === wave.id}
                  onPress={() => void react(wave, emoji)}
                  style={styles.reaction}
                >
                  <Text style={{ fontSize: 18 }}>{emoji}</Text>
                </Pressable>
              ))}
              {mine ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="delete this wave"
                  disabled={busyId === wave.id}
                  onPress={() => void remove(wave)}
                  style={styles.delete}
                >
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                    delete
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  why: { minHeight: 36, justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  cardHeader: { gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reaction: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  delete: { marginLeft: 'auto', minHeight: 40, justifyContent: 'center', paddingHorizontal: 8 },
});