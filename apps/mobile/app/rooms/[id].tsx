/**
 * Room detail: membership, invite, join/leave and the room's Drops. Group
 * end-to-end encryption is not implemented, so the room's own `encryptionReady`
 * flag is surfaced rather than implied, and nothing on this screen draws live
 * group audio (`FEATURE_GROUP_CALLS` stays disabled).
 *
 * Same Tactile Bento language as the list: a 28px bento card with the
 * participant grid and full-width pills, 24px rows for members and Drops, and
 * an invite sheet.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stateOf } from '@hushh/config';
import { useTheme } from '~/theme';
import { radius, spacing, touch } from '~/theme/tokens';
import { fireHaptic, Icon } from '~/design';
import { LoadingBlock, NoticeBanner, routeParam, useResource } from '../_layout';
import { getRoom, inviteToRoom, joinRoom, leaveRoom, listRoomMembers } from '~/services/rooms';
import { listMessages, pinMessage, sendReceipt } from '~/services/messages';
import { RecordingIndicator, VoiceButton } from '~/components';
import {
  VOICEMAIL_MAX_MS,
  VOICEMAIL_MIN_MS,
  sendVoiceMessage,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import { listContacts } from '~/services/contacts';
import { getMe } from '~/services/auth';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from '../_layout';
import type { Message, Room, RoomMember } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local chrome
 * ------------------------------------------------------------------ */

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

type MarkName = 'arrow-back' | 'check' | 'lock' | 'plus' | 'shield-check' | 'user' | 'wave';

function Mark({ name, size = 24, color }: { name: MarkName; size?: number; color: string }): React.ReactElement {
  switch (name) {
    case 'arrow-back':
      return <Icon name="chevron-left" color={color} size={size} strokeWidth={1.9} />;
    case 'check':
      return <Icon name="check" color={color} size={size} strokeWidth={2.1} />;
    case 'lock':
      return <Icon name="lock" color={color} size={size} strokeWidth={1.9} />;
    case 'plus':
      return <Icon name="plus" color={color} size={size} strokeWidth={2} />;
    case 'shield-check':
      return <Icon name="shield-check" color={color} size={size} strokeWidth={1.9} />;
    case 'user':
      return <Icon name="user" color={color} size={size} strokeWidth={1.9} />;
    case 'wave':
      return <Icon name="wave" color={color} size={size} strokeWidth={2} />;
    default:
      return <View style={{ width: size, height: size }} />;
  }
}

/** 100ms tap-feedback scale with the design-system curve. */
function PressableScale({
  children,
  onPress,
  disabled = false,
  label,
  hint,
  selected,
  haptic = 'light',
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
  selected?: boolean;
  haptic?: 'light' | 'medium' | 'none';
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  const theme = useTheme();
  const scale = useRef(new Animated.Value(1)).current;

  const animate = (to: number): void => {
    Animated.timing(scale, {
      toValue: to,
      duration: theme.motion.tapFeedback.duration,
      easing: Easing.bezier(
        theme.motion.tapFeedback.easing[0],
        theme.motion.tapFeedback.easing[1],
        theme.motion.tapFeedback.easing[2],
        theme.motion.tapFeedback.easing[3],
      ),
      useNativeDriver: true,
    }).start();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPressIn={() => {
        if (!disabled) animate(theme.tapScale);
      }}
      onPressOut={() => animate(1)}
      onPress={() => {
        if (disabled) return;
        if (haptic !== 'none') fireHaptic(haptic);
        onPress();
      }}
    >
      <Animated.View style={[{ transform: [{ scale }] }, style]}>{children}</Animated.View>
    </Pressable>
  );
}

function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: theme.colors.surface,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.radius['2xl'],
          padding: theme.spacing.xl,
          gap: theme.spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

function NoticeCard({
  tone,
  title,
  message,
  actionLabel,
  onAction,
}: {
  tone: 'offline' | 'error' | 'empty';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const color = tone === 'error' ? theme.colors.error : theme.colors.onSurfaceVariant;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      style={{
        backgroundColor: theme.colors.surface,
        borderWidth: 1,
        borderColor: tone === 'error' ? theme.colors.error : theme.colors.outlineVariant,
        borderRadius: theme.radius.xl,
        padding: theme.spacing.xl,
        gap: theme.spacing.sm,
        alignItems: 'center',
      }}
    >
      <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['title-md'], color, textAlign: 'center' }}>
        {title}
      </Text>
      <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
        {message}
      </Text>
      {actionLabel && onAction ? (
        <PressableScale
          label={actionLabel}
          onPress={onAction}
          style={{
            marginTop: theme.spacing.sm,
            minHeight: theme.touch.minTarget,
            paddingHorizontal: theme.spacing.xl,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
            {actionLabel}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

function Avatar({
  displayName,
  size = 64,
  ring = 'quiet',
}: {
  displayName: string;
  size?: number;
  ring?: 'quiet' | 'owner';
}): React.ReactElement {
  const theme = useTheme();
  const initial = displayName.trim()[0]?.toUpperCase() ?? '?';
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={displayName}
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        borderWidth: ring === 'owner' ? 4 : 2,
        borderColor: ring === 'owner' ? theme.colors.primary : theme.colors.outlineVariant,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceElevated,
      }}
    >
      <Text
        allowFontScaling
        style={{
          ...theme.typography['label-lg'],
          fontSize: Math.round(size / 2.6),
          color: theme.colors.onSurfaceElevated,
        }}
      >
        {initial}
      </Text>
    </View>
  );
}

/** Static amplitude row; Drops are encrypted until they are played. */
function AmplitudeBars({ values, color }: { values: readonly number[]; color: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="waveform"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 24 }}
    >
      {Array.from({ length: 24 }, (_unused, index) => {
        const level = values.length > 0 ? Math.max(0.16, Math.min(1, values[index % values.length] ?? 0.2)) : 0.4;
        return (
          <View
            key={`amp-${index}`}
            style={{
              width: 3,
              height: Math.round(4 + level * 20),
              borderRadius: theme.radius.full,
              backgroundColor: color,
              opacity: 0.75,
            }}
          />
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function RoomRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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
  /** Drop being replied to (its id rides `replyToId` on the queued room_drop). */
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [dropBusyId, setDropBusyId] = useState<string | null>(null);
  const [sendBusy, setSendBusy] = useState(false);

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
  const firstName = (value: string): string => value.trim().split(/\s+/)[0] ?? value;

  const memberName = useCallback(
    (userId: string): string => {
      if (userId === me.data?.id) return 'you';
      const member = (members.data ?? []).find((m) => m.userId === userId);
      if (member) return firstName(member.displayName);
      const contact = (contacts.data ?? []).find((c) => c.userId === userId);
      return contact ? firstName(contact.displayName) : 'someone';
    },
    [contacts.data, me.data, members.data],
  );

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      setSendBusy(true);
      setNotice(null);
      try {
        const outcome = await sendVoiceMessage(recording, {
          kind: 'room_drop',
          roomId,
          replyToId: replyTarget?.id,
        });
        setNotice(
          outcome.queued
            ? `Room Drop queued on this device — ${outcome.label}.`
            : `Room Drop ${outcome.label.toLowerCase()}${replyTarget ? ` as a reply to ${memberName(replyTarget.senderId)}` : ''}.`,
        );
        setReplyTarget(null);
        drops.reload();
      } catch (cause) {
        setNotice(errorMessage(cause));
      } finally {
        setSendBusy(false);
      }
    },
    [drops, memberName, replyTarget, roomId],
  );

  // Same capture/encrypt path as every other voice variant; recipients are
  // the other members at send time (fails loudly if one has no device).
  const recorder = useVoiceRecorder({
    recipientIds: () =>
      (members.data ?? []).filter((m) => m.userId !== me.data?.id).map((m) => m.userId),
    flag: 'FEATURE_VOICE_DROPS',
    featureName: 'Room Drops',
    minMs: VOICEMAIL_MIN_MS,
    maxMs: VOICEMAIL_MAX_MS,
    label: 'A room Drop',
    onCaptured,
  });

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

  /** Per-member listened/delivered state from the server receipts array. */
  const receiptSummary = (message: Message): string => {
    if (!message.roomId) {
      return message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'awaiting delivery';
    }
    const others = (members.data ?? []).filter((m) => m.userId !== message.senderId);
    if (others.length === 0) return 'no other members yet';
    const typesByUser = new Map<string, Set<string>>();
    for (const receipt of message.receipts ?? []) {
      const set = typesByUser.get(receipt.userId) ?? new Set<string>();
      set.add(receipt.type);
      typesByUser.set(receipt.userId, set);
    }
    const listened: string[] = [];
    const delivered: string[] = [];
    const waiting: string[] = [];
    for (const member of others) {
      const types = typesByUser.get(member.userId);
      const name = memberName(member.userId);
      if (types?.has('read') || types?.has('played')) listened.push(name);
      else if (types?.has('delivered')) delivered.push(name);
      else waiting.push(name);
    }
    const parts: string[] = [];
    if (listened.length) parts.push(`listened: ${listened.join(', ')}`);
    if (delivered.length) parts.push(`delivered: ${delivered.join(', ')}`);
    if (waiting.length) parts.push(`waiting: ${waiting.join(', ')}`);
    return parts.join(' · ') || 'awaiting delivery';
  };

  const runDropAction = async (messageId: string, action: () => Promise<unknown>): Promise<void> => {
    setDropBusyId(messageId);
    setNotice(null);
    try {
      await action();
      drops.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setDropBusyId(null);
    }
  };

  const renderDrop = (message: Message): React.ReactElement => {
    const mineId = me.data?.id;
    const pinned = Boolean(message.pinnedAt);
    const iListened = (message.receipts ?? []).some(
      (r) => r.userId === mineId && (r.type === 'read' || r.type === 'played'),
    );
    const canMarkListened = Boolean(mineId) && message.senderId !== mineId && !iListened;
    const isReplyTarget = replyTarget?.id === message.id;
    const dropBusy = dropBusyId === message.id;
    const pill = (label: string, onPress: () => void, opts: { disabled?: boolean; selected?: boolean } = {}) => (
      <PressableScale
        label={label}
        disabled={dropBusy || opts.disabled}
        onPress={onPress}
        haptic="light"
        selected={opts.selected}
        style={{
          minHeight: touch.minTarget,
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.radius.full,
          borderWidth: 1,
          borderColor: opts.selected ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: opts.selected ? theme.colors.surfaceElevated : theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: dropBusy ? 0.5 : 1,
        }}
      >
        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
          {label}
        </Text>
      </PressableScale>
    );

    return (
      <View
        key={message.id}
        style={[
          styles.row,
          {
            backgroundColor: theme.colors.surface,
            borderColor: pinned ? theme.colors.primary : theme.colors.outlineVariant,
          },
        ]}
      >
        <AmplitudeBars values={message.waveform} color={theme.colors.secondary} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}>
            {memberName(message.senderId)} · {new Date(message.createdAt).toLocaleTimeString()} · {message.kind}
            {message.replyToId ? ' · reply' : ''}
            {pinned ? ' · pinned' : ''}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            {receiptSummary(message)}
            {message.expiresAt ? ` · expires ${new Date(message.expiresAt).toLocaleTimeString()}` : ''}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, marginTop: theme.spacing.xs }}>
            {pill(pinned ? 'Unpin' : 'Pin', () => {
              void runDropAction(message.id, () => pinMessage(message.id, !pinned));
            }, { selected: pinned })}
            {pill(isReplyTarget ? 'Replying…' : 'Reply', () => {
              setReplyTarget(isReplyTarget ? null : message);
              setNotice(null);
            }, { selected: isReplyTarget })}
            {canMarkListened
              ? pill('Mark listened', () => {
                  void runDropAction(message.id, () =>
                    sendReceipt(message.id, { type: 'read', at: new Date().toISOString() }),
                  );
                })
              : null}
          </View>
        </View>
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurface, fontVariant: ['tabular-nums'] }}>
          {formatDuration(message.durationMs)}
        </Text>
      </View>
    );
  };

  if (room.loading || members.loading || drops.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  if (room.offline || members.offline || drops.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <NoticeCard
          tone="offline"
          title="offline"
          message="You are offline, so this room cannot be loaded. Drops already stored on this device stay readable."
          actionLabel="retry"
          onAction={() => {
            room.reload();
            members.reload();
            drops.reload();
          }}
        />
      </View>
    );
  }

  if (room.error || !room.data) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <NoticeCard
          tone="error"
          title="this room is not available"
          message={room.error ?? 'The room could not be read from the server.'}
          actionLabel="retry"
          onAction={room.reload}
        />
      </View>
    );
  }

  const current = room.data;
  const participants: readonly RoomMember[] = (members.data ?? []).slice(0, 6);

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + theme.spacing.section }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="back to rooms"
          onPress={() => router.back()}
          style={{
            width: 40,
            height: 40,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Mark name="arrow-back" size={20} color={theme.colors.onSurface} />
        </Pressable>
        <Text allowFontScaling accessibilityRole="header" numberOfLines={1} style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1, textAlign: 'center' }}>
          {current.name}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <Card>
          <View style={styles.cardHeaderRow}>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'], flex: 1 }}>
              {current.memberCount}/{current.maxMembers} members ·{' '}
              {current.encryptionReady ? 'encryption ready' : 'group encryption not enabled'}
            </Text>
            <View style={{ paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs, borderRadius: theme.radius.full, backgroundColor: theme.colors.surfaceElevated }}>
              <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary, fontVariant: ['tabular-nums'] }}>
                {current.memberCount}/{current.maxMembers}
              </Text>
            </View>
          </View>

          {participants.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              Membership for this room has not loaded. Nothing is shown as present here.
            </Text>
          ) : (
            <View style={styles.participantGrid}>
              {participants.map((member) => (
                <View key={`${member.roomId}-${member.userId}`} style={styles.participant}>
                  <Avatar displayName={member.displayName} size={64} ring={member.role === 'owner' ? 'owner' : 'quiet'} />
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
                    {member.userId === me.data?.id ? 'You' : firstName(member.displayName)}
                  </Text>
                  <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                    {member.role === 'owner' ? 'owner' : 'member'}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            No live audio in rooms yet — group calls stay disabled (FEATURE_GROUP_CALLS: {stateOf('FEATURE_GROUP_CALLS')}).
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm }}>
            <Mark
              name={current.encryptionReady ? 'shield-check' : 'lock'}
              size={18}
              color={current.encryptionReady ? theme.colors.success : theme.colors.onSurfaceVariant}
            />
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant, flex: 1 }}>
              {current.encryptionReady
                ? 'This room reports group encryption as ready. Drops stay encrypted to each member.'
                : 'Group end-to-end encryption is not enabled in this build, so a room is a shared list, not a shared key. Drops are encrypted to individual recipients.'}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
            <PressableScale
              label="invite a contact to this room"
              onPress={() => {
                if (stateOf('FEATURE_PRIVATE_ROOMS') === 'disabled') {
                  setNotice(unavailableMessage('FEATURE_PRIVATE_ROOMS', 'Room invites'));
                  return;
                }
                setNotice(null);
                setInviting(true);
              }}
              haptic="medium"
              style={[styles.widePill, { backgroundColor: theme.colors.primary }]}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
                Invite
              </Text>
            </PressableScale>
            {isMember ? (
              <PressableScale
                label="leave this room"
                disabled={busy}
                onPress={() => void run(() => leaveRoom(roomId))}
                haptic="medium"
                style={[styles.widePill, { backgroundColor: theme.colors.error }]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onError }}>
                  Leave
                </Text>
              </PressableScale>
            ) : (
              <PressableScale
                label="join this room"
                disabled={busy}
                onPress={() => void run(() => joinRoom(roomId))}
                haptic="medium"
                style={[styles.widePill, { backgroundColor: theme.colors.surfaceElevated }]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurfaceElevated }}>
                  Join
                </Text>
              </PressableScale>
            )}
          </View>

          <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />
          {busy ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              sending…
            </Text>
          ) : null}
        </Card>

        {/* ---- Members ---- */}
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          members
        </Text>
        {(members.data ?? []).length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no members loaded"
            message="Membership could not be read for this room, so nobody is listed here."
            actionLabel="retry"
            onAction={members.reload}
          />
        ) : (
          (members.data ?? []).map((member) => (
            <View
              key={`${member.roomId}-${member.userId}`}
              style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}
            >
              <Avatar displayName={member.displayName} size={40} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                  {member.userId === me.data?.id ? 'You' : member.displayName} · {member.role}
                </Text>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  {member.identityFingerprint.slice(0, 12)}…
                </Text>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.xs,
                  paddingHorizontal: theme.spacing.sm,
                  paddingVertical: theme.spacing.xs,
                  borderRadius: theme.radius.sm,
                  borderWidth: 1,
                  borderColor: member.verified ? theme.colors.success : theme.colors.outlineVariant,
                }}
              >
                <Mark
                  name={member.verified ? 'shield-check' : 'lock'}
                  size={14}
                  color={member.verified ? theme.colors.success : theme.colors.onSurfaceVariant}
                />
                <Text
                  allowFontScaling
                  style={{ ...theme.typography['label-sm'], color: member.verified ? theme.colors.success : theme.colors.onSurfaceVariant }}
                >
                  {member.verified ? 'verified' : 'private'}
                </Text>
              </View>
            </View>
          ))
        )}

        {/* ---- Pinned room Drops ---- */}
        {list.some((m) => m.pinnedAt) ? (
          <>
            <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
              pinned
            </Text>
            {list.filter((m) => m.pinnedAt).map(renderDrop)}
          </>
        ) : null}

        {/* ---- Room Drops ---- */}
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          room drops
        </Text>
        {list.length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no room drops"
            message="Nothing has been dropped into this room yet. Hold the record button below to send the first one."
          />
        ) : (
          list.map(renderDrop)
        )}

        {/* ---- Record / reply composer ---- */}
        {isMember ? (
          <Card>
            <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
              {replyTarget
                ? `Reply to ${memberName(replyTarget.senderId)}`
                : 'Drop to this room'}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              {replyTarget
                ? `Sent as a reply (replyToId) · ${new Date(replyTarget.createdAt).toLocaleTimeString()} · encrypted for each member`
                : 'Encrypted for each member · hold to record, release to send'}
            </Text>
            {replyTarget ? (
              <PressableScale
                label="cancel reply"
                onPress={() => setReplyTarget(null)}
                style={{
                  minHeight: touch.minTarget,
                  paddingHorizontal: theme.spacing.lg,
                  borderRadius: theme.radius.full,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                  alignItems: 'center',
                  justifyContent: 'center',
                  alignSelf: 'flex-start',
                }}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                  cancel reply
                </Text>
              </PressableScale>
            ) : null}
            <NoticeBanner text={recorder.notice ?? ''} tone="warn" />
            {recorder.micBlocked ? (
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.error }}>
                Microphone access is blocked in system settings; recording stays disabled until you change it there.
              </Text>
            ) : null}
            <RecordingIndicator
              visible={recorder.state !== 'idle'}
              durationMs={recorder.durationMs}
              levels={[...recorder.levels]}
            />
            <View style={{ alignItems: 'center' }}>
              <VoiceButton
                state={recorder.state}
                durationMs={recorder.durationMs}
                accessibilityLabel={replyTarget ? 'hold to record a reply to this room' : 'hold to record a Drop for this room'}
                onPressIn={() => {
                  void recorder.start();
                }}
                onPressOut={() => {
                  if (recorder.state === 'recording') void recorder.send();
                }}
                onLongPress={() => recorder.lock()}
                onCancel={() => recorder.cancel()}
              />
            </View>
            {sendBusy ? (
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                encrypting and queueing…
              </Text>
            ) : null}
          </Card>
        ) : (
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            Join this room to pin, reply and record Drops here.
          </Text>
        )}

        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
          Leaving a room keeps its Drops on the server until they expire. Rollout state for FEATURE_PRIVATE_ROOMS:{' '}
          {stateOf('FEATURE_PRIVATE_ROOMS')}.
        </Text>
      </ScrollView>

      {/* ---- Invite sheet ---- */}
      {inviting ? (
        <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', zIndex: 10 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="close the invite sheet"
            onPress={() => setInviting(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.onBackground, opacity: 0.4 }]}
          />
          <View
            accessibilityViewIsModal
            style={{
              backgroundColor: theme.colors.background,
              borderTopWidth: 1,
              borderColor: theme.colors.outlineVariant,
              borderTopLeftRadius: theme.radius['2xl'],
              borderTopRightRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
              maxHeight: '72%',
            }}
          >
            <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
              invite to this room
            </Text>
            <ScrollView contentContainerStyle={{ gap: theme.spacing.sm }}>
              {invitable.length === 0 ? (
                <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
                  Everyone in your circle is already a member. Invitations appear here for anyone who has not joined yet.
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
                        setNotice(`Invitation sent to ${contact.displayName}. They are not a member until they accept.`);
                      })
                    }
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: theme.spacing.md,
                      padding: theme.spacing.md,
                      borderRadius: theme.radius.lg,
                      borderWidth: 1,
                      borderColor: theme.colors.outlineVariant,
                      backgroundColor: theme.colors.surface,
                    }}
                  >
                    <Avatar displayName={contact.displayName} size={36} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                        {contact.displayName}
                      </Text>
                      <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                        @{contact.username}
                        {contact.verified ? ' · verified' : ''}
                        {contact.fingerprintChanged ? ' · identity changed' : ''}
                      </Text>
                    </View>
                    <Mark name="plus" size={18} color={theme.colors.primary} />
                  </Pressable>
                ))
              )}
            </ScrollView>
            {busy ? (
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                sending invite…
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.pageMargin,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  scroll: {
    paddingHorizontal: spacing.pageMargin,
    paddingTop: spacing.sm,
    paddingBottom: spacing['3xl'],
    gap: spacing.md,
    flexGrow: 1,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  participantGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.md,
    paddingVertical: spacing.md,
  },
  participant: { alignItems: 'center', gap: spacing.xs, minWidth: 64 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.md,
  },
  widePill: {
    flex: 1,
    minHeight: touch.minTarget + 4,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
  },
});