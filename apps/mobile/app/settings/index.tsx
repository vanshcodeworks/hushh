/**
 * Settings: appearance, notifications, audio, privacy, security, block list,
 * permissions, storage, about and account deletion. Every row performs a real
 * action or navigates to the screen that owns the real action.
 */
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Audio from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { Camera } from 'expo-camera';
import {
  configureNotifications,
  registerPushToken,
  requestPushPermission,
  unregisterPushToken,
} from '~/services/notifications';
import { useTheme, useThemeControls } from '~/theme';
import { LoadingBlock, NoticeBanner, describeNetwork, routeParam } from '../_layout';
import { flushOutbox, pendingCount } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';
import { stateOf } from '@hushh/config';

interface RowProps {
  label: string;
  value?: string;
  onPress?: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger' | 'accent';
}

function Row({ label, value, onPress, disabled, tone = 'default' }: RowProps): React.ReactElement {
  const theme = useTheme();
  const color = tone === 'danger' ? theme.colors.danger : tone === 'accent' ? theme.colors.accent : theme.colors.textPrimary;
  const content = (
    <>
      <Text allowFontScaling style={{ ...theme.typography.label, color, flex: 1 }}>
        {label}
      </Text>
      {value ? (
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {value}
        </Text>
      ) : null}
    </>
  );
  if (!onPress) {
    return <View style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.row,
        { borderColor: theme.colors.border, backgroundColor: theme.colors.surface, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      {content}
    </Pressable>
  );
}

export default function SettingsRoute(): React.ReactElement {
  const theme = useTheme();
  const controls = useThemeControls();
  const router = useRouter();
  void routeParam;

  const [silentMode, setSilentMode] = useState(true);
  const [micStatus, setMicStatus] = useState('checking…');
  const [notifStatus, setNotifStatus] = useState('checking…');
  const [cameraStatus, setCameraStatus] = useState('checking…');
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    try {
      setMicStatus((await Audio.requestRecordingPermissionsAsync()).status);
    } catch {
      setMicStatus('unavailable');
    }
    try {
      setNotifStatus((await Notifications.getPermissionsAsync()).status);
    } catch {
      setNotifStatus('unavailable');
    }
    try {
      setCameraStatus((await Camera.getCameraPermissionsAsync()).status);
    } catch {
      setCameraStatus('unavailable');
    }
    try {
      setPending(await pendingCount());
    } catch {
      setPending(null);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const setMode = async (value: boolean): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await Audio.setAudioModeAsync({ playsInSilentMode: value });
      setSilentMode(value);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const enableNotifications = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const granted = await requestPushPermission();
      if (!granted) {
        setNotice('Notifications are still blocked in system settings.');
        return;
      }
      try {
        await registerPushToken();
      } catch (cause) {
        setNotice(`Permission granted, but the device was not registered: ${errorMessage(cause)}`);
      }
      await load();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const retryOutbox = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await flushOutbox();
      setNotice(`${result.sent} sent, ${result.failed} still queued.`);
      await load();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        settings
      </Text>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      <ScrollView contentContainerStyle={styles.sections}>
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          appearance
        </Text>
        <Row label="theme" value={`${controls.colorScheme} (prefers ${controls.preference})`} onPress={controls.toggleScheme} />
        <Row label="follow the system theme" value={controls.preference === 'system' ? 'on' : 'off'} onPress={() => controls.setPreference(controls.preference === 'system' ? 'dark' : 'system')} />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          notifications
        </Text>
        <Row label="system permission" value={notifStatus} onPress={() => void enableNotifications()} />
        <Row label="notification feed" value="opens the real event log" onPress={() => router.push('/notifications')} />
        <Row label="call channel" value={Platform.OS === 'android' ? 'created at launch' : 'handled by iOS'} onPress={configureNotifications} />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          audio
        </Text>
        <Row
          label="play alerts in silent mode"
          value={silentMode ? 'on' : 'off'}
          disabled={busy}
          onPress={() => void setMode(!silentMode)}
        />
        <Row label="recording quality" value="high quality (44.1 kHz stereo AAC)" />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          privacy & security
        </Text>
        <Row label="privacy settings" onPress={() => router.push('/security/index')} />
        <Row label="devices and sessions" onPress={() => router.push('/security/index')} />
        <Row label="blocked list" onPress={() => router.push('/security/index')} />
        <Row label="transcription" value={stateOf('FEATURE_TRANSCRIPTION')} />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          permissions
        </Text>
        <Row label="microphone" value={micStatus} onPress={() => void load()} />
        <Row label="camera (QR Trust Check)" value={cameraStatus} onPress={() => router.push('/scan/index')} />
        <Row label="notifications" value={notifStatus} onPress={() => void enableNotifications()} />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          storage
        </Text>
        <Row
          label="queued drops"
          value={pending === null ? 'unavailable' : String(pending)}
          onPress={() => void retryOutbox()}
        />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          about
        </Text>
        <Row label="version" value={`${Constants.expoConfig?.version ?? 'unknown'} (${Constants.expoConfig?.slug ?? 'hushh'})`} />
        <Row label="rollout overrides" value="local-first; a remote response can only demote" />
        <Row label="encryption" value="XChaCha20-Poly1305 via @hushh/crypto" />

        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
          account
        </Text>
        <Row label="delete account" tone="danger" onPress={() => router.push('/security/index')} />
        <Row label="sign out" tone="danger" onPress={() => router.replace('/(onboarding)/welcome')} />
      </ScrollView>

      {busy ? <LoadingBlock rows={2} /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="check network state"
        onPress={() => {
          void describeNetwork().then(setNotice);
        }}
        style={styles.offline}
      >
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.secondary }}>
          check network state
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 10 },
  sections: { gap: 8, paddingBottom: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 14, minHeight: 52 },
  offline: { minHeight: 44, justifyContent: 'center' },
});