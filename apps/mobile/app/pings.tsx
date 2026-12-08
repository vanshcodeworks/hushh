/**
 * Pings and Voicemail.
 *
 * A Ping is a 2–10 second one-tap encrypted note with an optional one-hour
 * expiry. A Voicemail is the same flow pointed at someone whose call was
 * missed: this screen reads the real call history and offers to answer the
 * missed call with a recording.
 *
 * Both ride the offline-safe outbox: a Ping recorded on the subway is queued
 * locally and sent on reconnect, and the list only ever labels a row with its
 * true queue state (`deliveryLabel`), never "sent".
 *
 * The visual treatment is the Stitch "Tactile Bento" Quick Ping screen: a 3-up
 * friend grid, the 144px primary Ping circle, and a footer card that plays the
 * newest *received* Ping through the real encrypted-playback hook.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stateOf } from '@hushh/config';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '~/theme';
import { radius, spacing, touch } from '~/theme/tokens';
import { fireHaptic, Icon } from '~/design';
import { useDropPlayback } from '~/hooks/useDropPlayback';
import { LoadingBlock, NoticeBanner, useResource } from './_layout';
import { callHistory } from '~/services/calls';
import { listContacts } from '~/services/contacts';
import { listMessages } from '~/services/messages';
import { getMe } from '~/services/auth';
import { deliveryLabel, listUnsent } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';
import {
  PING_DEFAULT_EXPIRY_MS,
  PING_MAX_MS,
  PING_MIN_MS,
  VOICEMAIL_MAX_MS,
  VOICEMAIL_MIN_MS,
  sendVoiceMessage,
  useVoiceRecorder,
  type EncryptedAudio,
  type QueuedVoiceKind,
} from '~/features/voice-send';
import type { Contact, Message } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local chrome
 * ------------------------------------------------------------------ */

/** `m:ss`, tabular. */
function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** "14m ago", "3h ago", "2d ago" — no fake precision. */
function relativeTime(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(delta / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** Anything that rang and was not answered. */
function isMissed(call: { direction: string; status: string; endReason: string | null }): boolean {
  if (call.direction !== 'incoming') return false;
  return call.status === 'missed' || call.endReason === 'timeout' || call.endReason === 'busy';
}

type MarkName = 'arrow-back' | 'bolt' | 'check' | 'pause' | 'play' | 'wave';

function Mark({ name, size = 24, color }: { name: MarkName; size?: number; color: string }): React.ReactElement {
  switch (name) {
    case 'arrow-back':
      return <Icon name="chevron-left" color={color} size={size} strokeWidth={1.9} />;
    case 'check':
      return <Icon name="check" color={color} size={size} strokeWidth={2.1} />;
    case 'bolt':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
          <Path d="M13 2.5 4.5 13.5h6.2L9.8 21.5 19 10h-6.6z" fill={color} />
        </Svg>
      );
    case 'pause':
      return <Icon name="pause" color={color} size={size} />;
    case 'play':
      return <Icon name="play" color={color} size={size} />;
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
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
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

function Avatar({ displayName, size = 48 }: { displayName: string; size?: number }): React.ReactElement {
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
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceElevated,
      }}
    >
      <Text
        allowFontScaling
        style={{
          ...theme.typography['title-lg'],
          fontSize: Math.round(size / 2.6),
          color: theme.colors.onSurfaceElevated,
        }}
      >
        {initial}
      </Text>
    </View>
  );
}

/** Live metering row while the microphone is open. */
function LiveLevels({ levels }: { levels: readonly number[] }): React.ReactElement {
  const theme = useTheme();
  return (
    <View accessibilityRole="image" accessibilityLabel="microphone level" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 24 }}>
      {Array.from({ length: 18 }, (_unused, index) => {
        const level =
          levels.length > 0 ? Math.max(0.15, Math.min(1, levels[(levels.length - 18 + index) % levels.length] ?? 0.2)) : 0.2;
        return (
          <View
            key={`live-${index}`}
            style={{ width: 3, height: Math.round(4 + level * 20), borderRadius: theme.radius.full, backgroundColor: theme.colors.secondary }}
          />
        );
      })}
    </View>
  );
}

/** Static amplitude row for a stored Drop (encrypted until it is played). */
function AmplitudeBars({ values, color }: { values: readonly number[]; color: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View accessibilityRole="image" accessibilityLabel="waveform" style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 24 }}>
      {Array.from({ length: 24 }, (_unused, index) => {
        const level = values.length > 0 ? Math.max(0.16, Math.min(1, values[index % values.length] ?? 0.2)) : 0.4;
        return (
          <View
            key={`amp-${index}`}
            style={{ width: 3, height: Math.round(4 + level * 20), borderRadius: theme.radius.full, backgroundColor: color, opacity: 0.75 }}
          />
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function PingsRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const contacts = useResource(['contacts'], listContacts);
  const calls = useResource(['calls', 'history'], callHistory);
  const pings = useResource(['drops', 'pings'], () => listMessages({ kind: 'ping', limit: 100 }));
  const unsent = useResource(['outbox', 'unsent'], listUnsent);
  const me = useResource(['me'], getMe);

  const [recipientId, setRecipientId] = useState('');
  const [kind, setKind] = useState<'ping' | 'voicemail'>('ping');
  const [expireHour, setExpireHour] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingStart, setPendingStart] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => circle.find((contact) => contact.userId === recipientId) ?? null,
    [circle, recipientId],
  );
  const missed = useMemo(() => (calls.data ?? []).filter(isMissed).slice(0, 5), [calls.data]);
  const pendingRows = useMemo(
    () => (unsent.data ?? []).filter((row) => row.kind === 'ping' || row.kind === 'voicemail'),
    [unsent.data],
  );
  const pingList = useMemo(() => (pings.data?.items ?? []).slice().reverse(), [pings.data]);
  const received = useMemo(
    () => pingList.find((message) => message.recipientId === me.data?.id) ?? null,
    [pingList, me.data],
  );
  const sender = useMemo(
    () => (contacts.data ?? []).find((contact) => contact.userId === received?.senderId),
    [contacts.data, received],
  );

  const minMs = kind === 'ping' ? PING_MIN_MS : VOICEMAIL_MIN_MS;
  const maxMs = kind === 'ping' ? PING_MAX_MS : VOICEMAIL_MAX_MS;

  /** One-tap Ping: the first accepted contact is aimed by default. */
  useEffect(() => {
    if (recipientId || circle.length === 0) return;
    const first = circle[0];
    if (first) setRecipientId(first.userId);
  }, [circle, recipientId]);

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (!recipient) {
        setNotice({ text: 'Pick a recipient before sending.', tone: 'warn' });
        return;
      }
      const messageKind: QueuedVoiceKind = kind === 'ping' ? 'ping' : 'voicemail';
      setSending(true);
      try {
        const outcome = await sendVoiceMessage(recording, {
          kind: messageKind,
          recipientId: recipient.userId,
          expiresAt:
            kind === 'ping' && expireHour
              ? new Date(Date.now() + PING_DEFAULT_EXPIRY_MS).toISOString()
              : undefined,
        });
        setNotice({
          text: outcome.queued
            ? `${kind === 'ping' ? 'Ping' : 'Voicemail'} queued on this device — ${outcome.label}.`
            : `${kind === 'ping' ? 'Ping' : 'Voicemail'} ${outcome.label.toLowerCase()} to ${recipient.displayName}.`,
          tone: 'info',
        });
        unsent.reload();
        pings.reload();
      } catch (cause) {
        setNotice({ text: errorMessage(cause), tone: 'warn' });
      } finally {
        setSending(false);
      }
    },
    [expireHour, kind, pings, recipient, unsent],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: kind === 'ping' ? 'FEATURE_PINGS' : 'FEATURE_VOICEMAIL',
    featureName: kind === 'ping' ? 'Pings' : 'Voicemail',
    minMs,
    maxMs,
    label: kind === 'ping' ? 'A ping' : 'A voicemail',
    onCaptured,
  });

  const busy = sending || recorder.sending;
  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const live = recorder.state === 'recording' || recorder.state === 'locked';

  /**
   * Starting a voicemail from the missed-call list changes the kind first, so
   * the start is deferred one render: otherwise the recorder would still hold
   * the previous (ping) duration bounds.
   */
  useEffect(() => {
    if (!pendingStart) return;
    setPendingStart(false);
    void recorder.start();
  }, [pendingStart]);

  const startMissedVoicemail = (contact: Contact): void => {
    setKind('voicemail');
    setRecipientId(contact.userId);
    setNotice({
      text: `Recording a voicemail for the missed call from ${contact.displayName}.`,
      tone: 'info',
    });
    // Deferred by one render so the recorder picks up voicemail duration bounds.
    setPendingStart(true);
  };

  if (contacts.loading || calls.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <LoadingBlock rows={4} />
      </View>
    );
  }

  const selectedName = recipient?.displayName ?? 'a contact';

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + theme.spacing.section }]}>
        <PressableScale
          label="back"
          onPress={() => router.back()}
          haptic="light"
          style={[styles.iconButton, { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.outlineVariant }]}
        >
          <Mark name="arrow-back" size={20} color={theme.colors.onSurface} />
        </PressableScale>
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          Quick Ping
        </Text>
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary, fontVariant: ['tabular-nums'] }}>
          2–10s
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
          Tap a friend to send an instant 2–10s Ping · {stateOf('FEATURE_PINGS')}
        </Text>

        {contacts.offline ? (
          <NoticeCard
            tone="offline"
            title="offline"
            message="You are offline, so your circle cannot be loaded. Recording a Ping still works; it is queued until you reconnect."
            actionLabel="retry"
            onAction={contacts.reload}
          />
        ) : null}
        {!contacts.offline && contacts.error ? (
          <NoticeCard tone="error" title="circle failed to load" message={contacts.error} actionLabel="retry" onAction={contacts.reload} />
        ) : null}
        {calls.error ? (
          <NoticeCard tone="error" title="call history failed to load" message={calls.error} actionLabel="retry" onAction={calls.reload} />
        ) : null}

        {/* ---- Friend grid: the recipient picker, one tap away ---- */}
        {circle.length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no one to ping"
            message="Add a contact with a QR code or a username before recording. A Ping can only be encrypted for a real recipient."
            actionLabel="open circle"
            onAction={() => router.push('/(main)/circle')}
          />
        ) : (
          <View style={styles.friendGrid}>
            {circle.map((contact) => {
              const active = contact.userId === recipientId;
              return (
                <PressableScale
                  key={contact.id}
                  label={active ? `ping ${contact.displayName} (selected)` : `aim a ping at ${contact.displayName}`}
                  selected={active}
                  onPress={() => {
                    setRecipientId(contact.userId);
                    setNotice(null);
                  }}
                  style={{
                    flexGrow: 1,
                    flexBasis: '28%',
                    minWidth: 96,
                    alignItems: 'center',
                    gap: theme.spacing.xs,
                    padding: theme.spacing.md,
                    borderRadius: theme.radius['2xl'],
                    borderWidth: active ? 2 : 1,
                    borderColor: active ? theme.colors.primary : theme.colors.outlineVariant,
                    backgroundColor: theme.colors.surface,
                  }}
                >
                  <Avatar displayName={contact.displayName} size={48} />
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
                    {contact.displayName.split(/\s+/)[0] ?? contact.displayName}
                  </Text>
                  {contact.verified ? <Mark name="check" size={12} color={theme.colors.success} /> : null}
                </PressableScale>
              );
            })}
          </View>
        )}

        <NoticeBanner text={noticeText} tone={noticeTone} />
        {recorder.micBlocked ? (
          <NoticeBanner
            tone="warn"
            text="Microphone access is blocked in system settings. Open HUSSH settings to change it; recording stays disabled until you do."
          />
        ) : null}

        {/* ---- The Ping circle + honest metering ---- */}
        <View style={styles.center}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recipient ? `hold to send a ping to ${recipient.displayName}` : 'choose a contact first'}
            accessibilityHint="hold and talk, release to send, long press to lock hands-free"
            accessibilityState={{ busy: live, disabled: busy || !recipient }}
            disabled={busy || !recipient}
            onPressIn={() => {
              if (!recipient) {
                setNotice({
                  text: 'Choose a contact first — a take recorded with nobody to encrypt it for cannot be saved.',
                  tone: 'warn',
                });
                return;
              }
              fireHaptic('medium');
              void recorder.start();
            }}
            onPressOut={() => {
              if (recorder.state === 'recording') void recorder.send();
            }}
            onLongPress={() => {
              if (!busy && recipient) recorder.lock();
            }}
            style={[
              styles.pingCircle,
              {
                backgroundColor: live ? theme.colors.irisGlow : theme.colors.primary,
                opacity: busy || !recipient ? 0.45 : 1,
              },
            ]}
          >
            <View style={styles.pingInner}>
              {live ? <LiveLevels levels={recorder.levels} /> : <Mark name="bolt" size={36} color={theme.colors.onPrimary} />}
              <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onPrimary }}>
                {live ? (recorder.state === 'locked' ? 'hands-free' : 'speaking…') : 'Hold to Ping'}
              </Text>
              <Text
                allowFontScaling
                style={{ ...theme.typography['mono-sm'], color: theme.colors.onPrimary, fontVariant: ['tabular-nums'] }}
              >
                {live ? formatDuration(recorder.durationMs) : `${Math.round(minMs / 1000)}–${Math.round(maxMs / 1000)}s`}
              </Text>
            </View>
          </Pressable>
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}>
            {live ? 'release to send · tap send when locked' : `max ${Math.round(maxMs / 1000)}s · encrypted on this device`}
          </Text>

          {recorder.state !== 'idle' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
              <PressableScale
                label="cancel this take"
                onPress={recorder.cancel}
                style={{
                  minHeight: touch.minTarget,
                  paddingHorizontal: theme.spacing.lg,
                  borderRadius: theme.radius.full,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                  cancel
                </Text>
              </PressableScale>
              <PressableScale
                label={`send the recorded ${kind} to ${selectedName}`}
                disabled={busy || !recipient}
                onPress={() => void recorder.send()}
                haptic="medium"
                style={{
                  minHeight: touch.minTarget,
                  paddingHorizontal: theme.spacing.lg,
                  borderRadius: theme.radius.full,
                  backgroundColor: theme.colors.surfaceElevated,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: busy || !recipient ? 0.45 : 1,
                }}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceElevated }}>
                  {recorder.sending ? 'encrypting…' : 'send'}
                </Text>
              </PressableScale>
            </View>
          ) : null}

          {live ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.limePulse }} />
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                recording {kind} · microphone is live
              </Text>
            </View>
          ) : null}
        </View>

        {/* ---- Optional expiry ---- */}
        <PressableScale
          label={expireHour ? 'ping expires after one hour. tap to keep it' : 'expire this ping after one hour'}
          hint="optional self-destruct for the next ping"
          selected={expireHour}
          onPress={() => setExpireHour((value) => !value)}
          style={[
            styles.toggleRow,
            {
              borderColor: expireHour ? theme.colors.primary : theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
            },
          ]}
        >
          {expireHour ? <Mark name="check" size={16} color={theme.colors.primary} /> : <View style={{ width: 16 }} />}
          <Text
            allowFontScaling
            style={{ ...theme.typography['label-lg'], color: expireHour ? theme.colors.primary : theme.colors.onSurface, flex: 1 }}
          >
            expire after 1 hour
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            optional
          </Text>
        </PressableScale>

        {/* ---- Ping or voicemail ---- */}
        <View style={{ flexDirection: 'row', gap: theme.spacing.md }}>
          {(['ping', 'voicemail'] as const).map((option) => (
            <PressableScale
              key={option}
              label={`record a ${option}`}
              selected={kind === option}
              onPress={() => {
                setKind(option);
                recorder.clearNotice();
                setNotice(null);
              }}
              style={[
                styles.kindChip,
                {
                  borderColor: kind === option ? theme.colors.primary : theme.colors.outlineVariant,
                  backgroundColor: kind === option ? theme.colors.surfaceElevated : 'transparent',
                },
              ]}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                {option}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                {option === 'ping' ? '2–10s' : 'up to 60s'}
              </Text>
            </PressableScale>
          ))}
        </View>

        {/* ---- Missed calls: offer a voicemail ---- */}
        {missed.length > 0 ? (
          <Card>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              missed calls
            </Text>
            {calls.offline ? (
              <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
                Call history needs the network. Reconnect to see who called — recording a voicemail still works, it just
                cannot be delivered until you are back online.
              </Text>
            ) : (
              missed.map((call) => {
                const contact = circle.find((candidate) => candidate.userId === call.callerId);
                return (
                  <View key={call.id} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
                    <Avatar displayName={contact?.displayName ?? 'unknown caller'} size={36} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                        {contact?.displayName ?? 'unknown caller'}
                      </Text>
                      <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                        {call.status === 'missed' ? 'missed' : (call.endReason ?? call.status)} ·{' '}
                        {new Date(call.startedAt).toLocaleTimeString()}
                        {contact ? '' : ' · not in your circle'}
                      </Text>
                    </View>
                    <PressableScale
                      label={contact ? `record a voicemail for ${contact.displayName}` : 'caller is not in your circle'}
                      disabled={!contact || busy}
                      onPress={() => {
                        if (contact) startMissedVoicemail(contact);
                      }}
                      style={{
                        minHeight: touch.minTarget,
                        paddingHorizontal: theme.spacing.md,
                        borderRadius: theme.radius.full,
                        borderWidth: 1,
                        borderColor: theme.colors.primary,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: contact ? 1 : 0.45,
                      }}
                    >
                      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                        voicemail
                      </Text>
                    </PressableScale>
                  </View>
                );
              })
            )}
          </Card>
        ) : null}

        {/* ---- Received ping ---- */}
        <ReceivedPing message={received} senderName={sender?.displayName} senderAvatar={sender?.avatarUrl} />

        {/* ---- Queued: honest state ---- */}
        {pendingRows.length > 0 ? (
          <Card>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              waiting to send
            </Text>
            {pendingRows.map((row) => (
              <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
                <Mark name="wave" size={16} color={theme.colors.secondary} />
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface, flex: 1 }}>
                  {row.kind} · {deliveryLabel(row)}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  {row.attempts} attempt{row.attempts === 1 ? '' : 's'}
                </Text>
              </View>
            ))}
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Queued recordings leave this device only after the server accepts them. Nothing here is delivered yet.
            </Text>
          </Card>
        ) : null}

        {/* ---- Sent pings ---- */}
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          sent pings
        </Text>

        {pings.loading ? <LoadingBlock rows={2} /> : null}
        {!pings.loading && pings.offline ? (
          <NoticeCard
            tone="offline"
            title="offline"
            message="You are offline, so sent pings cannot be listed. They stay queued on this device."
            actionLabel="retry"
            onAction={pings.reload}
          />
        ) : null}
        {!pings.loading && !pings.offline && pings.error ? (
          <NoticeCard tone="error" title="pings failed to load" message={pings.error} actionLabel="retry" onAction={pings.reload} />
        ) : null}
        {!pings.loading && !pings.offline && !pings.error && pingList.length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no pings yet"
            message="A Ping is a 2–10 second note that lands as a notification. Record your first one above."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : null}

        {pingList.map((message: Message) => (
          <View
            key={message.id}
            style={[
              styles.row,
              { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface },
            ]}
          >
            <AmplitudeBars values={message.waveform} color={theme.colors.secondary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}>
                {new Date(message.createdAt).toLocaleTimeString()} · {formatDuration(message.durationMs)}
              </Text>
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                {message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'awaiting delivery'}
                {message.expiresAt ? ` · expires ${new Date(message.expiresAt).toLocaleTimeString()}` : ''}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * The Stitch footer card: the newest Ping this device can actually open, played
 * through the real decrypt-and-play hook. It never claims a quote, and it says
 * so when the envelope has no key for this device.
 */
function ReceivedPing({
  message,
  senderName,
  senderAvatar,
}: {
  message: Message | null;
  senderName?: string;
  senderAvatar?: string | null;
}): React.ReactElement {
  const theme = useTheme();
  const playback = useDropPlayback(message);

  if (!message) {
    return (
      <Card>
        <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
          No received Pings yet. When someone sends you one it lands here with its real duration — nothing is
          transcribed and nothing plays automatically.
        </Text>
      </Card>
    );
  }

  const name = senderName ?? 'someone';
  const expired = playback.expired;
  const unavailable = playback.phase === 'unavailable';

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
        {senderAvatar ? (
          <Image source={{ uri: senderAvatar }} style={{ width: 40, height: 40, borderRadius: theme.radius.full }} />
        ) : (
          <Avatar displayName={name} size={40} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {name} · received ping
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}
          >
            {formatDuration(playback.durationMs || message.durationMs)} · {relativeTime(message.createdAt)}
          </Text>
        </View>
        {expired ? (
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            expired
          </Text>
        ) : unavailable ? (
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            not playable here
          </Text>
        ) : (
          <PressableScale
            label={playback.playing ? `pause the ping from ${name}` : `play the ping from ${name}`}
            hint={playback.loading ? 'downloading and decrypting' : 'decrypted on this device'}
            onPress={playback.toggle}
            haptic="light"
            style={{
              width: 40,
              height: 40,
              borderRadius: theme.radius.full,
              backgroundColor: theme.colors.surfaceElevated,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Mark name={playback.playing ? 'pause' : 'play'} size={20} color={theme.colors.primary} />
          </PressableScale>
        )}
      </View>
      <AmplitudeBars values={message.waveform} color={playback.playing ? theme.colors.primary : theme.colors.secondary} />
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
        {playback.loading
          ? 'Downloading and decrypting on this device…'
          : playback.error
            ? playback.error
            : 'A Ping plays only after it is decrypted on this device; the server never sees the audio.'}
      </Text>
    </Card>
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
  friendGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, justifyContent: 'flex-start' },
  center: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg },
  pingCircle: { width: 144, height: 144, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  pingInner: { alignItems: 'center', justifyContent: 'center', gap: spacing.xs + 2, padding: spacing.md },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touch.minTarget + 4,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  kindChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md - 2,
    gap: spacing.xs,
    minHeight: touch.minTarget + 4,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.md,
  },
});