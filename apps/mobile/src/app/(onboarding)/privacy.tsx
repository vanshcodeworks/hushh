import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState } from '~/components';
import { PrivacyIndicator } from '~/components';

const PROMISES = [
  'Your voice is encrypted on this device before it is uploaded.',
  'The server stores ciphertext. It cannot hear your Drops.',
  'Calls are protected by DTLS-SRTP and bound to a verified identity.',
  'Notifications never contain your message.',
  'The microphone is only live while you record.',
] as const;

export default function PrivacyScreen(): React.ReactElement {
  const theme = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text
        accessibilityRole="header"
        allowFontScaling
        style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
      >
        what stays private
      </Text>
      <Text
        allowFontScaling
        style={{ ...theme.typography.body, color: theme.colors.textSecondary }}
      >
        HUSHH is built so that the people carrying the data cannot hear it.
      </Text>
      <View style={styles.list}>
        {PROMISES.map((promise) => (
          <Text
            key={promise}
            allowFontScaling
            style={{ ...theme.typography.body, color: theme.colors.textPrimary }}
          >
            {promise}
          </Text>
        ))}
      </View>
      <PrivacyIndicator visible label="this screen is local only" />
      <View style={styles.actions}>
        <HushButton label="continue" onPress={() => router.push('/(onboarding)/identity')} testID="privacy-continue" />
        <HushButton
          label="what the server still sees"
          onPress={() => router.push('/security/privacy-model')}
          variant="ghost"
          size="sm"
          haptic={false}
        />
        <EmptyState
          title="read the limits"
          message="No app can stop a recipient from recording audio with another device."
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 12, paddingBottom: 40 },
  list: { gap: 10, marginTop: 6 },
  actions: { gap: 10, marginTop: 10 },
});