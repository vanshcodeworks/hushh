/**
 * Notifications: the live realtime event feed plus the real push permission and
 * device registration. The feed never shows Drop content — only the event type,
 * the timestamp and the opaque ids, which is all the transport carries.
 *
 * Visual system: "Tactile Bento" — see docs/design/stitch/hushh_design_system.md.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import type { RealtimeEvent } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { useResource } from './_layout';
import { realtime, type RealtimeStatus } from '~/services/realtime';
import { registerPushToken, requestPushPermission, parsePushPayload } from '~/services/notifications';
import { listDevices } from '~/services/devices';
import { errorMessage } from '~/services/api-client';

/* ------------------------------------------------------------------ *
 * Tactile Bento primitives
 * ------------------------------------------------------------------ */

const MAX_EVENTS = 100;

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
  style,
  children,
  haptic = 'light',
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  haptic?: 'light' | 'selection' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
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
  leading,
  minHeight = 48,
  flex = false,
}: {
  label: string;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  leading?: IconName;
  minHeight?: number;
  flex?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  const body = (
    <>
      {leading ? <Icon name={leading} color={colors.foreground} size={18} /> : null}
      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: colors.foreground }}>
        {label}
      </Text>
    </>
  );
  const style: StyleProp<ViewStyle> = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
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

function IconCircle({
  icon,
  label,
  tone = 'neutral',
  onPress,
}: {
  icon: IconName;
  label: string;
  tone?: Tone;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  return (
    <Tappable
      label={label}
      onPress={onPress}
      style={{
        width: 40,
        height: 40,
        borderRadius: theme.radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} color={colors.foreground} size={20} />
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

function Skeleton({ height = 72 }: { height?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="loading"
      style={{
        height,
        borderRadius: theme.radius.xl,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceElevated,
      }}
    />
  );
}

function StateCard({
  title,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  tone?: 'neutral' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const border = tone === 'error' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius['2xl'],
        padding: theme.spacing.xl,
        gap: theme.spacing.sm,
        alignItems: 'center',
      }}
    >
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography['title-md'], color: theme.colors.onSurface, textAlign: 'center' }}
      >
        {title}
      </Text>
      <Text
        allowFontScaling
        style={{
          ...theme.typography['body-md'],
          color: theme.colors.onSurfaceVariant,
          textAlign: 'center',
          maxWidth: 320,
        }}
      >
        {message}
      </Text>
      {actionLabel && onAction ? <Pill label={actionLabel} tone="primary" onPress={onAction} /> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Event vocabulary — opaque ids only, never content
 * ------------------------------------------------------------------ */

/** The opaque ids a RealtimeEvent may carry; never content, never names. */
function describeEvent(event: RealtimeEvent): string {
  switch (event.type) {
    case 'call.incoming':
      return `incoming call ${event.callId}`;
    case 'call.accepted':
      return `call ${event.callId} accepted`;
    case 'call.rejected':
      return `call ${event.callId} rejected (${event.reason})`;
    case 'call.ended':
      return `call ${event.callId} ended (${event.reason})`;
    case 'call.offer':
    case 'call.answer':
    case 'call.ice_candidate':
    case 'call.reconnect':
      return `${event.type} for call ${event.callId}`;
    case 'drop.sent':
      return `drop ${event.messageId} arrived`;
    case 'drop.delivered':
    case 'drop.read':
    case 'drop.played':
    case 'drop.expired':
      return `receipt for drop ${event.messageId}`;
    case 'contact.requested':
    case 'contact.accepted':
    case 'contact.rejected':
    case 'contact.blocked':
    case 'contact.unblocked':
      return `circle change ${event.type}`;
    case 'identity.changed':
      return `identity changed for device ${event.deviceId}`;
    case 'presence.updated':
      return `presence update for user ${event.userId}`;
    case 'capsule.scheduled':
    case 'capsule.delivered':
    case 'capsule.cancelled':
      return `capsule ${event.capsuleId} ${event.type.replace('capsule.', '')}`;
    case 'room.invited':
    case 'room.joined':
    case 'room.left':
    case 'room.removed':
      return `room ${event.roomId} ${event.type.replace('room.', '')}`;
    case 'device.revoked':
      return `device ${event.deviceId} revoked`;
    case 'wave.posted':
      return `wave ${event.waveId} posted`;
    default:
      return 'unknown event';
  }
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function NotificationsRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const devices = useResource(['devices'], listDevices);

  const [events, setEvents] = useState<RealtimeEvent[]>([]);
  const [status, setStatus] = useState<RealtimeStatus>(() => realtime.getStatus());
  const [granted, setGranted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribeEvents = realtime.subscribe((event) =>
      setEvents((current) => [event, ...current].slice(0, MAX_EVENTS)),
    );
    const unsubscribeStatus = realtime.subscribeStatus(setStatus);
    void requestPushPermission().then(setGranted).catch(() => setGranted(false));
    return () => {
      unsubscribeEvents();
      unsubscribeStatus();
    };
  }, []);

  const register = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const token = await registerPushToken();
      setGranted(true);
      setNotice(`push device registered (token ending ${token.slice(-4)})`);
      devices.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const sorted = useMemo(() => events, [events]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <IconCircle icon="chevron-left" label="back" tone="neutral" onPress={() => router.back()} />
        <Text
          allowFontScaling
          accessibilityRole="header"
          style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1 }}
        >
          Notifications
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <View style={styles.statusRow}>
          <View
            style={[
              styles.statusPill,
              {
                borderColor: theme.colors.outlineVariant,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.full,
                gap: theme.spacing.sm,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
              },
            ]}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: theme.radius.full,
                backgroundColor: status === 'connected' ? theme.colors.success : theme.colors.onSurfaceVariant,
              }}
            />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              realtime {status}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                borderColor: theme.colors.outlineVariant,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.full,
                gap: theme.spacing.sm,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
              },
            ]}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: theme.radius.full,
                backgroundColor: granted ? theme.colors.success : theme.colors.onSurfaceVariant,
              }}
            />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              push {granted === null ? 'checking…' : granted ? 'allowed' : 'not allowed'}
            </Text>
          </View>
        </View>

        <Banner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

        {granted === false ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
            }}
          >
            <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
              push is off
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              HUSSH works without push: you just are not told when something arrives while the app is closed.
            </Text>
            <Pill
              label="enable push"
              tone="primary"
              leading="bell"
              accessibilityLabel="enable push notifications"
              disabled={busy}
              onPress={() => void register()}
            />
            <Pill
              label="not now"
              accessibilityLabel="continue without push notifications"
              onPress={() => setNotice('HUSSH still works; you will not be told when something arrives.')}
            />
          </View>
        ) : null}

        {devices.loading ? <Skeleton height={56} /> : null}
        {!devices.loading && devices.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Registered devices cannot be listed right now."
            actionLabel="retry"
            onAction={devices.reload}
          />
        ) : null}
        {!devices.loading && !devices.offline && devices.error ? (
          <StateCard tone="error" title="devices unavailable" message={devices.error} actionLabel="retry" onAction={devices.reload} />
        ) : null}

        {sorted.length === 0 ? (
          <StateCard
            title="nothing has arrived yet"
            message="Events appear here as the authenticated socket delivers them. Push notifications only ever say that something arrived — never what it contains."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {sorted.map((event) => (
              <View
                key={event.eventId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.md,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.xl,
                  paddingVertical: theme.spacing.md,
                  paddingHorizontal: theme.spacing.lg,
                  minHeight: 60,
                }}
              >
                <Icon name="bell" color={theme.colors.secondary} size={18} />
                <Text
                  allowFontScaling
                  numberOfLines={2}
                  style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface, flex: 1 }}
                >
                  {describeEvent(event)}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  {new Date(event.at).toLocaleTimeString()}
                </Text>
              </View>
            ))}
          </View>
        )}

        <Pill
          label="refresh push registration"
          accessibilityLabel="refresh the push registration for this device"
          disabled={busy}
          onPress={() => void register()}
        />

        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {devices.data?.length ?? 0} device{(devices.data?.length ?? 0) === 1 ? '' : 's'} registered · a parsed push
          payload would look like:{' '}
          {JSON.stringify(
            parsePushPayload({
              title: 'HUSSH',
              body: 'You have a new private Drop.',
              data: { kind: 'drop', opaqueId: '00000000-0000-4000-8000-000000000000' },
            }) ?? 'null',
          )}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40, gap: 16, flexGrow: 1 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});