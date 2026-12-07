import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '~/theme';
import { HushButton, VoiceButton, EmptyState, ErrorState, EncryptedBadge } from '~/components';
import { useWalkie } from '~/hooks/useWalkie';
import { stateOf } from '@hushh/config';

/**
 * Walkie: hold to talk, release to send. The microphone is only live while the
 * user holds the button, and the state is always visible.
 */
export default function WalkieScreen(): React.ReactElement {
  const theme = useTheme();
  const walkie = useWalkie();
  const [peer, setPeer] = useState<string | null>(null);

  if (stateOf('FEATURE_WALKIE') === 'disabled') {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="walkie is unavailable"
          message="This feature is disabled in the current build."
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        walkie
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        Hold to talk, release to send. Short, fast, and encrypted like everything else.
      </Text>

      {walkie.error ? <ErrorState message={walkie.error} onRetry={() => walkie.reset()} /> : null}

      {peer === null ? (
        <>
          <Text style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>talk to</Text>
          {walkie.contacts.length === 0 ? (
            <EmptyState
              title="no contacts"
              message="Add a contact so you have someone to talk to."
              actionLabel="add contact"
              onAction={() => setPeer('open-qr')}
            />
          ) : (
            walkie.contacts.map((contact) => (
              <HushButton
                key={contact.id}
                label={contact.displayName}
                onPress={() => setPeer(contact.id)}
                variant="ghost"
              />
            ))
          )}
        </>
      ) : (
        <>
          <EncryptedBadge verified={walkie.identityVerified} />
          <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {walkie.statusLabel}
          </Text>
          {walkie.speaking ? (
            <Text style={{ ...theme.typography.label, color: theme.colors.accent }}>
              {walkie.peerName} is speaking
            </Text>
          ) : null}
          <VoiceButton
            state={walkie.state === 'speaking' ? 'recording' : 'idle'}
            durationMs={walkie.durationMs}
            onPressIn={() => void walkie.startTalking()}
            onPressOut={() => void walkie.stopTalking()}
            onLongPress={() => walkie.lock()}
            onCancel={() => walkie.reset()}
            testID="walkie-ptt"
          />
          <HushButton label="change contact" onPress={() => setPeer(null)} variant="ghost" size="sm" />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 10, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});