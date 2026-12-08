/**
 * Privacy promise: what is stored, what is not, and what the server can see.
 * One action carries on into the voice handle, and nothing here is requested
 * silently.
 */
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '~/design';
import { EncryptedBadge } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { OnboardingHeader, PillButton } from './welcome';

const PROMISES: readonly string[] = [
  'Audio is encrypted on this device before it is uploaded. The server moves opaque bytes only.',
  'No address book, contact name, transcript or message content is ever sent in a push notification.',
  'Drops expire. Expired audio objects and their metadata are deleted.',
  'Your private keys stay in the platform keystore and never leave the device.',
];

export default function PrivacyRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  if (!fontsReady) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <WaveLoading />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.wrap, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={{
        paddingTop: insets.top + theme.spacing['3xl'],
        paddingBottom: insets.bottom + theme.spacing['3xl'],
        paddingHorizontal: theme.spacing.pageMargin,
        gap: theme.spacing.xl,
        flexGrow: 1,
      }}
    >
      <OnboardingHeader step="STEP 2 OF 5" onBack={() => router.back()} />

      <View style={[styles.body, { gap: theme.spacing.xl }]}>
        <View style={{ gap: theme.spacing.xs }}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
          >
            What HUSSH promises
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            Four promises. No fine print, and no phone number required.
          </Text>
        </View>

        <View style={{ gap: theme.spacing.md }}>
          {PROMISES.map((promise) => (
            <View
              key={promise}
              style={[
                styles.promise,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.outlineVariant,
                  borderRadius: theme.radius.xl,
                  padding: theme.spacing.lg,
                  gap: theme.spacing.md,
                },
              ]}
            >
              <Icon name="check" color={theme.colors.primary} size={16} />
              <Text
                allowFontScaling
                style={{ ...theme.typography['body-md'], color: theme.colors.onSurface, flex: 1 }}
              >
                {promise}
              </Text>
            </View>
          ))}
        </View>

        <View style={[styles.badgeRow, { gap: theme.spacing.md }]}>
          <EncryptedBadge verified={false} />
          <Text
            allowFontScaling
            style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, flex: 1 }}
          >
            identities are compared out-of-band in Trust Check
          </Text>
        </View>
      </View>

      <PillButton
        label="continue"
        accessibilityHint="moves on to your voice handle"
        onPress={() => router.push('/(onboarding)/create-account')}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  body: {
    justifyContent: 'center',
    flexGrow: 1,
  },
  promise: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
});