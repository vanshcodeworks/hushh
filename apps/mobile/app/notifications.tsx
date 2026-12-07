/**
 * Notifications: the live realtime event feed plus the real push permission and
 * device registration. The feed never shows Drop content — only the event type,
 * the timestamp and the opaque ids, which is all the transport carries.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { RealtimeEvent } from '@hushh/contracts';
import { EmptyState, ErrorState, PermissionScreen } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from './_layout';
import { realtime, type RealtimeStatus } from '~/services/realtime';
import { parsePushPayload, registerPushToken, requestPushPermission } from '~/services/notifications';
import { listDevices } from '~/services/devices';
import { errorMessage } from '~/services/api-client';

const MAX_EVENTS = 100;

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

export default function NotificationsRoute(): React.ReactElement {
  const theme = useTheme();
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

  const refreshRegistration = async (): Promise<void> => {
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
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        notifications
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        realtime: {status} · push: {granted === null ? 'checking…' : granted ? 'allowed' : 'not allowed'}
      </Text>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {granted === false ? (
        <PermissionScreen
          kind="notifications"
          onRequest={() => {
            void register();
          }}
          onSkip={() => setNotice('HUSHH still works; you will not be told when something arrives.')}
        />
      ) : null}

      {devices.loading ? <LoadingBlock rows={2} /> : null}
      {!devices.loading && devices.error ? <ErrorState message={devices.error} onRetry={devices.reload} /> : null}

      {sorted.length === 0 ? (
        <EmptyState
          title="nothing has arrived yet"
          message="Events appear here as the authenticated socket delivers them. Push notifications only ever say that something arrived — never what it contains."
          actionLabel="open home"
          onAction={() => router.push('/(main)/home')}
        />
      ) : (
        sorted.map((event) => (
          <View
            key={event.eventId}
            style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
              {describeEvent(event)}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
              {new Date(event.at).toLocaleTimeString()}
            </Text>
          </View>
        ))
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="refresh the push registration for this device"
        disabled={busy}
        onPress={() => void refreshRegistration()}
        style={[styles.action, { borderColor: theme.colors.border }]}
      >
        <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
          refresh push registration
        </Text>
      </Pressable>

      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        {devices.data?.length ?? 0} device{(devices.data?.length ?? 0) === 1 ? '' : 's'} registered · a parsed push
        payload would look like: {JSON.stringify(parsePushPayload({ title: 'HUSHH', body: 'You have a new private Drop.', data: { kind: 'drop', opaqueId: '00000000-0000-4000-8000-000000000000' } }) ?? 'null')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
  action: { borderWidth: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
});