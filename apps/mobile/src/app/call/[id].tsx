import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useTheme } from '~/theme';
import { CallActionButton, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useCall } from '~/hooks/useCall';

/**
 * Call screen. Renders the real WebRTC session's state; every action is wired
 * to the audio engine, and a fingerprint mismatch ends the call.
 */
export default function CallScreen(): React.ReactElement {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const call = useCall(params.id ?? '');

  if (call.status === 'idle') {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="no active call"
          message="This call is not ringing any more. Start one from your circle."
          actionLabel="back to circle"
          onAction={() => call.reset()}
        />
      </View>
    );
  }

  if (call.status === 'failed') {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <ErrorState message={call.error ?? 'the call could not be connected'} onRetry={() => call.retry()} />
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
      <Text accessibilityRole="header" style={{ ...theme.typography.display, color: theme.colors.textPrimary }}>
        {call.peerName}
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        {call.statusLabel} · {call.timerLabel}
      </Text>

      <View style={[styles.badgeRow]}>
        <EncryptedBadge verified={call.identityVerified} />
        {call.identityChanged ? (
          <Text style={{ ...theme.typography.caption, color: theme.colors.danger }}>
            identity changed — call ended
          </Text>
        ) : null}
      </View>

      {call.speaking ? (
        <Text style={{ ...theme.typography.label, color: theme.colors.accent }}>speaking</Text>
      ) : null}

      <View style={styles.actions}>
        <CallActionButton
          kind="mute"
          active={call.muted}
          onPress={() => void call.toggleMute()}
          testID="call-mute"
        />
        <CallActionButton
          kind="speaker"
          active={call.speakerOn}
          onPress={() => void call.toggleSpeaker()}
        />
        <CallActionButton kind="bluetooth" active={call.bluetooth} onPress={() => void call.toggleBluetooth()} />
        <CallActionButton kind="end" onPress={() => void call.end()} testID="call-end" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', gap: 14, marginTop: 20 },
});