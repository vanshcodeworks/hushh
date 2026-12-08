/**
 * Rooms. The list, create, join and leave actions are real service calls. Group
 * end-to-end encryption is not implemented, so every room surfaces its own
 * `encryptionReady` flag instead of implying it is encrypted, and no live group
 * audio is drawn anywhere on this screen (`FEATURE_GROUP_CALLS` stays disabled).
 *
 * Visual treatment follows the Stitch "Tactile Bento" Private Rooms screen: a
 * featured room bento card with a three-up participant grid and two full-width
 * pills, then a "Your Rooms" list of 24px rows with a trailing chevron.
 */
import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stateOf } from '@hushh/config';
import { useTheme } from '~/theme';
import { radius, spacing, touch } from '~/theme/tokens';
import { fireHaptic, Icon } from '~/design';
import { LoadingBlock, NoticeBanner, unavailableMessage, useResource } from './_layout';
import { createRoom, joinRoom, leaveRoom, listRoomMembers, listRooms } from '~/services/rooms';
import { listContacts } from '~/services/contacts';
import { getMe } from '~/services/auth';
import { errorMessage } from '~/services/api-client';
import type { Room, RoomMember } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local chrome
 * ------------------------------------------------------------------ */

type MarkName = 'arrow-back' | 'check' | 'chevron-right' | 'lock' | 'plus' | 'shield-check' | 'users';

function Mark({ name, size = 24, color }: { name: MarkName; size?: number; color: string }): React.ReactElement {
  switch (name) {
    case 'arrow-back':
      return <Icon name="chevron-left" color={color} size={size} strokeWidth={1.9} />;
    case 'check':
      return <Icon name="check" color={color} size={size} strokeWidth={2.1} />;
    case 'chevron-right':
      return <Icon name="chevron-right" color={color} size={size} strokeWidth={1.9} />;
    case 'lock':
      return <Icon name="lock" color={color} size={size} strokeWidth={1.9} />;
    case 'plus':
      return <Icon name="plus" color={color} size={size} strokeWidth={2} />;
    case 'shield-check':
      return <Icon name="shield-check" color={color} size={size} strokeWidth={1.9} />;
    case 'users':
      return <Icon name="users" color={color} size={size} strokeWidth={1.9} />;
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

function Avatar({ displayName, size = 64, ring = 'quiet' }: { displayName: string; size?: number; ring?: 'quiet' | 'owner' }): React.ReactElement {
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
      <Text allowFontScaling style={{ ...theme.typography['title-lg'], color: theme.colors.onSurfaceElevated }}>
        {initial}
      </Text>
    </View>
  );
}

/** Create-room sheet: name, invitees, honest "invitees are not members yet". */
function CreateSheet({
  visible,
  name,
  contacts,
  selected,
  busy,
  onName,
  onToggle,
  onClose,
  onCreate,
}: {
  visible: boolean;
  name: string;
  contacts: readonly { id: string; userId: string; displayName: string }[];
  selected: readonly string[];
  busy: boolean;
  onName: (value: string) => void;
  onToggle: (userId: string) => void;
  onClose: () => void;
  onCreate: () => void;
}): React.ReactElement | null {
  const theme = useTheme();
  if (!visible) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', zIndex: 10 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="close the new room sheet"
        onPress={onClose}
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
          maxHeight: '85%',
        }}
      >
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          new room
        </Text>
        <TextInput
          accessibilityLabel="room name"
          placeholder="room name"
          placeholderTextColor={theme.colors.onSurfaceVariant}
          value={name}
          onChangeText={onName}
          style={{
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.lg,
            minHeight: touch.minTarget + 4,
            ...theme.typography['label-lg'],
            color: theme.colors.onSurface,
          }}
        />
        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
          Invite up to 7 contacts now; others can be invited later from the room. Invitees are not members until they
          accept.
        </Text>
        <ScrollView contentContainerStyle={{ gap: theme.spacing.sm }}>
          {contacts.map((contact) => {
            const active = selected.includes(contact.userId);
            return (
              <Pressable
                key={contact.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`invite ${contact.displayName}`}
                disabled={busy}
                onPress={() => onToggle(contact.userId)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.md,
                  padding: theme.spacing.md,
                  borderRadius: theme.radius.md,
                  borderWidth: 1,
                  borderColor: active ? theme.colors.primary : theme.colors.outlineVariant,
                  backgroundColor: active ? theme.colors.surfaceElevated : theme.colors.surface,
                }}
              >
                <Avatar displayName={contact.displayName} size={36} />
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface, flex: 1 }}>
                  {contact.displayName}
                </Text>
                {active ? <Mark name="check" size={18} color={theme.colors.primary} /> : <Mark name="plus" size={18} color={theme.colors.onSurfaceVariant} />}
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="create the room"
          disabled={busy}
          onPress={onCreate}
          style={{
            minHeight: touch.minTarget + 8,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: busy ? 0.45 : 1,
          }}
        >
          <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
            {busy ? 'creating…' : 'create'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function RoomsRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const rooms = useResource(['rooms'], listRooms);
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = useMemo(() => rooms.data ?? [], [rooms.data]);
  const selectable = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);

  const featured: Room | undefined = list[0];
  const featuredMembers = useResource<RoomMember[]>(
    ['room', featured?.id ?? '', 'members'],
    async () => (featured ? listRoomMembers(featured.id) : []),
  );
  const isMember = useMemo(
    () => (featuredMembers.data ?? []).some((member) => member.userId === me.data?.id),
    [featuredMembers.data, me.data],
  );
  const participants = useMemo(() => (featuredMembers.data ?? []).slice(0, 6), [featuredMembers.data]);

  const openCreate = (): void => {
    if (stateOf('FEATURE_PRIVATE_ROOMS') === 'disabled') {
      setNotice(unavailableMessage('FEATURE_PRIVATE_ROOMS', 'Private rooms'));
      return;
    }
    setNotice(null);
    setCreating(true);
  };

  const submit = async (): Promise<void> => {
    if (name.trim().length < 1) {
      setNotice('A room needs a name.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const room = await createRoom({ name: name.trim(), memberIds: [...selected] });
      setCreating(false);
      setName('');
      setSelected([]);
      rooms.reload();
      router.push(`/rooms/${room.id}`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const runMembership = async (action: 'join' | 'leave'): Promise<void> => {
    if (!featured) return;
    setBusy(true);
    setNotice(null);
    try {
      if (action === 'join') await joinRoom(featured.id);
      else await leaveRoom(featured.id);
      rooms.reload();
      featuredMembers.reload();
      me.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const firstName = (value: string): string => value.trim().split(/\s+/)[0] ?? value;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + theme.spacing.section }]}>
        <PressableScale label="back" onPress={() => router.back()} haptic="light" style={[styles.iconButton, { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.outlineVariant }]}>
          <Mark name="arrow-back" size={20} color={theme.colors.onSurface} />
        </PressableScale>
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          Private Rooms
        </Text>
        <PressableScale
          label="create a room"
          onPress={openCreate}
          haptic="light"
          style={[styles.iconButton, { backgroundColor: theme.colors.primary }]}
        >
          <Mark name="plus" size={20} color={theme.colors.onPrimary} />
        </PressableScale>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

        {rooms.loading ? <LoadingBlock rows={3} /> : null}
        {!rooms.loading && rooms.offline ? (
          <NoticeCard
            tone="offline"
            title="offline"
            message="You are offline, so rooms cannot be loaded. Room Drops you already have stay readable."
            actionLabel="retry"
            onAction={rooms.reload}
          />
        ) : null}
        {!rooms.loading && !rooms.offline && rooms.error ? (
          <NoticeCard tone="error" title="rooms failed to load" message={rooms.error} actionLabel="retry" onAction={rooms.reload} />
        ) : null}
        {!rooms.loading && !rooms.offline && !rooms.error && list.length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no rooms"
            message="A room is a small private group for shared Drops. Group end-to-end encryption is not enabled yet."
            actionLabel="create a room"
            onAction={openCreate}
          />
        ) : null}

        {/* ---- Featured room ---- */}
        {featured ? (
          <Card>
            <View style={styles.cardHeaderRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}>
                  {featured.name}
                </Text>
                <Text
                  allowFontScaling
                  style={{
                    ...theme.typography['mono-sm'],
                    color: featured.encryptionReady ? theme.colors.success : theme.colors.onSurfaceVariant,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {featured.memberCount}/{featured.maxMembers} ·{' '}
                  {featured.encryptionReady ? 'encrypted room' : 'group encryption not enabled'}
                </Text>
              </View>
              <View
                style={{
                  paddingHorizontal: theme.spacing.md,
                  paddingVertical: theme.spacing.xs,
                  borderRadius: theme.radius.full,
                  backgroundColor: theme.colors.surfaceElevated,
                }}
              >
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary, fontVariant: ['tabular-nums'] }}>
                  {featured.memberCount}/{featured.maxMembers}
                </Text>
              </View>
            </View>

            {participants.length === 0 ? (
              <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
                Membership for this room is not loaded yet.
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

            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <PressableScale
                label={`open ${featured.name}`}
                onPress={() => router.push(`/rooms/${featured.id}`)}
                style={[styles.widePill, { backgroundColor: theme.colors.surfaceElevated }]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurfaceElevated }}>
                  Open room
                </Text>
              </PressableScale>
              {isMember ? (
                <PressableScale
                  label={`leave ${featured.name}`}
                  disabled={busy}
                  onPress={() => void runMembership('leave')}
                  haptic="medium"
                  style={[styles.widePill, { backgroundColor: theme.colors.error }]}
                >
                  <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onError }}>
                    Leave
                  </Text>
                </PressableScale>
              ) : (
                <PressableScale
                  label={`join ${featured.name}`}
                  disabled={busy}
                  onPress={() => void runMembership('join')}
                  haptic="medium"
                  style={[styles.widePill, { backgroundColor: theme.colors.primary }]}
                >
                  <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
                    Join
                  </Text>
                </PressableScale>
              )}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm }}>
              <Mark name={featured.encryptionReady ? 'shield-check' : 'lock'} size={18} color={featured.encryptionReady ? theme.colors.success : theme.colors.onSurfaceVariant} />
              <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant, flex: 1 }}>
                {featured.encryptionReady
                  ? 'This room reports group encryption as ready. Drops stay encrypted to each member.'
                  : 'Group end-to-end encryption is not enabled for this build, so a room is a shared list, not a shared key. Drops are encrypted to individual recipients.'}
              </Text>
            </View>
          </Card>
        ) : null}

        {/* ---- Your rooms ---- */}
        {list.length > 0 ? (
          <>
            <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Your Rooms
            </Text>
            {list.map((room) => (
              <PressableScale
                key={room.id}
                label={`open ${room.name}`}
                hint={`${room.memberCount} of ${room.maxMembers} members`}
                onPress={() => router.push(`/rooms/${room.id}`)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: theme.spacing.md,
                  padding: theme.spacing.lg,
                  borderRadius: theme.radius.xl,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surface,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                    {room.name}
                  </Text>
                  <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}>
                    {room.memberCount}/{room.maxMembers} members · {room.encryptionReady ? 'encryption ready' : 'encryption not enabled'}
                  </Text>
                </View>
                <Mark name="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
              </PressableScale>
            ))}
          </>
        ) : null}

        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
          Leaving a room keeps its Drops on the server until they expire. Rollout state for FEATURE_PRIVATE_ROOMS:{' '}
          {stateOf('FEATURE_PRIVATE_ROOMS')}.
        </Text>
      </ScrollView>

      <CreateSheet
        visible={creating}
        name={name}
        contacts={selectable}
        selected={selected}
        busy={busy}
        onName={setName}
        onToggle={(userId) =>
          setSelected((current) => (current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId]))
        }
        onClose={() => setCreating(false)}
        onCreate={() => {
          void submit();
        }}
      />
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
  iconButton: {
    width: touch.minTarget,
    height: touch.minTarget,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    paddingHorizontal: spacing.pageMargin,
    paddingTop: spacing.sm,
    paddingBottom: spacing['3xl'],
    gap: spacing.md,
    flexGrow: 1,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  participantGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.md,
    paddingVertical: spacing.md,
  },
  participant: { alignItems: 'center', gap: spacing.xs, minWidth: 64 },
  widePill: {
    flex: 1,
    minHeight: touch.minTarget + 4,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
  },
});