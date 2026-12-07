/**
 * Privacy promise: what is stored, what is not, and what the server can see.
 * One action to continue into device identity.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HushButton, EncryptedBadge } from '~/components';
import { useTheme } from '~/theme';
import { OnboardingBack } from './_layout';

const PROMISES: readonly string[] = [
  'Audio is encrypted on this device before it is uploaded. The server moves opaque bytes only.',
  'No address book, contact name, transcript or message content is ever sent in a push notification.',
  'Drops expire. Expired audio objects and their metadata are deleted.',
  'Your private keys stay in the platform keystore and never leave the device.',
];

export default function PrivacyRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
      <OnboardingBack onPress={() => router.back()} />

      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
      >
        what HUSHH promises
      </Text>

      <View style={styles.list}>
        {PROMISES.map((promise) => (
          <View key={promise} style={styles.row}>
            <View style={[styles.dot, { backgroundColor: theme.colors.accent }]} />
            <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary, flex: 1 }}>
              {promise}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.badgeRow}>
        <EncryptedBadge verified={false} />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          identities are compared out-of-band in Trust Check
        </Text>
      </View>

      <HushButton
        label="continue"
        onPress={() => router.push('/(onboarding)/identity')}
        accessibilityHint="moves on to device identity"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 28, gap: 16 },
  list: { gap: 14 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
});