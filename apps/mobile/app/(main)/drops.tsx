/**
 * Drops inbox: received / sent, unread state, waveform, duration, time, reply,
 * search and filters. Playback of ciphertext is not wired in this build, so a
 * row is never shown as playable — tapping a received Drop marks it read.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ContactAvatar, DurationLabel, EmptyState, ErrorState, Waveform, formatDuration } from '~/components';
import { useTheme } from '~/theme';
import { LoadingBlock, NoticeBanner, useResource } from '../_layout';
import { listMessages, sendReceipt } from '~/services/messages';
import { getMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import type { Message, MessageKind } from '@hushh/contracts';

type Direction = 'received' | 'sent';
const KINDS: readonly MessageKind[] = ['drop', 'ping', 'voicemail', 'capsule', 'wave', 'room_drop'];

export default function DropsRoute(): React.ReactElement {
  const theme = useTheme();
  const router = useRouter();

  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);

  const [direction, setDirection] = useState<Direction>('received');
  const [query, setQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [kind, setKind] = useState<'all' | MessageKind>('all');
  const [notice, setNotice] = useState<string | null>(null);

  const messages = useResource(
    ['drops', direction, unreadOnly, kind],
    () => listMessages({ unreadOnly, kind: kind === 'all' ? undefined : kind, limit: 100 }),
  );

  const myId = me.data?.id;
  const nameFor = (senderId: string): string => {
    if (senderId === myId) return 'you';
    return contacts.data?.find((contact) => contact.userId === senderId)?.displayName ?? senderId;
  };
  const contactFor = (message: Message) => {
    const otherId = message.senderId === myId ? message.recipientId : message.senderId;
    if (!otherId) return undefined;
    return contacts.data?.find((contact) => contact.userId === otherId || contact.id === otherId);
  };

  const replyTargetFor = (message: Message): string | null => {
    const contact = contactFor(message);
    if (contact) return contact.id;
    if (message.senderId === myId) return message.recipientId;
    return message.senderId;
  };

  const visible = useMemo(() => {
    const items = messages.data?.items ?? [];
    const byDirection = items.filter((message) =>
      direction === 'sent' ? message.senderId === myId : message.senderId !== myId,
    );
    const needle = query.trim().toLowerCase();
    if (!needle) return byDirection;
    return byDirection.filter((message) => {
      const sender = nameFor(message.senderId).toLowerCase();
      const duration = formatDuration(message.durationMs);
      const replyTo = message.replyToId ?? '';
      return sender.includes(needle) || duration.includes(needle) || replyTo.includes(needle);
    });
  }, [messages.data, direction, myId, query, contacts.data]);

  const unreadCount = useMemo(
    () => (messages.data?.items ?? []).filter((message) => message.senderId !== myId && !message.readAt).length,
    [messages.data, myId],
  );

  const markRead = async (message: Message): Promise<void> => {
    if (message.senderId === myId || message.readAt) return;
    try {
      await sendReceipt(message.id, { type: 'read', at: new Date().toISOString() });
      messages.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    }
  };

  const loading = messages.loading || me.loading || contacts.loading;
  const offline = messages.offline || me.offline || contacts.offline;
  const failure = messages.error ?? me.error ?? contacts.error;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography.title, color: theme.colors.textPrimary, paddingTop: 8 }}
      >
        drops
      </Text>

      <View style={styles.segment}>
        {(['received', 'sent'] as const).map((option) => (
          <Pressable
            key={option}
            accessibilityRole="tab"
            accessibilityState={{ selected: direction === option }}
            accessibilityLabel={`${option} drops`}
            onPress={() => setDirection(option)}
            style={[
              styles.segmentItem,
              {
                backgroundColor: direction === option ? theme.colors.accent : theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text
              allowFontScaling
              style={{
                ...theme.typography.label,
                color: direction === option ? theme.colors.background : theme.colors.textSecondary,
              }}
            >
              {option}
              {option === 'received' && unreadCount > 0 ? ` (${unreadCount})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>

      <TextInput
        accessibilityLabel="search drops"
        placeholder="search by contact or duration"
        placeholderTextColor={theme.colors.textSecondary}
        value={query}
        onChangeText={setQuery}
        style={[styles.search, { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface }]}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <FilterChip
          label={unreadOnly ? 'unread only' : 'all read states'}
          active={unreadOnly}
          onPress={() => setUnreadOnly((value) => !value)}
        />
        <FilterChip
          label={kind === 'all' ? 'all kinds' : kind}
          active={kind !== 'all'}
          onPress={() => setKind(kind === 'all' ? 'drop' : 'all')}
        />
        {KINDS.map((option) => (
          <FilterChip
            key={option}
            label={option}
            active={kind === option}
            onPress={() => setKind(kind === option ? 'all' : option)}
          />
        ))}
      </ScrollView>

      <NoticeBanner text={notice ?? ''} />

      {loading ? <LoadingBlock rows={4} /> : null}

      {!loading && offline ? (
        <ErrorState offline message="You are offline. Queued drops are listed from the local outbox." onRetry={messages.reload} />
      ) : null}

      {!loading && !offline && failure ? <ErrorState message={failure} onRetry={messages.reload} /> : null}

      {!loading && !offline && !failure && visible.length === 0 ? (
        <EmptyState
          title={direction === 'received' ? 'no drops received' : 'no drops sent'}
          message={
            query || unreadOnly || kind !== 'all'
              ? 'No drop matches the current search and filters.'
              : 'Hold the record button in a conversation to send your first Drop.'
          }
          actionLabel="clear filters"
          onAction={() => {
            setQuery('');
            setUnreadOnly(false);
            setKind('all');
          }}
        />
      ) : null}

      <ScrollView contentContainerStyle={styles.list}>
        {visible.map((message) => {
          const outgoing = message.senderId === myId;
          const contact = contactFor(message);
          const unread = !outgoing && !message.readAt;
          return (
            <Pressable
              key={message.id}
              accessibilityRole="button"
              accessibilityLabel={`${outgoing ? 'sent' : 'received'} drop from ${nameFor(message.senderId)}, ${message.durationMs} milliseconds${unread ? ', unread' : ''}`}
              onPress={() => {
                void markRead(message);
              }}
              style={[
                styles.card,
                {
                  borderColor: unread ? theme.colors.accent : theme.colors.border,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            >
              <View style={styles.cardHeader}>
                <ContactAvatar
                  displayName={nameFor(message.senderId)}
                  size={40}
                  verified={contact?.verified ?? false}
                />
                <View style={styles.cardHeaderText}>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
                    {outgoing
                      ? 'to ' + (contact?.displayName ?? (message.recipientId ? nameFor(message.recipientId) : 'recipient'))
                      : nameFor(message.senderId)}
                  </Text>
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                    {new Date(message.createdAt).toLocaleString()} · {message.kind}
                    {message.playOnce ? ' · play once' : ''}
                    {message.expiresAt ? ' · expires' : ''}
                  </Text>
                </View>
                {unread ? <View style={[styles.unreadDot, { backgroundColor: theme.colors.accent }]} /> : null}
              </View>

              <Waveform values={message.waveform} height={34} accessibilityLabel={`waveform, ${formatDuration(message.durationMs)}`} />

              <View style={styles.cardFooter}>
                <DurationLabel durationMs={message.durationMs} />
                <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
                  {outgoing ? (message.deliveredAt ? 'delivered' : 'sent') : message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'new'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="reply with a voice drop"
                  onPress={() => {
                    const target = replyTargetFor(message);
                    if (target) router.push(`/conversation/${target}?record=1`);
                  }}
                  style={styles.reply}
                >
                  <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
                    reply
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`filter ${label}`}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? theme.colors.accent : theme.colors.surface,
          borderColor: active ? theme.colors.accent : theme.colors.border,
        },
      ]}
    >
      <Text
        allowFontScaling
        style={{ ...theme.typography.caption, color: active ? theme.colors.background : theme.colors.textSecondary }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  segment: { flexDirection: 'row', gap: 8 },
  segmentItem: { flex: 1, borderWidth: 1, borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  search: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 48 },
  filters: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  list: { gap: 12, paddingBottom: 24 },
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardHeaderText: { flex: 1, gap: 2 },
  unreadDot: { width: 10, height: 10, borderRadius: 5 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  reply: { marginLeft: 'auto', minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
});