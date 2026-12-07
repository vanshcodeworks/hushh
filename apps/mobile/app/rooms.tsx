/**
 * Rooms. The list, create, join and leave actions are real service calls. Group
 * end-to-end encryption is not implemented, so every room surfaces its own
 * `encryptionReady` flag instead of implying it is encrypted.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import { BottomSheet, EmptyState, ErrorState } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from './_layout';
import { createRoom, listRooms } from '~/services/rooms';
import { listContacts } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import { unavailableMessage } from './_layout';

export default function RoomsRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();
  const rooms = useResource(['rooms'], listRooms);
  const contacts = useResource(['contacts'], listContacts);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const list = useMemo(() => rooms.data ?? [], [rooms.data]);
  const selectable = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);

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

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        rooms
      </Text>
      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        rollout state: {stateOf('FEATURE_PRIVATE_ROOMS')} · group calls stay disabled
      </Text>

      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="create a room"
          onPress={() => {
            if (stateOf('FEATURE_PRIVATE_ROOMS') === 'disabled') {
              setNotice(unavailableMessage('FEATURE_PRIVATE_ROOMS', 'Private rooms'));
              return;
            }
            setCreating(true);
          }}
          style={[styles.primary, { backgroundColor: theme.colors.accent }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.background }}>
            new room
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="reload rooms"
          onPress={rooms.reload}
          style={[styles.secondary, { borderColor: theme.colors.border }]}
        >
          <Text allowFontScaling style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            reload
          </Text>
        </Pressable>
      </View>

      <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />

      {rooms.loading ? <LoadingBlock rows={3} /> : null}
      {!rooms.loading && rooms.offline ? (
        <ErrorState offline message="You are offline. Rooms cannot be loaded right now." onRetry={rooms.reload} />
      ) : null}
      {!rooms.loading && !rooms.offline && rooms.error ? (
        <ErrorState message={rooms.error} onRetry={rooms.reload} />
      ) : null}
      {!rooms.loading && !rooms.offline && !rooms.error && list.length === 0 ? (
        <EmptyState
          title="no rooms"
          message="A room is a small private group for shared Drops. Group end-to-end encryption is not enabled yet."
          actionLabel="create a room"
          onAction={() => setCreating(true)}
        />
      ) : null}

      {list.map((room) => (
        <Pressable
          key={room.id}
          accessibilityRole="button"
          accessibilityLabel={`open ${room.name}`}
          onPress={() => router.push(`/rooms/${room.id}`)}
          style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        >
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {room.name}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            {room.memberCount}/{room.maxMembers} members · {room.encryptionReady ? 'encryption ready' : 'group encryption not enabled'}
          </Text>
        </Pressable>
      ))}

      <BottomSheet
        visible={creating}
        title="new room"
        onClose={() => setCreating(false)}
        actionLabel="create"
        onAction={() => {
          void submit();
        }}
      >
        <TextInput
          accessibilityLabel="room name"
          placeholder="room name"
          placeholderTextColor={theme.colors.textSecondary}
          value={name}
          onChangeText={setName}
          style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.textPrimary }]}
        />
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          invite up to {7} contacts now; others can be invited later from the room.
        </Text>
        {contacts.loading ? <LoadingBlock rows={2} /> : null}
        {selectable.map((contact) => {
          const active = selected.includes(contact.userId);
          return (
            <Pressable
              key={contact.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`invite ${contact.displayName}`}
              onPress={() =>
                setSelected((current) =>
                  active ? current.filter((id) => id !== contact.userId) : [...current, contact.userId],
                )
              }
              style={[styles.memberRow, { borderColor: active ? theme.colors.accent : theme.colors.border }]}
            >
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary, flex: 1 }}>
                {contact.displayName}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                {active ? 'added' : 'add'}
              </Text>
            </Pressable>
          );
        })}
        {busy ? (
          <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
            creating…
          </Text>
        ) : null}
      </BottomSheet>

      <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
        Leaving a room keeps its Drops on the server until they expire.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  headerRow: { flexDirection: 'row', gap: 10 },
  primary: { flex: 1, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondary: { borderWidth: 1, borderRadius: 999, minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 4 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
});