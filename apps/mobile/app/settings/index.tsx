/**
 * Settings: appearance, notifications, audio, privacy, security, block list,
 * permissions, storage, about and account deletion. Every row performs a real
 * action or navigates to the screen that owns the real action.
 *
 * Visual system: "Tactile Bento" sectioned bento rows — see
 * docs/design/stitch/hushh_design_system.md.
 */
import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Audio from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { Camera } from 'expo-camera';
import { stateOf } from '@hushh/config';
import { configureNotifications, registerPushToken, requestPushPermission } from '~/services/notifications';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, useThemeControls, type Theme } from '~/theme';
import { describeNetwork, useOnline } from '../_layout';
import { flushOutbox, pendingCount } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';

/* ------------------------------------------------------------------ *
 * Tactile Bento primitives
 * ------------------------------------------------------------------ */

type Tone = 'neutral' | 'primary' | 'secondary' | 'danger' | 'success' | 'elevated';

function toneOf(theme: Theme, tone: Tone): { background: string; foreground: string; border: string } {
  switch (tone) {
    case 'primary':
      return { background: theme.colors.primary, foreground: theme.colors.onPrimary, border: theme.colors.primary };
    case 'secondary':
      return { background: theme.colors.secondary, foreground: theme.colors.onSecondary, border: theme.colors.secondary };
    case 'danger':
      return { background: theme.colors.error, foreground: theme.colors.onError, border: theme.colors.error };
    case 'success':
      return { background: theme.colors.success, foreground: theme.colors.onSuccess, border: theme.colors.success };
    case 'elevated':
      return {
        background: theme.colors.surfaceElevated,
        foreground: theme.colors.onSurfaceElevated,
        border: theme.colors.outlineVariant,
      };
    default:
      return {
        background: theme.colors.surface,
        foreground: theme.colors.onSurface,
        border: theme.colors.outlineVariant,
      };
  }
}

function Tappable({
  onPress,
  disabled = false,
  label,
  hint,
  role = 'button',
  selected,
  checked,
  style,
  children,
  haptic = 'light',
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  role?: 'button' | 'checkbox' | 'radio' | 'tab' | 'switch';
  selected?: boolean;
  checked?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  haptic?: 'light' | 'selection' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected, checked }}
      disabled={disabled}
      onPress={() => {
        if (haptic !== 'none') fireHaptic(haptic);
        onPress();
      }}
      style={({ pressed }) => [
        style,
        pressed && !disabled ? { opacity: 0.9, transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

function Pill({
  label,
  tone = 'neutral',
  onPress,
  disabled = false,
  accessibilityLabel,
  minHeight = 48,
  flex = false,
}: {
  label: string;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  minHeight?: number;
  flex?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  const body = (
    <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: colors.foreground }}>
      {label}
    </Text>
  );
  const style: StyleProp<ViewStyle> = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    minHeight,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    flex: flex ? 1 : undefined,
  };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Tappable
      label={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={[style, disabled ? { opacity: 0.45 } : null]}
    >
      {body}
    </Tappable>
  );
}

/** Section eyebrow: the only place the label ramp appears on this screen. */
function SectionHeading({ title }: { title: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <Text
      allowFontScaling
      accessibilityRole="header"
      style={{
        ...theme.typography['label-sm'],
        color: theme.colors.onSurfaceVariant,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        paddingTop: theme.spacing.md,
      }}
    >
      {title}
    </Text>
  );
}

/** Bento row: hairline on `surface`, icon + title + hint, value in mono. */
function Row({
  icon,
  iconTone = 'secondary',
  label,
  hint,
  value,
  onPress,
  disabled = false,
  tone = 'default',
}: {
  icon: IconName;
  iconTone?: Tone;
  label: string;
  hint?: string;
  value?: string;
  onPress?: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
}): React.ReactElement {
  const theme = useTheme();
  const labelColor = tone === 'danger' ? theme.colors.error : theme.colors.onSurface;
  const iconColor = tone === 'danger' ? theme.colors.error : toneOf(theme, iconTone).foreground;
  const content = (
    <View style={styles.rowInner}>
      <View style={styles.rowIdentity}>
        <Icon name={icon} color={iconColor} size={20} />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: labelColor }}>
            {label}
          </Text>
          {hint ? (
            <Text
              allowFontScaling
              numberOfLines={2}
              style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}
            >
              {hint}
            </Text>
          ) : null}
        </View>
      </View>
      {value ? (
        <Text
          allowFontScaling
          numberOfLines={1}
          style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, maxWidth: 140, textAlign: 'right' }}
        >
          {value}
        </Text>
      ) : null}
      <Icon name="chevron-right" color={theme.colors.onSurfaceVariant} size={18} />
    </View>
  );
  const style: StyleProp<ViewStyle> = {
    borderWidth: 1,
    borderColor: theme.colors.outlineVariant,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    minHeight: 64,
  };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Tappable
      label={label}
      hint={hint}
      disabled={disabled}
      onPress={onPress}
      style={[style, disabled ? { opacity: 0.5 } : null]}
    >
      {content}
    </Tappable>
  );
}

function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' }): React.ReactElement | null {
  const theme = useTheme();
  if (!text) return null;
  const border = tone === 'warn' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole="alert"
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.md,
        padding: theme.spacing.md,
      }}
    >
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
        {text}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function SettingsRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const controls = useThemeControls();
  const router = useRouter();
  const online = useOnline();

  const [silentMode, setSilentMode] = useState(true);
  const [micStatus, setMicStatus] = useState('checking…');
  const [notifStatus, setNotifStatus] = useState('checking…');
  const [cameraStatus, setCameraStatus] = useState('checking…');
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Search filter: a row shows when its keywords contain the query (empty
  // query shows everything, as before).
  const needle = query.trim().toLowerCase();
  const matches = (...terms: string[]): boolean =>
    !needle || terms.some((term) => term.toLowerCase().includes(needle));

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

  const appearanceVisible =
    matches('theme appearance dark light color scheme') || matches('theme system appearance follow');
  const notificationsVisible =
    matches('notifications system permission push alerts bell') ||
    matches('notifications feed event log') ||
    matches('notifications call channel android ios');
  const audioVisible =
    matches('audio silent mode play alerts sound') || matches('audio recording quality microphone');
  const privacyVisible =
    matches('privacy settings receipts last seen discovery security') ||
    matches('privacy devices sessions security') ||
    matches('privacy blocked list security') ||
    matches('privacy transcription security');
  const permissionsVisible =
    matches('permissions microphone mic') ||
    matches('permissions camera qr trust check scan') ||
    matches('permissions notifications push bell');
  const storageVisible = matches('storage queued drops outbox retry network pending');
  const aboutVisible =
    matches('about version app build') || matches('about encryption crypto security keys') || matches('about rollout overrides feature flags config');
  const accountVisible = matches('account delete danger') || matches('sign out account log out');
  const anyVisible =
    appearanceVisible ||
    notificationsVisible ||
    audioVisible ||
    privacyVisible ||
    permissionsVisible ||
    storageVisible ||
    aboutVisible ||
    accountVisible;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]} keyboardShouldPersistTaps="handled">
        {/* ---- Header ---- */}
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="back"
            onPress={() => router.back()}
            style={[styles.backButton, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}
          >
            <Icon name="chevron-left" color={theme.colors.onSurface} size={20} />
          </Pressable>
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground, flex: 1 }}
          >
            Settings
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {online ? 'online' : 'offline'}
          </Text>
        </View>

        <Banner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

        <TextInput
          accessibilityLabel="search settings"
          placeholder="Search settings"
          placeholderTextColor={theme.colors.onSurfaceVariant}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
          style={[
            styles.search,
            {
              ...theme.typography['body-md'],
              borderColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
              color: theme.colors.onSurface,
              borderRadius: theme.radius.full,
              paddingHorizontal: theme.spacing.lg,
            },
          ]}
        />

        {needle ? null : (
          <>
            {/* ---- Pinned quick rows: the three people reach for most ---- */}
            <SectionHeading title="Quick" />
            <View style={styles.group}>
              <Row
                icon={theme.name === 'dark' ? 'moon' : 'sun'}
                label="theme"
                hint={`${controls.colorScheme} · prefers ${controls.preference}`}
                onPress={controls.toggleScheme}
              />
              <Row
                icon="bell"
                label="notifications"
                hint="system permission"
                value={notifStatus}
                onPress={() => void enableNotifications()}
                disabled={busy}
              />
              <Row
                icon="shield-check"
                label="privacy"
                hint="receipts, last seen, discovery"
                onPress={() => router.push('/security')}
              />
            </View>
          </>
        )}

        {/* ---- Appearance ---- */}
        {appearanceVisible ? (
          <>
            <SectionHeading title="Appearance" />
            <View style={styles.group}>
              {matches('theme appearance dark light color scheme') ? (
                <Row
                  icon={theme.name === 'dark' ? 'moon' : 'sun'}
                  label="theme"
                  hint={`${controls.colorScheme} · prefers ${controls.preference}`}
                  onPress={controls.toggleScheme}
                />
              ) : null}
              {matches('theme system appearance follow') ? (
                <Row
                  icon="sun"
                  label="follow the system theme"
                  hint={controls.preference === 'system' ? 'on' : 'off'}
                  onPress={() => controls.setPreference(controls.preference === 'system' ? 'dark' : 'system')}
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Notifications ---- */}
        {notificationsVisible ? (
          <>
            <SectionHeading title="Notifications" />
            <View style={styles.group}>
              {matches('notifications system permission push alerts bell') ? (
                <Row
                  icon="bell"
                  label="system permission"
                  value={notifStatus}
                  onPress={() => void enableNotifications()}
                  disabled={busy}
                />
              ) : null}
              {matches('notifications feed event log') ? (
                <Row
                  icon="bell"
                  label="notification feed"
                  hint="opens the real event log"
                  onPress={() => router.push('/notifications')}
                />
              ) : null}
              {matches('notifications call channel android ios') ? (
                <Row
                  icon="bell"
                  label="call channel"
                  hint={Platform.OS === 'android' ? 'created at launch' : 'handled by iOS'}
                  onPress={configureNotifications}
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Audio ---- */}
        {audioVisible ? (
          <>
            <SectionHeading title="Audio" />
            <View style={styles.group}>
              {matches('audio silent mode play alerts sound') ? (
                <Row
                  icon="volume"
                  label="play alerts in silent mode"
                  value={silentMode ? 'on' : 'off'}
                  onPress={() => void setMode(!silentMode)}
                  disabled={busy}
                />
              ) : null}
              {matches('audio recording quality microphone') ? (
                <Row
                  icon="volume"
                  label="recording quality"
                  value="44.1 kHz stereo AAC"
                  onPress={() => setNotice('Recording quality is fixed in this build; it is not a setting you can change yet.')}
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Privacy & security ---- */}
        {privacyVisible ? (
          <>
            <SectionHeading title="Privacy & security" />
            <View style={styles.group}>
              {matches('privacy settings receipts last seen discovery security') ? (
                <Row
                  icon="shield-check"
                  label="privacy settings"
                  hint="read receipts, last seen, discovery"
                  onPress={() => router.push('/security')}
                />
              ) : null}
              {matches('privacy devices sessions security') ? (
                <Row icon="widget" label="devices and sessions" onPress={() => router.push('/security')} />
              ) : null}
              {matches('privacy blocked list security') ? (
                <Row icon="close" label="blocked list" onPress={() => router.push('/security')} />
              ) : null}
              {matches('privacy transcription security') ? (
                <Row
                  icon="settings"
                  label="transcription"
                  value={stateOf('FEATURE_TRANSCRIPTION')}
                  onPress={() =>
                    setNotice('Transcription is not available yet. Rollout state for FEATURE_TRANSCRIPTION is off.')
                  }
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Permissions ---- */}
        {permissionsVisible ? (
          <>
            <SectionHeading title="Permissions" />
            <View style={styles.group}>
              {matches('permissions microphone mic') ? (
                <Row icon="mic" label="microphone" value={micStatus} onPress={() => void load()} />
              ) : null}
              {matches('permissions camera qr trust check scan') ? (
                <Row icon="qr" label="camera (QR Trust Check)" value={cameraStatus} onPress={() => router.push('/scan')} />
              ) : null}
              {matches('permissions notifications push bell') ? (
                <Row
                  icon="bell"
                  label="notifications"
                  value={notifStatus}
                  onPress={() => void enableNotifications()}
                  disabled={busy}
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Storage ---- */}
        {storageVisible ? (
          <>
            <SectionHeading title="Storage" />
            <View style={styles.group}>
              <Row
                icon="download"
                label="queued drops"
                value={pending === null ? 'unavailable' : String(pending)}
                hint="tap to retry the outbox now"
                onPress={() => void retryOutbox()}
                disabled={busy}
              />
            </View>
          </>
        ) : null}

        {/* ---- About ---- */}
        {aboutVisible ? (
          <>
            <SectionHeading title="About" />
            <View style={styles.group}>
              {matches('about version app build') ? (
                <Row
                  icon="key"
                  label="version"
                  value={`${Constants.expoConfig?.version ?? 'unknown'} (${Constants.expoConfig?.slug ?? 'hushh'})`}
                />
              ) : null}
              {matches('about encryption crypto security keys') ? (
                <Row
                  icon="key"
                  label="encryption"
                  hint="XChaCha20-Poly1305 via @hushh/crypto"
                  onPress={() =>
                    setNotice('Audio is encrypted on this device before upload; the server only ever stores ciphertext.')
                  }
                />
              ) : null}
              {matches('about rollout overrides feature flags config') ? (
                <Row
                  icon="bolt"
                  label="rollout overrides"
                  hint="local-first; a remote response can only demote"
                  onPress={() =>
                    setNotice('Feature flags are read locally first; a remote response can only turn a feature off.')
                  }
                />
              ) : null}
            </View>
          </>
        ) : null}

        {/* ---- Account ---- */}
        {accountVisible ? (
          <>
            <SectionHeading title="Account" />
            <View style={styles.group}>
              {matches('account delete danger') ? (
                <Row
                  icon="trash"
                  iconTone="danger"
                  label="delete account"
                  tone="danger"
                  hint="requires typing the confirmation phrase"
                  onPress={() => router.push('/security')}
                />
              ) : null}
              {matches('sign out account log out') ? (
                <Row
                  icon="close"
                  iconTone="danger"
                  label="sign out"
                  tone="danger"
                  onPress={() => router.replace('/(onboarding)/welcome')}
                />
              ) : null}
            </View>
          </>
        ) : null}

        {needle && !anyVisible ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
            No settings match “{query.trim()}”.
          </Text>
        ) : null}

        {matches('check network state online describe') ? (
        <View style={styles.footer}>
          <Pill
            label="check network state"
            tone="neutral"
            accessibilityLabel="check network state"
            onPress={() => {
              void describeNetwork().then(setNotice);
            }}
          />
        </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 12, flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  search: { borderWidth: 1, minHeight: 48 },
  backButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  group: { gap: 8 },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  footer: { paddingTop: 20, alignItems: 'center' },
});