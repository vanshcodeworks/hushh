import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Message, DeliveryState } from '@hushh/contracts';
import { useTheme } from '~/theme';
import { AnimatedPressable, usePressScale } from './press';
import { ContactAvatar } from './ContactAvatar';
import { DurationLabel } from './DurationLabel';
import { EncryptedBadge } from './EncryptedBadge';
import { PlaybackControls } from './PlaybackControls';

export interface VoiceMessageCardProps {
  message: Message;
  senderName: string;
  senderAvatarUrl?: string | null;
  verified?: boolean;
  outgoing?: boolean;
  /** Playback state, owned by the parent player. */
  playing?: boolean;
  progress?: number;
  positionMs?: number;
  rate?: number;
  onTogglePlayback?: () => void;
  onSeek?: (progress: number) => void;
  onCycleRate?: () => void;
  onReply?: () => void;
  onReact?: (emoji: string) => void;
}

const DELIVERY_LABEL: Record<DeliveryState, string> = {
  queued: 'queued',
  uploading: 'sending',
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'failed - retry',
  expired: 'expired',
};

const REACTIONS = ['❤️', '🔥', '😂'] as const;

export function VoiceMessageCard({
  message,
  senderName,
  senderAvatarUrl,
  verified = false,
  outgoing = false,
  playing = false,
  progress = 0,
  positionMs = 0,
  rate = 1,
  onTogglePlayback,
  onSeek,
  onCycleRate,
  onReply,
  onReact,
}: VoiceMessageCardProps): React.ReactElement {
  const theme = useTheme();
  const replyScale = usePressScale();
  // Local outbox state is not carried in the shared Message contract; incoming
  // messages derive delivery from timestamps.
  const derivedDelivery: DeliveryState = message.readAt
    ? 'read'
    : message.deliveredAt
      ? 'delivered'
      : 'sent';
  const delivery: DeliveryState =
    (message as unknown as { state?: DeliveryState }).state ?? derivedDelivery;

  const ago = relativeFromNow(message.createdAt);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.radius.xl,
        },
      ]}
    >
      <View style={styles.header}>
        <ContactAvatar
          displayName={senderName}
          avatarUrl={senderAvatarUrl}
          size={40}
          verified={verified}
        />
        <View style={styles.headerText}>
          <Text allowFontScaling numberOfLines={1} style={[theme.typography['title-md'], { color: theme.colors.onSurface }]}>
            {outgoing ? `to ${senderName}` : senderName}
          </Text>
          <Text allowFontScaling numberOfLines={1} style={[theme.typography['mono-sm'], { color: theme.colors.onSurfaceVariant }]}>
            {ago} · Encrypted
          </Text>
        </View>
        {!outgoing && !message.readAt ? (
          <View
            accessibilityRole="none"
            accessibilityLabel="Unread"
            style={[styles.unread, { backgroundColor: theme.colors.primary }]}
          />
        ) : (
          <EncryptedBadge verified={verified} />
        )}
      </View>

      {onTogglePlayback ? (
        <PlaybackControls
          playing={playing}
          progress={progress}
          positionMs={positionMs}
          durationMs={message.durationMs}
          rate={rate}
          waveform={message.waveform}
          onToggle={onTogglePlayback}
          onSeek={onSeek ?? (() => undefined)}
          onCycleRate={onCycleRate ?? (() => undefined)}
        />
      ) : (
        <View style={styles.staticWaveform}>
          <DurationLabel durationMs={message.durationMs} />
        </View>
      )}

      <View style={styles.footer}>
        <Text
          allowFontScaling
          style={[
            theme.typography['mono-sm'],
            {
              color: delivery === 'failed' ? theme.colors.error : theme.colors.onSurfaceVariant,
              fontVariant: ['tabular-nums'],
            },
          ]}
        >
          {DELIVERY_LABEL[delivery]}
          {message.expiresAt ? ' · expires' : ''}
          {message.playOnce ? ' · play once' : ''}
        </Text>
        {onReply ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="reply with voice"
            onPress={onReply}
            onPressIn={replyScale.onPressIn}
            onPressOut={replyScale.onPressOut}
            style={[styles.reply, replyScale.animatedStyle]}
          >
            <Text allowFontScaling style={[theme.typography['label-sm'], { color: theme.colors.primary }]}>
              reply
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>

      {message.reactions.length > 0 ? (
        <View style={styles.reactionRow}>
          {message.reactions.map((reaction, index) => (
            <View key={`${reaction}-${index}`} style={styles.reactionBubble}>
              <Text style={{ fontSize: 14 }}>{reaction}</Text>
            </View>
          ))}
        </View>
      ) : onReact ? (
        <View style={styles.reactions}>
          {REACTIONS.map((emoji) => (
            <ReactionChip key={emoji} emoji={emoji} onPress={() => onReact(emoji)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function relativeFromNow(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function ReactionChip({ emoji, onPress }: { emoji: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={`react with ${emoji}`}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.reactionChip,
        {
          borderColor: theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          minHeight: 32,
        },
        animatedStyle,
      ]}
    >
      <Text style={{ fontSize: 14 }}>{emoji}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerText: { flex: 1, gap: 2 },
  unread: { width: 10, height: 10, borderRadius: 5 },
  staticWaveform: { flexDirection: 'row', justifyContent: 'flex-end' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reply: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  reactionRow: { flexDirection: 'row', gap: 6 },
  reactionBubble: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  reactions: { flexDirection: 'row', gap: 6 },
  reactionChip: {
    minWidth: 44,
    borderWidth: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});