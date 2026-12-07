import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Message, DeliveryState } from '@hushh/contracts';
import { useTheme } from '~/theme';
import { ContactAvatar } from './ContactAvatar.js';
import { DurationLabel } from './DurationLabel.js';
import { EncryptedBadge } from './EncryptedBadge.js';
import { PlaybackControls } from './PlaybackControls.js';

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
  // Local outbox state is not carried in the shared Message contract; incoming
  // messages derive delivery from timestamps.
  const derivedDelivery: DeliveryState = message.readAt
    ? 'read'
    : message.deliveredAt
      ? 'delivered'
      : 'sent';
  const delivery: DeliveryState =
    (message as unknown as { state?: DeliveryState }).state ?? derivedDelivery;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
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
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography.label, color: theme.colors.textPrimary }}>
            {senderName}
          </Text>
          <DurationLabel durationMs={message.durationMs} />
        </View>
        <EncryptedBadge verified={verified} />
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
          style={{
            ...theme.typography.caption,
            color: delivery === 'failed' ? theme.colors.danger : theme.colors.textSecondary,
          }}
        >
          {DELIVERY_LABEL[delivery]}
          {message.expiresAt ? ' · expires' : ''}
          {message.playOnce ? ' · play once' : ''}
        </Text>
        {onReply ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="reply with voice"
            onPress={onReply}
            style={styles.reply}
          >
            <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.accent }}>
              reply
            </Text>
          </Pressable>
        ) : null}
      </View>

      {message.reactions.length > 0 ? (
        <Text allowFontScaling style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          {message.reactions.join(' ')}
        </Text>
      ) : onReact ? (
        <View style={styles.reactions}>
          {REACTIONS.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`react with ${emoji}`}
              onPress={() => onReact(emoji)}
              style={styles.reaction}
            >
              <Text style={{ fontSize: 14 }}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerText: { flex: 1, gap: 2 },
  staticWaveform: { flexDirection: 'row', justifyContent: 'flex-end' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reply: { minHeight: 32, justifyContent: 'center' },
  reactions: { flexDirection: 'row', gap: 6 },
  reaction: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
});