/**
 * Real consent, one permission at a time. Nothing is requested silently and
 * "not now" is always available; HUSSH still opens without either permission and
 * the affected features report the reason when used.
 */
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WaveLoading } from '~/components/WaveLoading';
import { useRouter } from 'expo-router';
import * as Audio from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '~/design';
import { PermissionScreen } from '~/components';
import { useFontsReady, useTheme } from '~/theme';
import { notifyOnboardingComplete, setOnboardingComplete } from '../_layout';
import { requestPushPermission, registerPushToken } from '~/services/notifications';
import { errorMessage } from '~/services/api-client';
import { OnboardingHeader, PillButton } from './welcome';

type Step = 'microphone' | 'notifications' | 'done';

export default function PermissionsRoute(): React.ReactElement {
  const theme = useTheme();
  const fontsReady = useFontsReady();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [step, setStep] = useState<Step>('microphone');
  const [blocked, setBlocked] = useState(false);
  const [micGranted, setMicGranted] = useState(false);
  const [notificationsGranted, setNotificationsGranted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestMicrophone = async (): Promise<void> => {
    setError(null);
    try {
      const response = await Audio.requestRecordingPermissionsAsync();
      if (response.granted) {
        setMicGranted(true);
        setBlocked(false);
        setStep('notifications');
        return;
      }
      setBlocked(!response.canAskAgain);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const requestNotifications = async (): Promise<void> => {
    setError(null);
    try {
      const granted = await requestPushPermission();
      setBlocked(!granted && false);
      if (!granted) return;
      setNotificationsGranted(true);
      // Explicit user action, so registering the push token here is allowed.
      try {
        await registerPushToken();
      } catch {
        // Registration is best-effort; the permission itself is what matters.
      }
      setStep('done');
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const finish = async (): Promise<void> => {
    await setOnboardingComplete();
    notifyOnboardingComplete();
    router.replace('/(main)/home');
  };

  if (!fontsReady) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <WaveLoading />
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
      <OnboardingHeader step="STEP 4 OF 4" onBack={() => router.back()} />

      {step === 'microphone' ? (
        <PermissionScreen
          kind="microphone"
          blocked={blocked}
          onRequest={() => {
            void requestMicrophone();
          }}
          onSkip={() => setStep('notifications')}
        />
      ) : null}

      {step === 'notifications' ? (
        <PermissionScreen
          kind="notifications"
          blocked={blocked}
          onRequest={() => {
            void requestNotifications();
          }}
          onSkip={() => setStep('done')}
        />
      ) : null}

      {step === 'done' ? (
        <View style={[styles.body, { gap: theme.spacing.xl }]}>
          <View style={{ gap: theme.spacing.xs }}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
            >
              You're set
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
            >
              HUSSH opens now. You can record a Drop straight away, or pick up where you left off.
            </Text>
          </View>

          <View
            style={[
              styles.summaryCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.xl,
                padding: theme.spacing.xl,
                gap: theme.spacing.md,
              },
            ]}
          >
            <View style={styles.summaryRow}>
              <Icon name={micGranted ? 'check' : 'close'} color={micGranted ? theme.colors.success : theme.colors.onSurfaceVariant} size={16} />
              <Text
                allowFontScaling
                style={{ ...theme.typography['body-md'], color: theme.colors.onSurface, flex: 1 }}
              >
                microphone
              </Text>
              <Text
                allowFontScaling
                style={{
                  ...theme.typography['mono-sm'],
                  color: micGranted ? theme.colors.success : theme.colors.onSurfaceVariant,
                }}
              >
                {micGranted ? 'allowed' : 'not allowed'}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Icon name={notificationsGranted ? 'check' : 'close'} color={notificationsGranted ? theme.colors.success : theme.colors.onSurfaceVariant} size={16} />
              <Text
                allowFontScaling
                style={{ ...theme.typography['body-md'], color: theme.colors.onSurface, flex: 1 }}
              >
                notifications
              </Text>
              <Text
                allowFontScaling
                style={{
                  ...theme.typography['mono-sm'],
                  color: notificationsGranted ? theme.colors.success : theme.colors.onSurfaceVariant,
                }}
              >
                {notificationsGranted ? 'allowed' : 'not allowed'}
              </Text>
            </View>
          </View>

          <Text
            allowFontScaling
            style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}
          >
            Recording a Drop will ask for the microphone again if it is still missing. Notifications only
            ever say that something arrived, never what it contains.
          </Text>

          {error ? (
            <Text
              allowFontScaling
              accessibilityRole="alert"
              style={{ ...theme.typography['body-md'], color: theme.colors.error }}
            >
              {error}
            </Text>
          ) : null}

          <PillButton label="enter HUSSH" onPress={() => void finish()} />
        </View>
      ) : null}

      {step !== 'done' && error ? (
        <Text
          allowFontScaling
          accessibilityRole="alert"
          style={{ ...theme.typography['body-md'], color: theme.colors.error }}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: 20,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  summaryCard: { borderWidth: 1 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});