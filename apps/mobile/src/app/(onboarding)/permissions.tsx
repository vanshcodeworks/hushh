import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useTheme } from '~/theme';
import { HushButton, PermissionScreen } from '~/components';
import { requestPushPermission } from '~/services/notifications';

type Step = 'microphone' | 'notifications' | 'camera' | 'summary';

/**
 * Consent screen. Permissions are requested only when the user acts on them,
 * and each denied permission has a real explanation rather than a silent failure.
 */
export default function PermissionsScreen(): React.ReactElement {
  const theme = useTheme();
  const [step, setStep] = useState<Step>('microphone');
  const [results, setResults] = useState<Record<string, boolean>>({
    microphone: false,
    notifications: false,
    camera: false,
  });
  const [cameraPermission, requestCamera] = useCameraPermissions();

  const requestMicrophone = async () => {
    let granted = false;
    try {
      const audio = (await import('expo-audio')) as unknown as {
        requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean }>;
      };
      const response = audio.requestRecordingPermissionsAsync ? await audio.requestRecordingPermissionsAsync() : null;
      granted = response?.granted ?? false;
    } catch {
      granted = false;
    }
    setResults((prev) => ({ ...prev, microphone: granted }));
    setStep('notifications');
  };

  const requestNotifications = async () => {
    const granted = await requestPushPermission();
    setResults((prev) => ({ ...prev, notifications: granted }));
    setStep('camera');
  };

  const requestCameraPermission = async () => {
    const response = await requestCamera();
    const granted = response?.granted ?? cameraPermission?.granted ?? false;
    if (granted) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setResults((prev) => ({ ...prev, camera: granted }));
    setStep('summary');
  };

  const finish = () => router.replace('/sign-in');

  if (step === 'summary') {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.container}
      >
        <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
          all set
        </Text>
        <Text style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
          You can change any of these later in Settings. Nothing is recorded in the background.
        </Text>
        <View style={styles.list}>
          {(['microphone', 'notifications', 'camera'] as const).map((kind) => (
            <PermissionScreen
              key={kind}
              kind={kind}
              onRequest={() => setStep(kind)}
              blocked={!results[kind]}
            />
          ))}
        </View>
        <HushButton label="continue to sign in" onPress={finish} testID="permissions-finish" />
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PermissionScreen
        kind={step}
        onRequest={() => {
          if (step === 'microphone') void requestMicrophone();
          if (step === 'notifications') void requestNotifications();
          if (step === 'camera') void requestCameraPermission();
        }}
        onSkip={() => {
          if (step === 'microphone') setStep('notifications');
          if (step === 'notifications') setStep('camera');
          if (step === 'camera') finish();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 12 },
  list: { gap: 10 },
});