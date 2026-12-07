/**
 * Real consent, one permission at a time. Nothing is requested silently and
 * "not now" is always available; HUSHH still opens without either permission and
 * the affected features report the reason when used.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Audio from 'expo-audio';
import { HushButton, PermissionScreen } from '~/components';
import { useTheme } from '~/theme';
import { notifyOnboardingComplete, setOnboardingComplete } from '../_layout';
import { requestPushPermission, registerPushToken } from '~/services/notifications';
import { errorMessage } from '~/services/api-client';

type Step = 'microphone' | 'notifications' | 'done';

export default function PermissionsRoute(): React.ReactElement {
  const theme = useTheme();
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

  return (
    <View style={[styles.wrap, { backgroundColor: theme.colors.background }]}>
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
        <View style={styles.summary}>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
          >
            you're set
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            microphone: {micGranted ? 'allowed' : 'not allowed'} · notifications:{' '}
            {notificationsGranted ? 'allowed' : 'not allowed'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            Recording a Drop will ask for the microphone again if it is still missing. Notifications only ever
            say that something arrived, never what it contains.
          </Text>
          {error ? (
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
              {error}
            </Text>
          ) : null}
          <HushButton label="enter HUSHH" onPress={() => void finish()} />
        </View>
      ) : null}

      {step !== 'done' && error ? (
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.danger }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  summary: { flex: 1, justifyContent: 'center', padding: 28, gap: 14 },
});