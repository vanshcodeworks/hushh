import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, ErrorState } from '~/components';
import { login } from '~/services/auth';
import { getDeviceId, setTokens } from '~/services/token-store';

/** Real authentication: calls the API and stores the returned token pair. */
export default function SignInScreen(): React.ReactElement {
  const theme = useTheme();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const storedDeviceId = await getDeviceId();
      const response = await login({ identifier, password, deviceId: storedDeviceId });
      await setTokens(response);
      router.replace('/(main)/home');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'sign in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.container}
    >
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        welcome back
      </Text>

      <TextInput
        accessibilityLabel="username or email"
        placeholder="username or email"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        value={identifier}
        onChangeText={setIdentifier}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />
      <TextInput
        accessibilityLabel="password"
        placeholder="password"
        placeholderTextColor={theme.colors.textSecondary}
        secureTextEntry
        autoCapitalize="none"
        value={password}
        onChangeText={setPassword}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />

      {error ? <ErrorState message={error} onRetry={() => void submit()} /> : null}

      <HushButton
        label="sign in"
        loading={busy}
        disabled={busy || identifier.length < 3 || password.length < 8}
        onPress={() => void submit()}
        testID="sign-in-submit"
      />
      <HushButton
        label="create account"
        variant="ghost"
        onPress={() => router.push('/(onboarding)/create-account')}
        haptic={false}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    minHeight: 52,
  },
});