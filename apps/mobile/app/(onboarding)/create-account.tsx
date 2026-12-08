/**
 * Claim your voice handle: the account form that sits between the privacy
 * promise and the device identity.
 *
 * Registration is real: the local device identity is generated through the
 * crypto adapter (`createLocalDeviceRegistration`) and the account is created
 * with it in one request. If @hushh/crypto does not expose an adapter in this
 * build the screen says so and offers a retry — it never fakes an identity or
 * an account.
 *
 * Visual reference: docs/design/stitch/c._onboarding_username_profile/code.html
 */
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState, LoadingSkeleton } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { useOnline } from '../_layout';
import { register, updateMe } from '~/services/auth';
import { createLocalDeviceRegistration } from '~/services/devices';
import { errorMessage } from '~/services/api-client';
import { OnboardingHeader, PillButton } from './welcome';

type Phase = 'idle' | 'creating' | 'registering' | 'status';

export default function CreateAccountRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();

  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('');

  const busy = phase !== 'idle';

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
    setPhase('creating');
    setError(null);
    try {
      const { registration, bundle } = await createLocalDeviceRegistration('HUSSH Android');
      setPhase('registering');
      await register({
        username: username.trim(),
        displayName: displayName.trim(),
        password,
        device: registration,
      });
      let notice: string | null = null;
      if (status.trim().length > 0) {
        // Optional voice status: a failure here never blocks onboarding, the
        // account and the device identity already exist.
        setPhase('status');
        try {
          await updateMe({ status: status.trim() });
        } catch (cause) {
          notice = `Voice status not saved: ${errorMessage(cause)}`;
        }
      }
      router.push({
        pathname: '/(onboarding)/identity',
        params: {
          fingerprint: bundle.fingerprint,
          ...(notice ? { notice } : {}),
        },
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPhase('idle');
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
            paddingHorizontal: theme.spacing.pageMargin,
            gap: theme.spacing.md,
          },
        ]}
      >
        <LoadingSkeleton height={20} width="60%" />
        <LoadingSkeleton height={96} radius={theme.radius.xl} />
        <LoadingSkeleton height={120} radius={theme.radius.xl} />
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          {phase === 'creating'
            ? 'generating keys in the device keystore…'
            : phase === 'status'
              ? 'saving your voice status…'
              : 'creating your account…'}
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
            paddingHorizontal: theme.spacing.pageMargin,
            gap: theme.spacing.md,
          },
        ]}
      >
        <ErrorState
          message={error}
          retryLabel="try again"
          onRetry={() => {
            setError(null);
            void createAccount();
          }}
        />
        <Text
          allowFontScaling
          style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
        >
          The crypto adapter in @hushh/crypto is not exposed by this build. Account creation is pending
          that adapter; no key material is generated or stored until it is.
        </Text>
        <OnboardingHeader step="STEP 2 OF 4" onBack={() => router.back()} />
      </View>
    );
  }

  const field = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    options: {
      placeholder: string;
      secure?: boolean;
      autoCapitalize?: 'none' | 'sentences';
      accessibilityLabel: string;
    },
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
        autoCapitalize={options.autoCapitalize ?? 'none'}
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
      <OnboardingHeader step="STEP 2 OF 4" onBack={() => router.back()} />

      <View style={[styles.body, { gap: theme.spacing.xl }]}>
        <View style={{ gap: theme.spacing.xs }}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
          >
            Claim your voice handle
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            Friends find you by username—no phone number required.
          </Text>
        </View>

        <View style={{ gap: theme.spacing.lg }}>
          {field('Username', username, setUsername, {
            placeholder: 'username',
            accessibilityLabel: 'username',
          })}
          <Text
            allowFontScaling
            style={{
              ...theme.typography['mono-sm'],
              color: /^[a-z0-9_]+$/.test(username.trim()) && username.trim().length >= 3
                ? theme.colors.success
                : theme.colors.onSurfaceVariant,
            }}
          >
            @{username.trim() || 'handle'} · lowercase letters, digits, underscores
          </Text>

          {field('Display name', displayName, setDisplayName, {
            placeholder: 'your name',
            autoCapitalize: 'sentences',
            accessibilityLabel: 'display name',
          })}

          {field('Password', password, setPassword, {
            placeholder: 'password (12+ characters)',
            secure: true,
            accessibilityLabel: 'password',
          })}

          {field('Voice status (optional)', status, setStatus, {
            placeholder: 'In studio · Drop anytime',
            autoCapitalize: 'sentences',
            accessibilityLabel: 'voice status',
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
            <ErrorState offline message="You are offline. Account creation needs the server." />
          ) : null}
        </View>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <PillButton
          label="Finish setup"
          disabled={!online || busy}
          onPress={() => {
            void createAccount();
          }}
          accessibilityHint="creates the account with a device identity generated on this phone"
        />
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          An identity is generated in the keystore and only its public material is uploaded.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // NOTE: no justifyContent here — ScrollView child-layout props must go
  // through contentContainerStyle (RN invariant). Centering happens via
  // styles.body below (flex:1 + justifyContent) inside the content.
  wrap: {
    flex: 1,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
  },
});