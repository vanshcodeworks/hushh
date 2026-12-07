import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, ErrorState, LoadingSkeleton, EmptyState, EncryptedBadge } from '~/components';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { getDeviceId } from '~/services/token-store';

/**
 * Device identity step. Generates a real device key pair through the crypto
 * adapter: private seeds are wrapped by an Android Keystore AES-GCM key and
 * never leave the keystore as unwrapped bytes (see apps/mobile/modules/hushh-native).
 */
export default function IdentityScreen(): React.ReactElement {
  const theme = useTheme();
  const [status, setStatus] = useState<'pending' | 'generating' | 'ready' | 'error'>('pending');
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = useCallback(async () => {
    setStatus('generating');
    setError(null);
    try {
      const adapter = getCryptoAdapter();
      const deviceId = (await getDeviceId()) ?? `hushh-${Math.floor(Math.random() * 1e9)}`;
      const bundle = await adapter.createDeviceIdentity(deviceId, 'this device');
      setFingerprint(bundle.fingerprint);
      setStatus('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'could not create the device identity');
      setStatus('error');
    }
  }, []);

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
        create your device identity
      </Text>
      <Text
        allowFontScaling
        style={{ ...theme.typography.body, color: theme.colors.textSecondary }}
      >
        HUSHH gives this phone its own cryptographic identity. Your contacts verify it once, and then
        know they are really talking to you.
      </Text>

      {status === 'pending' ? (
        <HushButton label="generate identity" onPress={() => void generate()} testID="identity-generate" />
      ) : null}
      {status === 'generating' ? (
        <View style={styles.stack}>
          <LoadingSkeleton width="60%" height={16} />
          <LoadingSkeleton width="40%" height={16} />
        </View>
      ) : null}
      {status === 'error' ? (
        <ErrorState message={error ?? 'unknown error'} onRetry={() => void generate()} />
      ) : null}
      {status === 'ready' && fingerprint ? (
        <View style={styles.block}>
          <EncryptedBadge verified />
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            your fingerprint
          </Text>
          <Text
            selectable
            allowFontScaling
            testID="identity-fingerprint"
            style={{ ...theme.typography.caption, color: theme.colors.secondary }}
          >
            {fingerprint.replace(/(.{8})/g, '$1 ').trim()}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            Compare it with your contact to confirm identity.
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <HushButton
          label="continue"
          onPress={() => router.push('/(onboarding)/permissions')}
          disabled={status !== 'ready'}
          accessibilityHint={status === 'ready' ? undefined : 'generate an identity first'}
        />
        <HushButton label="why an identity?" onPress={() => router.push('/security')} variant="ghost" size="sm" haptic={false} />
        <EmptyState
          title="keys stay on device"
          message="Private key material is wrapped by Android Keystore and never uploaded."
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 12, paddingBottom: 40 },
  stack: { gap: 8, marginVertical: 8 },
  block: { gap: 8, marginTop: 8 },
  actions: { gap: 10, marginTop: 10 },
});