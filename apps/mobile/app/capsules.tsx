/**
 * Capsules: scheduled Drops. List, reschedule and cancel are real service
 * calls. Scheduling a new one needs an encrypted audio object; when the crypto
 * adapter is not exposed the screen says so instead of creating an empty capsule.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { EmptyState, ErrorState, formatDuration } from '~/components';
import { useTheme } from '~/theme';
import {
  LoadingBlock,
  NoticeBanner,
  isCryptoAvailable,
  unavailableMessage,
  useResource,
} from './_layout';
import { deleteCapsule, listCapsules, updateCapsule } from '~/services/capsules';
import { errorMessage } from '~/services/api-client';
import type { Capsule } from '@hushh/contracts';

function nextWeekIso(): string {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
}

export default function CapsulesRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const capsules = useResource(['capsules'], listCapsules);
  const cryptoReady = isCryptoAvailable();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const list = capsules.data ?? [];

  const reschedule = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await updateCapsule(capsule.id, { deliverAt: nextWeekIso() });
      capsules.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await deleteCapsule(capsule.id);
      capsules.reload();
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
        capsules
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        rollout state: {stateOf('FEATURE_CAPSULES')}
      </Text>

      <View style={[styles.panel, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          {cryptoReady ? 'scheduling is available' : 'scheduling is not available yet'}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
          {cryptoReady
            ? 'Existing capsules are listed below; reschedule moves delivery a week out and cancel removes it.'
            : 'A Capsule carries encrypted audio. The crypto adapter is not exposed by this build, so new capsules cannot be created here. Existing ones can still be rescheduled or cancelled.'}
        </Text>
        {!cryptoReady ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="why scheduling is unavailable"
            onPress={() => setNotice(unavailableMessage('FEATURE_CAPSULES', 'Scheduling a Capsule'))}
            style={styles.why}
          >
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
              why can't I schedule?
            </Text>
          </Pressable>
        ) : null}
      </View>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {capsules.loading ? <LoadingBlock rows={3} /> : null}
      {!capsules.loading && capsules.offline ? (
        <ErrorState offline message="You are offline. Capsules cannot be loaded right now." onRetry={capsules.reload} />
      ) : null}
      {!capsules.loading && !capsules.offline && capsules.error ? (
        <ErrorState message={capsules.error} onRetry={capsules.reload} />
      ) : null}
      {!capsules.loading && !capsules.offline && !capsules.error && list.length === 0 ? (
        <EmptyState
          title="no capsules"
          message="A Capsule is a Drop that arrives at an exact moment, in the recipient's timezone."
          actionLabel="open home"
          onAction={() => router.push('/(main)/home')}
        />
      ) : null}

      {list.map((capsule) => (
        <View
          key={capsule.id}
          style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {capsule.note ?? 'scheduled drop'} · {capsule.status}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            delivers {new Date(capsule.deliverAt).toLocaleString()} · {capsule.timezone} ·{' '}
            {formatDuration(capsule.durationMs)}
            {capsule.deliveredAt ? ` · delivered ${new Date(capsule.deliveredAt).toLocaleString()}` : ''}
          </Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="reschedule this capsule one week later"
              disabled={busyId === capsule.id || capsule.status !== 'scheduled'}
              onPress={() => void reschedule(capsule)}
              style={[styles.action, { borderColor: theme.colors.border }]}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                +1 week
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="cancel this capsule"
              disabled={busyId === capsule.id || capsule.status === 'cancelled'}
              onPress={() => void cancel(capsule)}
              style={[styles.action, { borderColor: theme.colors.danger }]}
            >
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
                cancel
              </Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 8 },
  why: { minHeight: 36, justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  action: { borderWidth: 1, borderRadius: 999, minHeight: 40, paddingHorizontal: 16, justifyContent: 'center' },
});