/**
 * Device identity + account.
 *
 * Creates the real device identity through the crypto adapter path
 * (`createLocalDeviceRegistration`) and either registers it for an existing
 * account or creates the account with it. If @hushh/crypto does not expose an
 * adapter in this build the screen says so and offers a retry — it never fakes
 * an identity.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { EmptyState, ErrorState, HushButton, LoadingSkeleton } from '~/components';
import { useTheme } from '~/theme';
import { useOnline } from '../_layout';
import { register } from '~/services/auth';
import { createLocalDeviceRegistration, registerDevice } from '~/services/devices';
import { getAccessToken } from '~/services/token-store';
import { errorMessage } from '~/services/api-client';
import { OnboardingBack } from './_layout';

type Phase = 'idle' | 'creating' | 'registering' | 'ready';

export default function IdentityRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const online = useOnline();

  const [phase, setPhase] = useState<Phase>('idle');
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');

  const hasAccount = Boolean(getAccessToken());
  const busy = phase === 'creating' || phase === 'registering';

  const createIdentity = async (): Promise<string> => {
    setPhase('creating');
    setError(null);
    try {
      const { registration, bundle } = await createLocalDeviceRegistration('HUSHH Android');
      setFingerprint(bundle.fingerprint);
      if (getAccessToken()) {
        setPhase('registering');
        await registerDevice(registration);
      }
      setPhase('ready');
      return bundle.fingerprint;
    } catch (cause) {
      setPhase('idle');
      setError(errorMessage(cause));
      return '';
    }
  };

  const createAccount = async (): Promise<void> => {
    setFormError(null);
    if (username.trim().length < 3 || !/^[a-z0-9_]+$/.test(username.trim())) {
      setFormError('Username: 3–32 lowercase letters, digits or underscores.');
      return;
    }
    if (displayName.trim().length < 1) {
      setFormError('Display name is required.');
      return;
    }
    if (password.length < 12) {
      setFormError('Password must be at least 12 characters.');
      return;
    }
    setSubmitting(true);
    setPhase('creating');
    setError(null);
    try {
      const { registration } = await createLocalDeviceRegistration('HUSHH Android');
      setPhase('registering');
      await register({ username: username.trim(), displayName: displayName.trim(), password, device: registration });
      setPhase('ready');
    } catch (cause) {
      setPhase('idle');
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  if (busy) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <LoadingSkeleton height={20} width="60%" />
        <LoadingSkeleton height={120} radius={24} />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {phase === 'creating' ? 'generating keys in the device keystore…' : 'registering with the server…'}
        </Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <ErrorState
          message={error}
          retryLabel="try again"
          onRetry={() => {
            setError(null);
            void createIdentity();
          }}
        />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          The crypto adapter in @hushh/crypto is not exposed by this build. Device identity creation is
          pending that adapter; no key material is generated or stored until it is.
        </Text>
        <OnboardingBack onPress={() => router.back()} />
      </View>
    );
  }

  if (phase === 'idle' && !fingerprint) {
    return (
      <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          title="no device identity yet"
          message="HUSHH generates an X25519 + Ed25519 identity in the platform keystore. Only public material is ever uploaded."
          actionLabel="create device identity"
          onAction={() => {
            void createIdentity();
          }}
        />
        <OnboardingBack onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
      <OnboardingBack onPress={() => router.back()} />

      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
      >
        your device identity
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        This fingerprint is what other people compare during Trust Check. It never changes unless you
        reinstall or a new device is added.
      </Text>

      <View style={[styles.fingerprint, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          {fingerprint ?? 'unavailable'}
        </Text>
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {phase === 'ready' ? 'identity created and registered' : 'identity created locally'}
        </Text>
      </View>

      {!online ? <ErrorState offline message="You are offline. Account creation needs the server." /> : null}

      {hasAccount ? (
        <View style={styles.form}>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            You already have an account on this device. The identity above is registered to it.
          </Text>
          <HushButton
            label="continue"
            onPress={() => router.push('/(onboarding)/permissions')}
            disabled={phase !== 'ready'}
          />
        </View>
      ) : (
        <View style={styles.form}>
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            create your account
          </Text>
          <TextInput
            accessibilityLabel="username"
            placeholder="username"
            placeholderTextColor={theme.colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            value={username}
            onChangeText={setUsername}
            style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface }]}
          />
          <TextInput
            accessibilityLabel="display name"
            placeholder="display name"
            placeholderTextColor={theme.colors.textSecondary}
            value={displayName}
            onChangeText={setDisplayName}
            style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface }]}
          />
          <TextInput
            accessibilityLabel="password"
            placeholder="password (12+ characters)"
            placeholderTextColor={theme.colors.textSecondary}
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface }]}
          />
          {formError ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
              {formError}
            </Text>
          ) : null}
          <HushButton
            label="create account"
            loading={submitting}
            disabled={phase !== 'ready' || !online || submitting}
            onPress={() => {
              void createAccount();
            }}
            accessibilityHint="creates the account with the device identity above"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 28, gap: 16 },
  fingerprint: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 6 },
  form: { gap: 12 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
});