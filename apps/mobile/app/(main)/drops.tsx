/**
 * Drops inbox — HUSSH "Tactile Bento".
 *
 * Source: docs/design/stitch/e._drops_voice_inbox/code.html. Sandstone Cream
 * background, Paper White bento cards with a 1px outline-variant hairline, Cobalt
 * reserved for live voice / playback / the record action.
 *
 * Everything on this screen is real:
 * - A received Drop plays inline. The card hands the message to
 *   `~/hooks/useDropPlayback`, which downloads the ciphertext, verifies the AEAD
 *   envelope, decrypts on this device, stages ONE temporary cache file and plays
 *   it. Nothing is invented and no audio is faked.
 * - Drops we sent are only wrapped for the recipient's devices, so they are shown
 *   as a static waveform with an honest label instead of a play button that
 *   cannot work.
 * - Drops still sitting in the local outbox are listed in the Sent filter with
 *   their true queue state (`deliveryLabel`), never as "sent".
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { fireHaptic } from '~/design/haptics';
import { Icon, type IconName } from '~/design/Icon';
import { useTheme } from '~/theme';
import { msUntilExpiry, playbackStatusCopy } from '~/features/audio/playback';
import { useDropPlayback } from '~/hooks/useDropPlayback';
import { useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { errorMessage } from '~/services/api-client';
import { deliveryLabel, flushOutbox, listUnsent, type OutboxRow } from '~/services/outbox';
import { listMessages, sendReceipt } from '~/services/messages';
import { callHistory, startCall } from '~/services/calls';
import { rememberLastTarget } from '~/services/last-target';
import { isEnabled } from '@hushh/config';
import type { Call, Message, MessageKind } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local formatting helpers (the shared components are being redesigned
 * in parallel; this screen owns its own copy so the mono numbers stay
 * tabular and identical everywhere).
 * ------------------------------------------------------------------ */

/** `m:ss`, the tabular form the design system uses for every duration. */
function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function relativeTime(iso: string, now: number = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return 'just now';
  const delta = Math.max(0, now - at);
  if (delta < MINUTE) return 'just now';
  if (delta < HOUR) return `${Math.floor(delta / MINUTE)}m ago`;
  if (delta < DAY) return `${Math.floor(delta / HOUR)}h ago`;
  return `${Math.floor(delta / DAY)}d ago`;
}

/** `Expires in 23h 58m`, `Expires in 2d`, or a plain `Expired`. */
function expiryLabel(message: Message, now: number = Date.now()): string | null {
  const remaining = msUntilExpiry(message, now);
  if (remaining === null) return null;
  if (remaining <= 0) return 'Expired';
  if (remaining < HOUR) return `Expires in ${Math.max(1, Math.floor(remaining / MINUTE))}m`;
  if (remaining < DAY) return `Expires in ${Math.floor(remaining / HOUR)}h ${Math.floor((remaining % HOUR) / MINUTE)}m`;
  return `Expires in ${Math.floor(remaining / DAY)}d`;
}

const KIND_LABEL: Record<MessageKind, string | null> = {
  drop: null,
  ping: 'Ping',
  voicemail: 'Voicemail',
  capsule: 'Capsule',
  wave: 'Wave',
  room_drop: 'Room drop',
};

/** `Ping · 14m ago · Expires in 42m`, always mono, always honest. */
function metaLine(message: Message): string {
  const parts: string[] = [];
  const kind = KIND_LABEL[message.kind];
  if (kind) parts.push(kind);
  parts.push(relativeTime(message.createdAt));
  const expiry = expiryLabel(message);
  if (expiry) parts.push(expiry);
  if (message.playOnce) parts.push('play once');
  return parts.join(' · ');
}

function initialsOf(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0] ?? '';
  const second = words.length > 1 ? (words[1] ?? '') : '';
  return (first[0] ?? '') + (second[0] ?? '');
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Stitch bar geometry: 4px bars, 4px gutters, pill ends, 8..height tall. */
const BAR_WIDTH = 4;
const BAR_GAP = 4;
const BAR_MIN = 8;

function barsFor(values: readonly number[], count: number, height: number): number[] {
  const span = Math.max(0, height - BAR_MIN);
  return Array.from({ length: count }, (_unused, index) => {
    if (values.length === 0) {
      // Deterministic idle shape so an empty waveform is never a dead strip.
      return Math.round(BAR_MIN + span * (0.2 + 0.7 * Math.abs(Math.sin(index * 1.7))));
    }
    const at = Math.min(values.length - 1, Math.floor((index * values.length) / Math.max(1, count)));
    return Math.round(BAR_MIN + span * clamp01(values[at] ?? 0));
  });
}

/* ------------------------------------------------------------------ *
 * Bento primitives
 * ------------------------------------------------------------------ */

type Availability = 'available' | 'busy' | 'offline' | 'hidden';

function Avatar({
  displayName,
  avatarUrl,
  availability,
  unread,
  size = 44,
}: {
  displayName: string;
  avatarUrl?: string | null;
  availability?: string;
  unread?: boolean;
  size?: number;
}): React.ReactElement {
  const theme = useTheme();
  const ring = unread ? theme.colors.primary : theme.colors.outlineVariant;
  const dotColor =
    availability === 'available'
      ? theme.colors.success
      : availability === 'busy'
        ? theme.colors.outline
        : theme.colors.onSurfaceVariant;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        borderWidth: unread ? 2 : 1,
        borderColor: ring,
        backgroundColor: theme.colors.surfaceElevated,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={{ width: size, height: size, borderRadius: theme.radius.full }} />
      ) : (
        <Text
          allowFontScaling
          style={{
            ...theme.typography['title-md'],
            color: theme.colors.onSurfaceElevated,
            textTransform: 'uppercase',
          }}
        >
          {initialsOf(displayName)}
        </Text>
      )}
      {availability && availability !== 'hidden' ? (
        <View
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: 10,
            height: 10,
            borderRadius: theme.radius.full,
            borderWidth: 2,
            borderColor: theme.colors.surface,
            backgroundColor: dotColor,
          }}
        />
      ) : null}
    </View>
  );
}

/** 40px round hairline button: header back / record / delete. */
function RoundButton({
  icon,
  label,
  color,
  background,
  onPress,
  disabled,
}: {
  icon: IconName;
  label: string;
  color?: string;
  background?: string;
  onPress: () => void;
  disabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        fireHaptic('light');
        onPress();
      }}
      style={({ pressed }) => [
        {
          width: 40,
          height: 40,
          borderRadius: theme.radius.full,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
          backgroundColor: background ?? theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.5 : 1,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <Icon name={icon} color={color ?? theme.colors.onSurface} size={20} />
    </Pressable>
  );
}

/** The Stitch waveform: real amplitudes, Cobalt for what has played. */
function WaveformBars({
  values,
  progress,
  height,
  count,
}: {
  values: readonly number[];
  progress: number;
  height: number;
  count: number;
}): React.ReactElement {
  const theme = useTheme();
  const bars = useMemo(() => barsFor(values, count, height), [values, count, height]);
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`waveform, ${Math.round(progress * 100)} percent played`}
      style={{ flexDirection: 'row', alignItems: 'center', height }}
    >
      {bars.map((bar, index) => (
        <View
          key={`bar-${index}`}
          style={{
            width: BAR_WIDTH,
            height: bar,
            marginRight: index === bars.length - 1 ? 0 : BAR_GAP,
            borderRadius: BAR_WIDTH / 2,
            backgroundColor:
              index / Math.max(1, bars.length) <= progress ? theme.colors.primary : theme.colors.outline,
          }}
        />
      ))}
    </View>
  );
}

/** Waveform + tap-to-scrub, wired straight to `useDropPlayback.seek`. */
function WaveformScrubber({
  values,
  progress,
  height,
  fallbackCount,
  onSeek,
  disabled,
}: {
  values: readonly number[];
  progress: number;
  height: number;
  fallbackCount: number;
  onSeek: (progress: number) => void;
  disabled: boolean;
}): React.ReactElement {
  const [width, setWidth] = useState(0);
  const count = width > 0 ? Math.max(4, Math.floor(width / (BAR_WIDTH + BAR_GAP))) : fallbackCount;
  return (
    <Pressable
      accessibilityRole="adjustable"
      accessibilityLabel="scrub within the voice drop"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPress={(event) => {
        if (disabled || width <= 0) return;
        fireHaptic('selection');
        onSeek(clamp01(event.nativeEvent.locationX / width));
      }}
      style={{ flex: 1, justifyContent: 'center' }}
    >
      <WaveformBars values={values} progress={disabled ? 0 : progress} height={height} count={count} />
    </Pressable>
  );
}

/** 44px Cobalt play / pause. Disabled means "this Drop cannot play here". */
function PlayButton({
  playing,
  loading,
  disabled,
  onPress,
}: {
  playing: boolean;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? 'pause drop' : 'play drop'}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={() => {
        fireHaptic('light');
        onPress();
      }}
      style={({ pressed }) => [
        {
          width: 44,
          height: 44,
          borderRadius: theme.radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: disabled ? theme.colors.surfaceElevated : theme.colors.primary,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      {loading ? (
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          …
        </Text>
      ) : (
        <Icon
          name={playing ? 'pause' : 'play'}
          color={disabled ? theme.colors.onSurfaceVariant : theme.colors.onPrimary}
          size={20}
        />
      )}
    </Pressable>
  );
}

/** 44px rate cycler: 1x → 1.25x → 1.5x → 2x, exactly the playback order. */
function RateButton({
  rate,
  disabled,
  onPress,
}: {
  rate: number;
  disabled: boolean;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const label = `${rate}x`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`playback speed ${label}, tap to change`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        fireHaptic('selection');
        onPress();
      }}
      style={({ pressed }) => [
        {
          width: 44,
          height: 44,
          borderRadius: theme.radius.full,
          borderWidth: 1,
          borderColor: theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.5 : 1,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <Text allowFontScaling style={{ ...theme.typography['mono-md'], color: theme.colors.onSurface }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The Reply pill: surface-elevated capsule, Cobalt reply glyph. */
function ReplyPill({ label, onPress }: { label: string; onPress: () => void }): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        fireHaptic('light');
        onPress();
      }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.xs,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.xs,
          borderRadius: theme.radius.full,
          backgroundColor: theme.colors.surfaceElevated,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <Icon name="reply" color={theme.colors.primary} size={16} />
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
        Reply
      </Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ *
 * Cards
 * ------------------------------------------------------------------ */

/**
 * An unread incoming Drop gets the full player bento (Stitch "expanded unread
 * Drop card"): avatar ring, name, mono meta, the surface-elevated player row
 * with the Cobalt play button, the scrubbable waveform and the mono duration,
 * then a control row with rate, mono position and Reply.
 */
function IncomingDropCard({
  message,
  displayName,
  avatarUrl,
  availability,
  unread,
  preferredFingerprint,
  onOpen,
  onReply,
}: {
  message: Message;
  displayName: string;
  avatarUrl?: string | null;
  availability?: string;
  unread: boolean;
  preferredFingerprint?: string;
  onOpen: () => void;
  onReply: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const playback = useDropPlayback(message, { preferredFingerprint });
  const status = playbackStatusCopy(playback);
  const blocking =
    playback.loading || playback.expired || playback.consumed || playback.phase === 'unavailable';
  const live = playback.phase === 'playing' || playback.phase === 'paused';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'unread ' : ''}drop from ${displayName}, ${formatDuration(
        message.durationMs,
      )}${status ? `, ${status}` : ''}`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.card,
        {
          borderColor: unread ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <View style={styles.cardHeader}>
        <Avatar displayName={displayName} avatarUrl={avatarUrl} availability={availability} unread={unread} />
        <View style={styles.cardHeaderText}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {displayName}
          </Text>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {metaLine(message)}
          </Text>
        </View>
        {unread ? (
          <View style={[styles.chip, { gap: theme.spacing.xs }]}>
            <Icon name="lock" color={theme.colors.success} size={14} />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.success }}>
              New
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.playerRow, { backgroundColor: theme.colors.surfaceElevated }]}>
        <PlayButton
          playing={playback.playing}
          loading={playback.loading}
          disabled={blocking}
          onPress={playback.toggle}
        />
        <WaveformScrubber
          values={message.waveform}
          progress={playback.progress}
          height={32}
          fallbackCount={20}
          onSeek={playback.seek}
          disabled={blocking}
        />
        <Text allowFontScaling style={{ ...theme.typography['mono-md'], color: theme.colors.onSurface }}>
          {formatDuration(live ? playback.durationMs : message.durationMs)}
        </Text>
      </View>

      <View style={styles.controlRow}>
        <RateButton rate={playback.rate} disabled={blocking} onPress={playback.cycleRate} />
        {live ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {formatDuration(playback.positionMs)} / {formatDuration(playback.durationMs)}
          </Text>
        ) : (
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            {blocking ? 'Not playable on this device' : 'Tap the waveform to scrub'}
          </Text>
        )}
        <ReplyPill label={`reply to ${displayName} with a voice drop`} onPress={onReply} />
      </View>

      {status ? (
        <View style={styles.statusRow}>
          <Icon
            name={playback.phase === 'error' ? 'alert' : 'lock'}
            color={playback.phase === 'error' ? theme.colors.error : theme.colors.onSurfaceVariant}
            size={14}
          />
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
          {playback.phase === 'error' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="retry playback"
              onPress={() => {
                fireHaptic('light');
                playback.retry();
              }}
              style={styles.retry}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                Retry
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * A played Drop, a sent Drop or an outbox row: the compact bento row. The
 * trailing circle is a real play control whenever the audio can actually be
 * decrypted on this device — never a button that pretends.
 */
function CompactDropCard({
  message,
  outgoing,
  displayName,
  avatarUrl,
  availability,
  unread,
  deliveryLabel,
  preferredFingerprint,
  onOpen,
  onReply,
  onRetry,
}: {
  message: Message;
  outgoing: boolean;
  displayName: string;
  avatarUrl?: string | null;
  availability?: string;
  unread: boolean;
  deliveryLabel: string;
  preferredFingerprint?: string;
  onOpen: () => void;
  onReply?: () => void;
  onRetry?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const playback = useDropPlayback(outgoing ? null : message, { preferredFingerprint });
  const expired = playback.expired;
  const playable = !outgoing && !expired && !playback.consumed;
  const status = playbackStatusCopy(playback);
  const blocking = playback.loading || expired || playback.consumed || playback.phase === 'unavailable';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${outgoing ? 'drop sent to' : 'drop from'} ${displayName}, ${formatDuration(
        message.durationMs,
      )}, ${deliveryLabel}${status ? `, ${status}` : ''}`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.card,
        {
          borderColor: unread ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          opacity: outgoing ? 0.85 : 1,
        },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <View style={styles.cardHeader}>
        <Avatar displayName={displayName} avatarUrl={avatarUrl} availability={availability} unread={unread} />
        <View style={styles.cardHeaderText}>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
          {outgoing ? `To ${displayName}` : displayName}
        </Text>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {[deliveryLabel, relativeTime(message.createdAt), formatDuration(message.durationMs)].join(' · ')}
        </Text>
        {status ? (
          <Text
            allowFontScaling
            numberOfLines={1}
            style={{
              ...theme.typography['mono-sm'],
              color: playback.phase === 'error' ? theme.colors.error : theme.colors.onSurfaceVariant,
            }}
          >
            {status}
          </Text>
        ) : null}
      </View>

      {playable ? (
        <PlayButton
          playing={playback.playing}
          loading={playback.loading}
          disabled={blocking}
          onPress={playback.toggle}
        />
      ) : (
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.surfaceElevated,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon
            name={expired ? 'alert' : playback.consumed ? 'check' : outgoing ? 'check' : 'skip-back'}
            color={expired ? theme.colors.error : outgoing ? theme.colors.success : theme.colors.onSurfaceVariant}
            size={20}
          />
        </View>
      )}
      </View>

      {onReply || onRetry ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="retry sending this drop"
              onPress={() => {
                fireHaptic('light');
                onRetry();
              }}
              style={styles.retry}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                Retry
              </Text>
            </Pressable>
          ) : (
            <View />
          )}
          {onReply ? (
            <ReplyPill label={`reply to ${displayName} with a voice drop`} onPress={onReply} />
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/** A Drop that is still in the local outbox: same bento row, honest state. */
function OutboxDropCard({
  row,
  displayName,
  onOpen,
  onRetry,
}: {
  row: OutboxRow;
  displayName: string;
  onOpen: () => void;
  onRetry: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const label = deliveryLabel(row);
  const tone = row.state === 'failed' ? theme.colors.error : theme.colors.onSurfaceVariant;
  const icon: IconName = row.state === 'failed' ? 'alert' : row.state === 'sent' ? 'check' : 'clock';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`queued drop to ${displayName}, ${label}`}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.card,
        styles.compact,
        { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface, opacity: 0.85 },
        pressed ? { transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      <Avatar displayName={displayName} />
      <View style={styles.cardHeaderText}>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
          To {displayName}
        </Text>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: tone }}>
          {label}
        </Text>
        <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {relativeTime(row.created_at)} · {formatDuration(row.duration_ms)}
        </Text>
      </View>
      {row.state === 'failed' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`retry sending this drop to ${displayName}`}
          onPress={() => {
            fireHaptic('light');
            onRetry();
          }}
          style={({ pressed }) => [
            styles.retryPill,
            {
              borderRadius: theme.radius.full,
              borderColor: theme.colors.primary,
              backgroundColor: theme.colors.surface,
            },
            pressed ? { transform: [{ scale: theme.tapScale }] } : null,
          ]}
        >
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
            Retry
          </Text>
        </Pressable>
      ) : (
        <View
          accessibilityLabel={label}
          style={{
            width: 40,
            height: 40,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.surfaceElevated,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} color={tone} size={20} />
        </View>
      )}
    </Pressable>
  );
}

/**
 * Honestly missed: an INCOMING call that rang out (`status: 'missed'`, or it
 * ended on timeout/busy before ever connecting). Outgoing unanswered calls
 * are never labelled missed — the caller knows they called.
 */
function isMissedCall(call: Call): boolean {
  if (call.direction !== 'incoming') return false;
  return call.status === 'missed' || call.endReason === 'timeout' || call.endReason === 'busy';
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

type Filter = 'all' | 'received' | 'sent' | 'unread';

const FILTERS: readonly { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'received', label: 'Received' },
  { key: 'sent', label: 'Sent' },
  { key: 'unread', label: 'Unread' },
];

export default function DropsRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);
  const messages = useResource(['drops', 'inbox'], () => listMessages({ limit: 100 }));
  const unsent = useResource(['outbox', 'unsent'], listUnsent);
  const calls = useResource(['calls', 'history'], callHistory);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [callingId, setCallingId] = useState<string | null>(null);

  const myId = me.data?.id;
  const contactById = useCallback(
    (id: string | null | undefined) =>
      id ? contacts.data?.find((contact) => contact.userId === id || contact.id === id) : undefined,
    [contacts.data],
  );

  const items = messages.data?.items ?? [];

  const peerFor = useCallback(
    (message: Message) => contactById(message.senderId === myId ? message.recipientId : message.senderId),
    [contactById, myId],
  );

  const unreadCount = useMemo(
    () => items.filter((message) => message.senderId !== myId && !message.readAt).length,
    [items, myId],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matchesText = (message: Message): boolean => {
      if (!needle) return true;
      const peer = peerFor(message);
      const haystack = [
        peer?.displayName ?? '',
        message.senderId,
        message.recipientId ?? '',
        message.kind,
        formatDuration(message.durationMs),
        message.replyToId ?? '',
        expiryLabel(message) ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    };
    return items.filter((message) => {
      const outgoing = message.senderId === myId;
      if (filter === 'unread') return !outgoing && !message.readAt && matchesText(message);
      if (filter === 'sent') return outgoing && matchesText(message);
      if (filter === 'received') return !outgoing && matchesText(message);
      return matchesText(message);
    });
  }, [filter, items, myId, peerFor, query]);

  const visibleOutbox = useMemo(() => {
    if (filter !== 'sent') return [];
    const mine = new Set(items.map((message) => message.objectId));
    return (unsent.data ?? []).filter((row) => !mine.has(row.object_id));
  }, [filter, items, unsent.data]);

  const clearFilters = useCallback(() => {
    setQuery('');
    setFilter('all');
  }, []);

  const openConversation = useCallback(
    (message: Message) => {
      const peer = peerFor(message);
      const target = peer?.id ?? (message.senderId === myId ? message.recipientId : message.senderId);
      // `?dropId=` highlights (and autoplays) this exact bubble in the thread.
      if (target) router.push(`/conversation/${target}?dropId=${message.id}`);
    },
    [myId, peerFor, router],
  );

  const markRead = useCallback(
    async (message: Message): Promise<void> => {
      if (message.senderId === myId || message.readAt) return;
      try {
        await sendReceipt(message.id, { type: 'read', at: new Date().toISOString() });
        messages.reload();
      } catch (cause) {
        setNotice(errorMessage(cause));
      }
    },
    [messages, myId],
  );

  /** The header mic opens a conversation primed to record — a real recorder. */
  const startNewDrop = useCallback(() => {
    const peers = (contacts.data ?? []).filter((contact) => !contact.isBlocked);
    const recent = [...items]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((message) => peerFor(message))
      .find((peer) => peer && !peer.isBlocked);
    const target = recent ?? peers[0];
    if (!target) {
      setNotice('Add someone to your Circle first — a Drop needs a recipient.');
      return;
    }
    void rememberLastTarget(target.userId);
    router.push(`/conversation/${target.id}?record=1`);
  }, [contacts.data, items, peerFor, router]);

  const missedCalls = useMemo(
    () => (calls.data ?? []).filter(isMissedCall).slice(0, 3),
    [calls.data],
  );

  const callBack = useCallback(
    async (call: Call): Promise<void> => {
      if (!isEnabled('FEATURE_CALLS')) {
        setNotice('Calls are not available yet. Rollout state for FEATURE_CALLS is off.');
        return;
      }
      setCallingId(call.id);
      setNotice(null);
      try {
        const started = await startCall({ calleeId: call.callerId });
        router.push(`/call/${started.id}`);
      } catch (cause) {
        setNotice(errorMessage(cause));
      } finally {
        setCallingId(null);
      }
    },
    [router],
  );

  const retryOutbox = useCallback(() => {
    void flushOutbox().then(
      () => {
        unsent.reload();
        messages.reload();
      },
      (cause: unknown) => setNotice(errorMessage(cause)),
    );
  }, [messages, unsent]);

  const loading = messages.loading || me.loading || contacts.loading;
  const offline = messages.offline || me.offline || contacts.offline;
  const failure = messages.error ?? me.error ?? contacts.error;
  const filtered = query.trim().length > 0 || filter !== 'all';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        {/* Header: Drops + unread count, and the record action. */}
        <View style={styles.header}>
          <View style={styles.headerTitle}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground }}
            >
              Drops
            </Text>
            {unreadCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: theme.colors.primary }]}>
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onPrimary }}>
                  {unreadCount}
                </Text>
              </View>
            ) : null}
          </View>
          <RoundButton
            icon="mic"
            label="record a new drop"
            color={theme.colors.primary}
            onPress={startNewDrop}
          />
        </View>

        {/* Filter pills: All / Received / Sent / Unread. */}
        <View style={[styles.filterBar, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}>
          {FILTERS.map((option) => {
            const active = filter === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${option.label} drops`}
                onPress={() => {
                  fireHaptic('selection');
                  setFilter(option.key);
                }}
                style={({ pressed }) => [
                  styles.filterItem,
                  { backgroundColor: active ? theme.colors.primary : 'transparent' },
                  pressed ? { transform: [{ scale: theme.tapScale }] } : null,
                ]}
              >
                <Text
                  allowFontScaling
                  numberOfLines={1}
                  style={{
                    ...theme.typography['label-sm'],
                    color: active ? theme.colors.onPrimary : theme.colors.onSurfaceVariant,
                  }}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Preservation of the old search: a bento pill, never a dead input. */}
        <TextInput
          accessibilityLabel="search drops by contact, duration or kind"
          placeholder="Search contact, duration or kind"
          placeholderTextColor={theme.colors.onSurfaceVariant}
          value={query}
          onChangeText={setQuery}
          style={[
            styles.search,
            { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface, color: theme.colors.onSurface },
          ]}
        />

        {/* Missed calls: one-tap call back (incoming-only "missed", see isMissedCall). */}
        {!loading && missedCalls.length > 0 ? (
          <View style={[styles.card, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              missed calls
            </Text>
            {missedCalls.map((call) => {
              const contact = contactById(call.callerId);
              const displayName = contact?.displayName ?? 'unknown caller';
              return (
                <View key={call.id} style={styles.missedRow}>
                  <Avatar displayName={displayName} avatarUrl={contact?.avatarUrl} />
                  <View style={styles.missedText}>
                    <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                      {displayName}
                    </Text>
                    <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                      missed · {relativeTime(call.startedAt)}
                      {contact ? '' : ' · not in your circle'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={contact ? `call back ${displayName}` : 'caller is not in your circle'}
                    accessibilityState={{ disabled: !contact || callingId === call.id, busy: callingId === call.id }}
                    disabled={!contact || callingId !== null}
                    onPress={() => {
                      fireHaptic('medium');
                      void callBack(call);
                    }}
                    style={({ pressed }) => [
                      styles.callBackPill,
                      {
                        borderRadius: theme.radius.full,
                        borderColor: theme.colors.primary,
                        backgroundColor: theme.colors.surface,
                        opacity: !contact || callingId === call.id ? 0.45 : 1,
                      },
                      pressed ? { transform: [{ scale: theme.tapScale }] } : null,
                    ]}
                  >
                    <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                      {callingId === call.id ? 'calling…' : 'Call back'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}

        {notice ? (
          <View style={[styles.notice, { borderColor: theme.colors.error, backgroundColor: theme.colors.surface }]}>
            <Icon name="alert" color={theme.colors.error} size={16} />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], flex: 1, color: theme.colors.onSurface }}>
              {notice}
            </Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.list}>
            {[0, 1, 2, 3].map((index) => (
              <View
                key={`skeleton-${index}`}
                style={[
                  styles.card,
                  { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface },
                ]}
              >
                <View style={styles.cardHeader}>
                  <View style={[styles.skeletonAvatar, { backgroundColor: theme.colors.surfaceElevated }]} />
                  <View style={[styles.skeletonLine, { backgroundColor: theme.colors.surfaceElevated }]} />
                </View>
                <View style={[styles.skeletonPlayer, { backgroundColor: theme.colors.surfaceElevated }]} />
              </View>
            ))}
          </View>
        ) : null}

        {!loading && (offline || failure) ? (
          <View
            style={[
              styles.notice,
              { borderColor: offline ? theme.colors.outlineVariant : theme.colors.error, backgroundColor: theme.colors.surface },
            ]}
          >
            <Icon name={offline ? 'wifi-off' : 'alert'} color={theme.colors.error} size={16} />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], flex: 1, color: theme.colors.onSurface }}>
              {offline
                ? 'You are offline. Only locally queued Drops are shown — they send themselves when you reconnect.'
                : (failure ?? '')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="reload the inbox"
              onPress={() => {
                fireHaptic('light');
                messages.reload();
                unsent.reload();
              }}
              style={styles.retry}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                Retry
              </Text>
            </Pressable>
          </View>
        ) : null}

        {!loading && visible.length === 0 && visibleOutbox.length === 0 ? (
          <View style={[styles.card, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}>
            <Icon name="wave" color={theme.colors.primary} size={28} />
            <Text allowFontScaling style={{ ...theme.typography['title-lg'], color: theme.colors.onSurface }}>
              {filter === 'sent' ? 'No drops sent' : filter === 'unread' ? 'No unread drops' : 'No drops received'}
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              {filtered
                ? 'Nothing matches this filter. Clear it to see every Drop again.'
                : 'Hold the record button in a conversation to send your first Drop.'}
            </Text>
            {filtered ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="clear filters"
                onPress={() => {
                  fireHaptic('light');
                  clearFilters();
                }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: theme.colors.primary },
                  pressed ? { transform: [{ scale: theme.tapScale }] } : null,
                ]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
                  Clear filters
                </Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="open a conversation to record a drop"
                onPress={startNewDrop}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: theme.colors.primary },
                  pressed ? { transform: [{ scale: theme.tapScale }] } : null,
                ]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
                  Record a Drop
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        <View style={styles.list}>
          {visible.map((message) => {
            const outgoing = message.senderId === myId;
            const peer = peerFor(message);
            const displayName = outgoing
              ? (peer?.displayName ?? 'recipient')
              : (peer?.displayName ?? 'someone in your circle');
            const unread = !outgoing && !message.readAt;
            const state = outgoing
              ? message.readAt
                ? 'Read'
                : message.deliveredAt
                  ? 'Delivered'
                  : 'Sent'
              : message.readAt
                ? 'Played'
                : message.deliveredAt
                  ? 'Delivered'
                  : 'New';
            const shared = {
              message,
              outgoing,
              displayName,
              avatarUrl: peer?.avatarUrl,
              availability: peer?.availability,
              unread,
              preferredFingerprint: peer?.verified ? (peer.fingerprint ?? undefined) : undefined,
              onOpen: () => {
                fireHaptic('light');
                if (!outgoing) void markRead(message);
                openConversation(message);
              },
              onReply: () => {
                const target = peer?.id ?? (outgoing ? message.recipientId : message.senderId);
                if (peer) void rememberLastTarget(peer.userId);
                if (target) router.push(`/conversation/${target}?record=1`);
              },
            };
            return unread ? (
              <IncomingDropCard key={message.id} {...shared} />
            ) : (
              <CompactDropCard key={message.id} {...shared} deliveryLabel={state} />
            );
          })}

          {visibleOutbox.map((row) => (
            <OutboxDropCard
              key={row.id}
              row={row}
              displayName={contactById(row.recipient_id)?.displayName ?? 'someone in your circle'}
              onOpen={() => {
                const target = contactById(row.recipient_id);
                if (target) router.push(`/conversation/${target.id}`);
              }}
              onRetry={retryOutbox}
            />
          ))}
        </View>

        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {`${items.length} loaded · ${unreadCount} unread · ${visibleOutbox.length} queued on this device`}
        </Text>
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Styles
 * ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32, gap: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8 },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { minWidth: 24, height: 24, borderRadius: 9999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  filterBar: {
    flexDirection: 'row',
    gap: 4,
    borderWidth: 1,
    borderRadius: 9999,
    padding: 4,
  },
  filterItem: { flex: 1, borderRadius: 9999, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', minHeight: 36 },
  search: { borderWidth: 1, borderRadius: 9999, paddingHorizontal: 16, minHeight: 44, fontSize: 14, lineHeight: 20 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 12 },
  list: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 24, padding: 16, gap: 12 },
  compact: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardHeaderText: { flex: 1, gap: 2 },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 12 },
  controlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center' },
  retry: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  retryPill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1 },
  missedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  missedText: { flex: 1, gap: 2, minWidth: 0 },
  callBackPill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1 },
  primaryButton: { borderRadius: 9999, paddingVertical: 12, paddingHorizontal: 20, alignItems: 'center', alignSelf: 'flex-start' },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 9999 },
  skeletonLine: { flex: 1, height: 14, borderRadius: 7 },
  skeletonPlayer: { height: 68, borderRadius: 20 },
});