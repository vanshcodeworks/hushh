import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, ErrorState } from '~/components';
import { register } from '~/services/auth';
import { createLocalDeviceRegistration } from '~/services/devices';
import { setTokens } from '~/services/token-store';

/**
 * Real registration: generates a device identity locally, then registers the
 * account. Only public key material is sent; private seeds stay in the keystore.
 */
export default function CreateAccountScreen(): React.ReactElement {
  const theme = useTheme();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { registration } = await createLocalDeviceRegistration('this device');
      const response = await register({
        username,
        displayName: displayName || username,
        email: email || undefined,
        password,
        device: registration,
      });
      await setTokens(response);
      router.replace('/(main)/home');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'registration failed');
    } finally {
      setBusy(false);
    }
  };

  const usernameValid = /^[a-z0-9_]{3,32}$/.test(username);
  const passwordValid = password.length >= 12;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        create account
      </Text>
      <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
        Your username is how people find you. No phone number required.
      </Text>

      <TextInput
        accessibilityLabel="username"
        placeholder="username"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        value={username}
        onChangeText={setUsername}
        style={input(theme)}
      />
      {username.length > 0 && !usernameValid ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.danger }}>
          3-32 lowercase letters, digits or underscores
        </Text>
      ) : null}

      <TextInput
        accessibilityLabel="display name"
        placeholder="display name"
        placeholderTextColor={theme.colors.textSecondary}
        value={displayName}
        onChangeText={setDisplayName}
        style={input(theme)}
      />

      <TextInput
        accessibilityLabel="email, optional"
        placeholder="email (optional)"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={input(theme)}
      />

      <TextInput
        accessibilityLabel="password"
        placeholder="password"
        placeholderTextColor={theme.colors.textSecondary}
        secureTextEntry
        autoCapitalize="none"
        value={password}
        onChangeText={setPassword}
        style={input(theme)}
      />
      {password.length > 0 && !passwordValid ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.danger }}>
          at least 12 characters
        </Text>
      ) : null}

      {error ? <ErrorState message={error} onRetry={() => void submit()} /> : null}

      <HushButton
        label="create account"
        loading={busy}
        disabled={busy || !usernameValid || !passwordValid}
        onPress={() => void submit()}
        testID="create-account-submit"
      />
      <HushButton
        label="I already have an account"
        variant="ghost"
        onPress={() => router.push('/(onboarding)/sign-in')}
        haptic={false}
      />
    </ScrollView>
  );
}

function input(theme: ReturnType<typeof useTheme>) {
  return {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    minHeight: 52,
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.surface,
  } as const;
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 10, paddingBottom: 40 },
});