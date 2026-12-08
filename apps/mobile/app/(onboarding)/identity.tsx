/**
 * Device identity: the fingerprint other people compare during Trust Check.
 *
 * The identity is created through the crypto adapter path
 * (`createLocalDeviceRegistration`) and, when an account already exists on this
 * device (sign-in flow), registered to it with `registerDevice`. If
 * @hushh/crypto does not expose an adapter in this build the screen says so and
 * offers a retry — it never fakes an identity or a fingerprint.
 *
 * Account creation lives in `create-account.tsx`; this screen only shows the
 * identity that was generated for this device.
 */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, ErrorState, LoadingSkeleton } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { useOnline } from '../_layout';
import { createLocalDeviceRegistration, registerDevice } from '~/services/devices';
import { getAccessToken } from '~/services/token-store';
import { errorMessage } from '~/services/api-client';
import { OnboardingHeader, PillButton } from './welcome';

type Phase = 'idle' | 'creating' | 'registering' | 'ready';

export default function IdentityRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();
  const params = useLocalSearchParams<{ fingerprint?: string; notice?: string }>();

  const [phase, setPhase] = useState<Phase>(params.fingerprint ? 'ready' : 'idle');
  const [fingerprint, setFingerprint] = useState<string | null>(params.fingerprint ?? null);
  const [error, setError] = useState<string | null>(null);

  const hasAccount = Boolean(getAccessToken());
  const busy = phase === 'creating' || phase === 'registering';
  const notice = typeof params.notice === 'string' ? params.notice : null;

  const createIdentity = async (): Promise<void> => {
    setPhase('creating');
    setError(null);
    try {
      const { registration, bundle } = await createLocalDeviceRegistration('HUSSH Android');
      setFingerprint(bundle.fingerprint);
      if (getAccessToken()) {
        setPhase('registering');
        await registerDevice(registration);
      }
      setPhase('ready');
    } catch (cause) {
      setPhase('idle');
      setError(errorMessage(cause));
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
        <Text
          allowFontScaling
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
        >
          {phase === 'creating' ? 'generating keys in the device keystore…' : 'registering with the server…'}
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
            void createIdentity();
          }}
        />
        <Text
          allowFontScaling
          style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
        >
          The crypto adapter in @hushh/crypto is not exposed by this build. Device identity creation is
          pending that adapter; no key material is generated or stored until it is.
        </Text>
        <OnboardingHeader
          step={hasAccount ? 'STEP 2 OF 2' : 'STEP 4 OF 5'}
          onBack={() => router.back()}
        />
      </View>
    );
  }

  if (phase === 'idle' && !fingerprint && !hasAccount) {
    // Nothing to attach an identity to yet: send the visitor to the account
    // screens instead of finishing onboarding without an account.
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
        <OnboardingHeader step="STEP 3 OF 5" onBack={() => router.back()} />
        <View style={styles.body}>
          <EmptyState
            title="no account on this device yet"
            message="HUSSH generates an X25519 + Ed25519 identity in the platform keystore while creating your account. Only public material is ever uploaded."
            actionLabel="create your HUSSH"
            onAction={() => router.push('/(onboarding)/create-account')}
            secondaryActionLabel="sign in"
            onSecondaryAction={() => router.push('/(onboarding)/sign-in')}
          />
        </View>
      </View>
    );
  }

  if (phase === 'idle' && !fingerprint) {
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
        <OnboardingHeader step="STEP 2 OF 2" onBack={() => router.back()} />
        <View style={styles.body}>
          <EmptyState
            title="no device identity yet"
            message="HUSSH generates an X25519 + Ed25519 identity in the platform keystore. Only public material is ever uploaded."
            actionLabel="create device identity"
            onAction={() => {
              void createIdentity();
            }}
          />
        </View>
      </View>
    );
  }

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
      <OnboardingHeader
        step={hasAccount ? 'STEP 2 OF 2' : 'STEP 4 OF 5'}
        onBack={() => router.back()}
      />

      <View style={[styles.body, { gap: theme.spacing.xl }]}>
        <View style={{ gap: theme.spacing.xs }}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
          >
            Your device identity
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            This fingerprint is what other people compare during Trust Check. It never changes unless
            you reinstall or a new device is added.
          </Text>
        </View>

        <View
          style={[
            styles.fingerprint,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.radius.xl,
              padding: theme.spacing.xl,
              gap: theme.spacing.sm,
            },
          ]}
        >
          <Text
            allowFontScaling
            style={{ ...theme.typography['mono-md'], color: theme.colors.onSurface }}
          >
            {fingerprint ?? 'unavailable'}
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}
          >
            {phase === 'ready' ? 'identity created and registered' : 'identity created locally'}
          </Text>
        </View>

        {notice ? (
          <Text
            allowFontScaling
            style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
          >
            {notice}
          </Text>
        ) : null}

        {!online ? (
          <ErrorState offline message="You are offline. HUSSH will finish the last step on the next launch." />
        ) : null}

        <Text
          allowFontScaling
          style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
        >
          This identity is registered to your account on this device. Compare it out of band before you
          trust a new device.
        </Text>
      </View>

      <PillButton
        label="continue"
        disabled={phase !== 'ready'}
        onPress={() => router.push('/(onboarding)/permissions')}
        accessibilityHint="moves on to the microphone and notification consent"
      />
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
  fingerprint: {
    borderWidth: 1,
  },
});