/**
 * Sign in for an existing account.
 *
 * Login is real (`login` in ~/services/auth, which stores the token pair in the
 * secure store). After signing in the device identity screen registers this
 * device with the account before the consent step, so nothing is generated or
 * uploaded silently.
 */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState, LoadingSkeleton } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { useOnline } from '../_layout';
import { login } from '~/services/auth';
import { getDeviceId } from '~/services/token-store';
import { errorMessage } from '~/services/api-client';
import { OnboardingHeader, PillButton, TextButton } from './welcome';

export default function SignInRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const signIn = async (): Promise<void> => {
    setFormError(null);
    if (identifier.trim().length < 3) {
      setFormError('Enter the username or email on your account.');
      return;
    }
    if (password.length < 1) {
      setFormError('Enter your password.');
      return;
    }
    if (!online) {
      setFormError('You are offline. Signing in needs the server.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login({
        identifier: identifier.trim(),
        password,
        deviceId: await getDeviceId(),
      });
      router.push('/(onboarding)/identity');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!fontsReady) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <WaveLoading />
      </View>
    );
  }

  if (busy) {
    return (
      <View
        style={[
          styles.wrap,
          {
            backgroundColor: theme.colors.background,
            paddingTop: insets.top + theme.spacing['3xl'],
          },
        ]}
      >
        <LoadingSkeleton height={20} width="60%" />
        <LoadingSkeleton height={120} radius={theme.radius.xl} />
        <LoadingSkeleton height={120} radius={theme.radius.xl} />
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          signing in…
        </Text>
      </View>
    );
  }

  if (error) {
    return (
      <View
        style={[
          styles.wrap,
          {
            backgroundColor: theme.colors.background,
            paddingTop: insets.top + theme.spacing['3xl'],
          },
        ]}
      >
        <ErrorState
          message={error}
          retryLabel="try again"
          onRetry={() => {
            setError(null);
            void signIn();
          }}
        />
        <Text
          allowFontScaling
          style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
        >
          Nothing is stored on a failed sign-in: the token pair is only written once the server accepts
          the password.
        </Text>
        <OnboardingHeader step="STEP 1 OF 2" onBack={() => router.back()} />
      </View>
    );
  }

  const field = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    options: { placeholder: string; secure?: boolean; accessibilityLabel: string },
  ): React.ReactElement => (
    <View style={{ gap: theme.spacing.xs }}>
      <Text
        allowFontScaling
        style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}
      >
        {label}
      </Text>
      <TextInput
        accessibilityLabel={options.accessibilityLabel}
        placeholder={options.placeholder}
        placeholderTextColor={theme.colors.onSurfaceVariant}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={options.secure}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocus(label)}
        onBlur={() => setFocus(null)}
        style={[
          styles.input,
          {
            backgroundColor: theme.colors.surface,
            borderColor: focus === label ? theme.colors.primary : theme.colors.outlineVariant,
            borderRadius: theme.radius.lg,
            paddingHorizontal: theme.spacing.xl,
            paddingVertical: theme.spacing.md,
            color: theme.colors.onSurface,
          },
        ]}
      />
    </View>
  );

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + theme.spacing['3xl'],
          paddingBottom: insets.bottom + theme.spacing['3xl'],
        },
      ]}
    >
      <OnboardingHeader step="STEP 1 OF 2" onBack={() => router.back()} />

      <View style={[styles.body, { gap: theme.spacing.xl }]}>
        <View style={{ gap: theme.spacing.xs }}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
          >
            Sign in
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            Enter your username or email. HUSSH then checks this device's identity against your
            account.
          </Text>
        </View>

        <View style={{ gap: theme.spacing.lg }}>
          {field('Username or email', identifier, setIdentifier, {
            placeholder: 'username or email',
            accessibilityLabel: 'username or email',
          })}
          {field('Password', password, setPassword, {
            placeholder: 'password',
            secure: true,
            accessibilityLabel: 'password',
          })}

          {formError ? (
            <Text
              allowFontScaling
              accessibilityRole="alert"
              style={{ ...theme.typography['body-md'], color: theme.colors.error }}
            >
              {formError}
            </Text>
          ) : null}

          {!online ? (
            <ErrorState offline message="You are offline. HUSSH cannot reach the server right now." />
          ) : null}
        </View>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <PillButton
          label="Sign in"
          disabled={!online || busy}
          onPress={() => {
            void signIn();
          }}
        />
        <TextButton
          label="Create your HUSSH"
          onPress={() => router.push('/(onboarding)/create-account')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  input: { borderWidth: 1 },
});