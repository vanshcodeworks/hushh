/**
 * Drops inbox: received / sent, unread state, waveform, duration, time, reply,
 * search and filters.
 *
 * A received Drop is playable inline: the ciphertext is fetched, decrypted on this
 * device and played from a temporary cache file (`~/features/audio/playback`,
 * `~/hooks/useDropPlayback`). Sent Drops are only wrapped for the recipient's
 * devices, so they are shown with a static waveform and an honest caption instead
 * of a play button that cannot work.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ContactAvatar,
  DurationLabel,
  EmptyState,
  ErrorState,
  PlaybackControls,
  Waveform,
  formatDuration,
} from '~/components';
import { useTheme } from '~/theme';
import { playbackStatusCopy } from '~/features/audio/playback';
import { useDropPlayback } from '~/hooks/useDropPlayback';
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
        style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground, paddingTop: 8 }}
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
                backgroundColor: direction === option ? theme.colors.primary : theme.colors.surface,
                borderColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Text
              allowFontScaling
              style={{
                ...theme.typography['label-lg'],
                color: direction === option ? theme.colors.background : theme.colors.onSurfaceVariant,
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
        placeholderTextColor={theme.colors.onSurfaceVariant}
        value={query}
        onChangeText={setQuery}
        style={[styles.search, { borderColor: theme.colors.outlineVariant, color: theme.colors.onSurface, backgroundColor: theme.colors.surface }]}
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
          const displayName = outgoing
            ? (contact?.displayName ?? (message.recipientId ? nameFor(message.recipientId) : 'recipient'))
            : nameFor(message.senderId);
          return (
            <DropRow
              key={message.id}
              message={message}
              outgoing={outgoing}
              displayName={displayName}
              verified={contact?.verified ?? false}
              unread={unread}
              preferredFingerprint={
                !outgoing && contact?.verified ? (contact.fingerprint ?? undefined) : undefined
              }
              onPress={() => {
                void markRead(message);
              }}
              onReply={() => {
                const target = replyTargetFor(message);
                if (target) router.push(`/conversation/${target}?record=1`);
              }}
            />
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * One Drop in the inbox. Received Drops carry the real player (download →
 * decrypt → temporary cache file → expo-audio); sent Drops do not, because their
 * content key is wrapped for the recipient only.
 */
function DropRow({
  message,
  outgoing,
  displayName,
  verified,
  unread,
  preferredFingerprint,
  onPress,
  onReply,
}: {
  message: Message;
  outgoing: boolean;
  displayName: string;
  verified: boolean;
  unread: boolean;
  preferredFingerprint?: string;
  onPress: () => void;
  onReply: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const playback = useDropPlayback(outgoing ? null : message, { preferredFingerprint });

  const playable = !outgoing && !playback.expired;
  const status = playbackStatusCopy(playback);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${outgoing ? 'sent' : 'received'} drop from ${displayName}, ${message.durationMs} milliseconds${
        unread ? ', unread' : ''
      }`}
      onPress={onPress}
      style={[
        styles.card,
        {
          borderColor: unread ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
        },
      ]}
    >
      <View style={styles.cardHeader}>
        <ContactAvatar displayName={displayName} size={40} verified={verified} />
        <View style={styles.cardHeaderText}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
            {outgoing ? 'to ' + displayName : displayName}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {new Date(message.createdAt).toLocaleString()} · {message.kind}
            {message.playOnce ? ' · play once' : ''}
            {message.expiresAt ? ' · expires' : ''}
          </Text>
        </View>
        {unread ? <View style={[styles.unreadDot, { backgroundColor: theme.colors.primary }]} /> : null}
      </View>

      {playable ? (
        <PlaybackControls
          playing={playback.playing}
          progress={playback.progress}
          positionMs={playback.positionMs}
          durationMs={playback.durationMs}
          rate={playback.rate}
          waveform={message.waveform}
          onToggle={playback.toggle}
          onSeek={playback.seek}
          onCycleRate={playback.cycleRate}
          disabled={playback.loading || playback.phase === 'expired' || playback.phase === 'consumed'}
        />
      ) : (
        <Waveform
          values={message.waveform}
          height={34}
          accessibilityLabel={`waveform, ${formatDuration(message.durationMs)}`}
        />
      )}

      <View style={styles.cardFooter}>
        <DurationLabel durationMs={message.durationMs} />
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {outgoing ? (message.deliveredAt ? 'delivered' : 'sent') : message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'new'}
        </Text>
        {playback.playing || playback.phase === 'paused' ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {formatDuration(playback.positionMs)} / {formatDuration(playback.durationMs)}
          </Text>
        ) : null}
        {outgoing ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            encrypted for the recipient
          </Text>
        ) : null}
        {status ? (
          <Text
            allowFontScaling
            numberOfLines={2}
            style={{
              ...theme.typography['mono-sm'],
              flex: 1,
              color: playback.phase === 'error' ? theme.colors.error : theme.colors.onSurfaceVariant,
            }}
          >
            {status}
          </Text>
        ) : null}
        {playback.phase === 'error' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="retry playback"
            onPress={() => playback.retry()}
            style={styles.retry}
          >
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary }}>
              retry
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="reply with a voice drop"
          onPress={onReply}
          style={styles.reply}
        >
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary }}>
            reply
          </Text>
        </Pressable>
      </View>
    </Pressable>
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
          backgroundColor: active ? theme.colors.primary : theme.colors.surface,
          borderColor: active ? theme.colors.primary : theme.colors.outlineVariant,
        },
      ]}
    >
      <Text
        allowFontScaling
        style={{ ...theme.typography['mono-sm'], color: active ? theme.colors.background : theme.colors.onSurfaceVariant }}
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
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  retry: { minHeight: 24, justifyContent: 'center', paddingHorizontal: 4 },
  reply: { marginLeft: 'auto', minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
});