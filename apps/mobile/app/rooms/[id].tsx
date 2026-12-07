/**
 * Room detail: membership, invite, join/leave and the room's Drops. Group
 * end-to-end encryption is not implemented, so the room's own `encryptionReady`
 * flag is surfaced rather than implied.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { BottomSheet, EmptyState, ErrorState, EncryptedBadge, formatDuration } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, routeParam, useResource } from '../_layout';
import { getRoom, inviteToRoom, joinRoom, leaveRoom, listRoomMembers } from '~/services/rooms';
import { listMessages } from '~/services/messages';
import { listContacts } from '~/services/contacts';
import { getMe } from '~/services/auth';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from '../_layout';
import type { Room } from '@hushh/contracts';

export default function RoomRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams();
  const roomId = routeParam(params.id);

  const room = useResource<Room>(['room', roomId], () => getRoom(roomId));
  const members = useResource(['room', roomId, 'members'], () => listRoomMembers(roomId));
  const drops = useResource(['room', roomId, 'drops'], () => listMessages({ roomId, limit: 100 }));
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = useMemo(() => drops.data?.items ?? [], [drops.data]);
  const isMember = useMemo(
    () => (members.data ?? []).some((member) => member.userId === me.data?.id),
    [members.data, me.data],
  );
  const invitable = useMemo(
    () =>
      (contacts.data ?? []).filter(
        (contact) => !contact.isBlocked && !(members.data ?? []).some((member) => member.userId === contact.userId),
      ),
    [contacts.data, members.data],
  );

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      room.reload();
      members.reload();
      drops.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const header = room.data ? (
    <View style={styles.header}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary }}
      >
        {room.data.name}
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        {room.data.memberCount}/{room.data.maxMembers} members ·{' '}
        {room.data.encryptionReady ? 'group encryption ready' : 'group encryption not enabled'}
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        rollout state: {stateOf('FEATURE_PRIVATE_ROOMS')} · FEATURE_GROUP_CALLS stays disabled
      </Text>
    </View>
  ) : null;

  if (room.loading || members.loading || drops.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  if (room.offline || members.offline || drops.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState offline message="You are offline. This room cannot be loaded." onRetry={() => {
          room.reload();
          members.reload();
          drops.reload();
        }} />
      </View>
    );
  }

  if (room.error || !room.data) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <ErrorState message={room.error ?? 'This room is not available.'} onRetry={room.reload} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={() => router.back()} style={styles.back}>
        <View style={[styles.backChevron, { borderColor: theme.colors.textSecondary }]} />
      </Pressable>

      {header}
      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="invite a contact to this room"
          onPress={() => {
            if (stateOf('FEATURE_PRIVATE_ROOMS') === 'disabled') {
              setNotice(unavailableMessage('FEATURE_PRIVATE_ROOMS', 'Room invites'));
              return;
            }
            setInviting(true);
          }}
          style={[styles.primary, { backgroundColor: theme.colors.accent }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.background }}>
            invite
          </Text>
        </Pressable>
        {isMember ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="leave this room"
            disabled={busy}
            onPress={() => void run(() => leaveRoom(roomId))}
            style={[styles.secondary, { borderColor: theme.colors.danger }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.danger }}>
              leave
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="join this room"
            disabled={busy}
            onPress={() => void run(() => joinRoom(roomId))}
            style={[styles.secondary, { borderColor: theme.colors.accent }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.accent }}>
              join
            </Text>
          </Pressable>
        )}
      </View>

      <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
        members
      </Text>
      {(members.data ?? []).length === 0 ? (
        <EmptyState title="no members loaded" message="Membership could not be read for this room." />
      ) : (
        (members.data ?? []).map((member) => (
          <View
            key={`${member.roomId}-${member.userId}`}
            style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <View style={styles.rowText}>
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                {member.displayName} · {member.role}
              </Text>
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {member.identityFingerprint}
              </Text>
            </View>
            <EncryptedBadge verified={member.verified} />
          </View>
        ))
      )}

      <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.colors.textPrimary }}>
        room drops
      </Text>
      {list.length === 0 ? (
        <EmptyState
          title="no room drops"
          message="Nothing has been dropped into this room yet."
          actionLabel="open home"
          onAction={() => router.push('/(main)/home')}
        />
      ) : (
        list.map((message) => (
          <View
            key={message.id}
            style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
          >
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary, flex: 1 }}>
              {new Date(message.createdAt).toLocaleString()} · {message.kind}
              {message.readAt ? ' · read' : ''}
              {message.expiresAt ? ' · expires' : ''}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textPrimary }}>
              {formatDuration(message.durationMs)}
            </Text>
          </View>
        ))
      )}

      <BottomSheet visible={inviting} title="invite to this room" onClose={() => setInviting(false)}>
        {invitable.length === 0 ? (
          <Text allowFontScaling style={{ ...theme.typography.body, color: theme.colors.textSecondary }}>
            Everyone in your circle is already a member.
          </Text>
        ) : (
          invitable.map((contact) => (
            <Pressable
              key={contact.id}
              accessibilityRole="button"
              accessibilityLabel={`invite ${contact.displayName}`}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await inviteToRoom(roomId, contact.userId);
                  setInviting(false);
                })
              }
              style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
            >
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                {contact.displayName}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                invite
              </Text>
            </Pressable>
          ))
        )}
        {busy ? (
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            sending invite…
          </Text>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 10 },
  back: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, alignSelf: 'flex-start' },
  backChevron: { width: 10, height: 10, borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }] },
  header: { gap: 4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primary: { flex: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondary: { borderWidth: 1, borderRadius: 999, minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
  rowText: { flex: 1, gap: 2 },
});