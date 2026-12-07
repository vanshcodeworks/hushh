/**
 * Welcome: one action. Explains what HUSHH is and hands over to the privacy
 * promise. No account is created and no permission is requested here.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HushButton, PrivacyIndicator } from '~/components';
import { useTheme } from '~/theme';
import { stateOf } from '@hushh/config';
import { unavailableMessage } from '../_layout';

export default function WelcomeRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
      <View style={styles.mark}>
        <View style={[styles.markBar, { backgroundColor: theme.colors.accent }]} />
        <View style={[styles.markBarShort, { backgroundColor: theme.colors.secondary }]} />
      </View>

      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.display, color: theme.colors.textPrimary }}
      >
        voice, not noise.
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        HUSHH sends private voice Drops that disappear. Nothing is recorded in the background, and the
        server only ever moves encrypted bytes.
      </Text>

      <PrivacyIndicator visible label="end-to-end encrypted" variant="transmitting" />

      <View style={styles.actions}>
        <HushButton label="get started" onPress={() => router.push('/(onboarding)/privacy')} />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {unavailableMessage('FEATURE_TRANSCRIPTION', 'Transcript search')}
        </Text>
      </View>

      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        Widgets rollout: {stateOf('FEATURE_WIDGETS')} · Calls rollout: {stateOf('FEATURE_CALLS')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 28, gap: 16 },
  mark: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginBottom: 8 },
  markBar: { width: 10, height: 34, borderRadius: 5 },
  markBarShort: { width: 10, height: 18, borderRadius: 5 },
  actions: { gap: 12, marginTop: 8 },
});