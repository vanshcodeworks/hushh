/**
 * Walkie: hold-to-talk over a live session.
 *
 * The rollout state is read from @hushh/config, never assumed. Walkie's live
 * low-latency session and its delivery job are not implemented in this build, so
 * the screen says that plainly — and then does the part that IS real: a genuine
 * hold-to-talk Ping, recorded, encrypted on this device and queued in the
 * offline-safe outbox. Pings are only ever labelled with their true queue
 * state, so a queued ping is never shown as delivered.
 *
 * The visual treatment is the Stitch "Tactile Bento" walkie screen: a
 * 208px hold-to-talk circle with a 4px primary ring, a contact selector pill,
 * and a bento footer card of recent pings. Nothing on it pretends to be a live
 * channel.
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
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '~/theme';
import { radius, spacing, touch } from '~/theme/tokens';
import { fireHaptic, Icon, useReducedMotion } from '~/design';
import { LoadingBlock, NoticeBanner, routeParam, unavailableMessage, useResource } from './_layout';
import { startCall } from '~/services/calls';
import { listContacts } from '~/services/contacts';
import { deliveryLabel, flushOutbox, listUnsent } from '~/services/outbox';
import { errorMessage } from '~/services/api-client';
import {
  PING_DEFAULT_EXPIRY_MS,
  PING_MAX_MS,
  PING_MIN_MS,
  sendVoiceMessage,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import type { Contact } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local chrome (design tokens only)
 * ------------------------------------------------------------------ */

/** `m:ss`, tabular. */
function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

type MarkName =
  | 'arrow-back'
  | 'check'
  | 'expand-more'
  | 'lock'
  | 'person-add'
  | 'phone'
  | 'radio'
  | 'wave';

function Mark({ name, size = 24, color }: { name: MarkName; size?: number; color: string }): React.ReactElement {
  switch (name) {
    case 'arrow-back':
      return <Icon name="chevron-left" color={color} size={size} strokeWidth={1.9} />;
    case 'check':
      return <Icon name="check" color={color} size={size} strokeWidth={2.1} />;
    case 'lock':
      return <Icon name="lock" color={color} size={size} strokeWidth={1.9} />;
    case 'phone':
      return <Icon name="phone" color={color} size={size} strokeWidth={1.9} />;
    case 'radio':
      return <Icon name="radio" color={color} size={size} strokeWidth={1.9} />;
    case 'wave':
      return <Icon name="wave" color={color} size={size} strokeWidth={2} />;
    case 'expand-more':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
          <Path d="m6 9.5 6 6 6-6" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      );
    case 'person-add':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
          <Path d="M9.5 7.5a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z" stroke={color} strokeWidth={1.7} fill="none" />
          <Path
            d="M3.5 20.5v-1.3A5.4 5.4 0 0 1 15.4 19.2v1.3"
            stroke={color}
            strokeWidth={1.7}
            strokeLinecap="round"
            fill="none"
          />
          <Path d="M18 14v6M15 17h6" stroke={color} strokeWidth={1.7} strokeLinecap="round" fill="none" />
        </Svg>
      );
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
        if (disabled) return;
        animate(theme.tapScale);
        if (haptic !== 'none') fireHaptic(haptic);
      }}
      onPressOut={() => animate(1)}
      onPress={() => {
        if (!disabled) onPress();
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

function Avatar({
  displayName,
  avatarUrl,
  size = 36,
}: {
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
}): React.ReactElement {
  const theme = useTheme();
  const initial = useMemo(() => (displayName.trim()[0] ?? '?').toUpperCase(), [displayName]);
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
          ...theme.typography['label-sm'],
          color: theme.colors.onSurfaceElevated,
          fontSize: Math.round(size / 2.6),
        }}
      >
        {initial}
      </Text>
    </View>
  );
}

/** Five bars, the Stitch recent-ping waveform. Static: queued audio is silent. */
function PingWave({ values, color }: { values?: readonly number[]; color: string }): React.ReactElement {
  const theme = useTheme();
  const bars = useMemo(() => {
    const heights = [8, 16, 20, 12, 8];
    return heights.map((height, index) => ({
      height,
      level: values && values.length > 0 ? Math.max(0.18, Math.min(1, values[index % values.length] ?? 0.2)) : 1,
    }));
  }, [values]);
  return (
    <View accessibilityRole="image" accessibilityLabel="ping waveform" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 20 }}>
      {bars.map((bar, index) => (
        <View
          key={`bar-${index}`}
          style={{
            width: 4,
            height: bar.height * bar.level,
            borderRadius: theme.radius.full,
            backgroundColor: color,
          }}
        />
      ))}
    </View>
  );
}

/** The push-to-talk circle: 208px, 4px primary ring, honest state copy. */
function HoldToTalk({
  onHold,
  onRelease,
  onLock,
  onCancel,
  onSend,
  state,
  durationMs,
  label,
  disabled,
}: {
  onHold: () => void;
  onRelease: () => void;
  onLock: () => void;
  onCancel: () => void;
  onSend: () => void;
  state: 'idle' | 'recording' | 'locked' | 'sending';
  durationMs: number;
  label: string;
  disabled: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const live = state === 'recording' || state === 'locked';
  const [breath] = useState(() => new Animated.Value(0));

  React.useEffect(() => {
    if (!live || reduced) {
      breath.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: theme.motion.callPulse.duration,
          easing: Easing.bezier(
            theme.motion.callPulse.easing[0],
            theme.motion.callPulse.easing[1],
            theme.motion.callPulse.easing[2],
            theme.motion.callPulse.easing[3],
          ),
          useNativeDriver: true,
        }),
        Animated.timing(breath, { toValue: 0, duration: 1, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => {
      animation.stop();
      breath.setValue(0);
    };
  }, [live, reduced, breath, theme.motion.callPulse]);

  const heading = live
    ? state === 'locked'
      ? 'hands-free'
      : 'speaking…'
    : state === 'sending'
      ? 'sending…'
      : 'hold to talk';
  const sub = live
    ? formatDuration(durationMs)
    : state === 'sending'
      ? 'encrypting on this device'
      : 'release to send';

  const background = live ? theme.colors.irisGlow : theme.colors.surface;
  const foreground = live ? theme.colors.onPrimary : theme.colors.primary;
  const textColor = live ? theme.colors.onPrimary : theme.colors.onSurface;
  const subColor = live ? theme.colors.onPrimary : theme.colors.onSurfaceVariant;

  return (
    <View style={{ alignItems: 'center', gap: theme.spacing.lg }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="hold and talk, release to send, long press to lock hands-free"
        accessibilityState={{ busy: live, disabled }}
        disabled={disabled}
        onPressIn={() => {
          if (!disabled) {
            fireHaptic('medium');
            onHold();
          }
        }}
        onPressOut={() => {
          if (state === 'recording') onRelease();
        }}
        onLongPress={() => {
          if (!disabled) onLock();
        }}
      >
        <Animated.View
          style={{
            width: 208,
            height: 208,
            borderRadius: theme.radius.full,
            borderWidth: 4,
            borderColor: theme.colors.primary,
            backgroundColor: background,
            alignItems: 'center',
            justifyContent: 'center',
            gap: theme.spacing.sm,
            opacity: live ? breath.interpolate({ inputRange: [0, 1], outputRange: [1, 0.9] }) : 1,
            transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.02] }) }],
          }}
        >
          <Mark name="radio" size={48} color={foreground} />
          <Text allowFontScaling style={{ ...theme.typography['headline-md'], color: textColor }}>
            {heading}
          </Text>
          <Text
            allowFontScaling
            style={{ ...theme.typography['mono-sm'], color: subColor, fontVariant: ['tabular-nums'] }}
          >
            {sub}
          </Text>
        </Animated.View>
      </Pressable>
      {state === 'recording' || state === 'locked' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
          <PressableScale
            label="cancel this take"
            onPress={onCancel}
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
            label="send this ping now"
            onPress={onSend}
            haptic="medium"
            style={{
              minHeight: touch.minTarget,
              paddingHorizontal: theme.spacing.lg,
              borderRadius: theme.radius.full,
              backgroundColor: theme.colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onPrimary }}>
              send
            </Text>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

/** Recipient picker: a sheet, so the screen never needs a dead control. */
function ContactSheet({
  visible,
  contacts,
  selectedId,
  busy,
  onPick,
  onCall,
  onClose,
}: {
  visible: boolean;
  contacts: readonly Contact[];
  selectedId: string;
  busy: boolean;
  onPick: (contact: Contact) => void;
  onCall: (contact: Contact) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const theme = useTheme();
  if (!visible) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', zIndex: 10 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="close the contact list"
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
          maxHeight: '72%',
        }}
      >
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          talk to
        </Text>
        <ScrollView contentContainerStyle={{ gap: theme.spacing.sm }}>
          {contacts.map((contact) => (
            <View
              key={contact.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.md,
                borderWidth: 1,
                borderColor: selectedId === contact.userId ? theme.colors.primary : theme.colors.outlineVariant,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.lg,
                padding: theme.spacing.md,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`aim the mic at ${contact.displayName}`}
                accessibilityState={{ selected: selectedId === contact.userId }}
                disabled={busy}
                onPress={() => onPick(contact)}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}
              >
                <Avatar displayName={contact.displayName} size={36}  />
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
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`call ${contact.displayName} instead of walkie`}
                disabled={busy}
                onPress={() => onCall(contact)}
                style={{
                  minHeight: touch.minTarget,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.radius.full,
                  borderWidth: 1,
                  borderColor: theme.colors.outlineVariant,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                  call
                </Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function WalkieRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const contacts = useResource(['contacts'], listContacts);
  const unsent = useResource(['outbox', 'unsent'], listUnsent);

  const params = useLocalSearchParams();
  const walkieState = stateOf('FEATURE_WALKIE');
  const available = walkieState === 'available';

  const [recipientId, setRecipientId] = useState(routeParam(params.contactId));
  const [expireHour, setExpireHour] = useState(false);
  const [calling, setCalling] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [picking, setPicking] = useState(false);

  const list = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => list.find((contact) => contact.userId === recipientId) ?? null,
    [list, recipientId],
  );
  const pendingPings = useMemo(
    () => (unsent.data ?? []).filter((row) => row.kind === 'ping'),
    [unsent.data],
  );

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (!recipient) {
        setNotice({ text: 'Choose who you are talking to first.', tone: 'warn' });
        return;
      }
      setSending(true);
      try {
        const outcome = await sendVoiceMessage(recording, {
          kind: 'ping',
          recipientId: recipient.userId,
          expiresAt: expireHour ? new Date(Date.now() + PING_DEFAULT_EXPIRY_MS).toISOString() : undefined,
        });
        setNotice({
          text: outcome.queued
            ? `Ping to ${recipient.displayName} queued on this device — ${outcome.label}.`
            : `Ping to ${recipient.displayName} ${outcome.label.toLowerCase()}.`,
          tone: 'info',
        });
        unsent.reload();
      } catch (cause) {
        setNotice({ text: errorMessage(cause), tone: 'warn' });
      } finally {
        setSending(false);
      }
    },
    [expireHour, recipient, unsent],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: 'FEATURE_PINGS',
    featureName: 'Pings',
    minMs: PING_MIN_MS,
    maxMs: PING_MAX_MS,
    label: 'A ping',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = sending || calling;
  const live = recorder.state === 'recording' || recorder.state === 'locked';

  const startCallWith = async (contact: Contact): Promise<void> => {
    setCalling(true);
    setNotice(null);
    try {
      const call = await startCall({ calleeId: contact.userId });
      router.push(`/call/${call.id}`);
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setCalling(false);
    }
  };

  const retryQueue = async (): Promise<void> => {
    try {
      const result = await flushOutbox();
      unsent.reload();
      setNotice({
        text:
          result.sent > 0
            ? `Sent ${result.sent} queued ping${result.sent === 1 ? '' : 's'} from this device.`
            : result.attempted > 0
              ? `Tried ${result.attempted} queued ping${result.attempted === 1 ? '' : 's'}; ${result.failed} still failing.`
              : 'Nothing to retry right now.',
        tone: 'info',
      });
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    }
  };

  const latest = pendingPings[0];
  const latestLabel = latest
    ? `${recipient?.displayName ?? 'queued'} · ${formatDuration(latest.duration_ms)}`
    : recipient
      ? `${recipient.displayName} · mic aimed`
      : 'nothing queued';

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
          Walkie
        </Text>
        <PressableScale
          label="open your circle"
          onPress={() => router.push('/(main)/circle')}
          haptic="light"
          style={[styles.iconButton, { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.outlineVariant }]}
        >
          <Mark name="person-add" size={20} color={theme.colors.onSurface} />
        </PressableScale>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]}>
        {/* ---- Contact selector + the big hold-to-talk control ---- */}
        <View style={styles.center}>
          <PressableScale
            label={recipient ? `talking to ${recipient.displayName}. change who you are talking to` : 'choose who you are talking to'}
            hint="opens your circle"
            disabled={busy}
            onPress={() => setPicking(true)}
            style={[styles.selector, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface }]}
          >
            <Avatar displayName={recipient?.displayName ?? 'pick a contact'} size={36} />
            <View style={{ gap: 2 }}>
              <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                {recipient?.displayName ?? 'choose a contact'}
              </Text>
              <Text
                allowFontScaling
                style={{
                  ...theme.typography['mono-sm'],
                  color: available ? theme.colors.success : theme.colors.onSurfaceVariant,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {available ? 'Connected · Live channel' : 'No live channel · Pings only'}
              </Text>
            </View>
            <Mark name="expand-more" size={20} color={theme.colors.onSurfaceVariant} />
          </PressableScale>

          <HoldToTalk
            state={recorder.state}
            durationMs={recorder.durationMs}
            label={recipient ? `hold to send a ping to ${recipient.displayName}` : 'choose a contact first'}
            disabled={busy || !recipient}
            onHold={() => {
              if (!recipient) {
                setNotice({
                  text: 'Pick a contact first — a take recorded with nobody to encrypt it for cannot be saved.',
                  tone: 'warn',
                });
                return;
              }
              void recorder.start();
            }}
            onRelease={() => {
              void recorder.send();
            }}
            onLock={recorder.lock}
            onCancel={recorder.cancel}
            onSend={() => void recorder.send()}
          />

          <Text
            allowFontScaling
            style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center', maxWidth: 320 }}
          >
            Hold the circle and talk; release to send. {Math.round(PING_MIN_MS / 1000)}–{Math.round(PING_MAX_MS / 1000)} seconds.
            Long-press to lock the recording hands-free, then tap send.
          </Text>

          <PressableScale
            label={expireHour ? 'ping expires after one hour. tap to keep it' : 'expire this ping after one hour'}
            hint="optional self-destruct for the ping you record next"
            selected={expireHour}
            disabled={busy}
            onPress={() => setExpireHour((value) => !value)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.sm,
              minHeight: touch.minTarget,
              paddingHorizontal: theme.spacing.lg,
              borderRadius: theme.radius.full,
              borderWidth: 1,
              borderColor: expireHour ? theme.colors.primary : theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
            }}
          >
            {expireHour ? <Mark name="check" size={16} color={theme.colors.primary} /> : <Mark name="lock" size={16} color={theme.colors.onSurfaceVariant} />}
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: expireHour ? theme.colors.primary : theme.colors.onSurfaceVariant }}>
              {expireHour ? 'expires in 1 hour' : 'expire after 1 hour'}
            </Text>
          </PressableScale>

          {!recipient ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center', maxWidth: 320 }}>
              Tap the contact pill above to aim the mic. Nothing is recorded until you hold the circle.
            </Text>
          ) : null}

          <NoticeBanner text={noticeText} tone={noticeTone} />
          {recorder.micBlocked ? (
            <NoticeBanner
              tone="warn"
              text="Microphone access is blocked in system settings. Open HUSSH settings to change it; recording stays disabled until you do."
            />
          ) : null}
        </View>

        {/* ---- Rollout honesty ---- */}
        <Card>
          <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
            {available ? 'walkie is live' : 'the live session is not implemented yet'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            {available
              ? 'Hold the record button in a conversation for the same hands-free flow; Walkie adds a persistent low-latency session on top of it.'
              : `${unavailableMessage('FEATURE_WALKIE', 'Walkie')} No microphone session is started here. What does work is a real hold-to-talk Ping: 2–10 seconds, encrypted on this device, queued and sent on reconnect when you are offline.`}
          </Text>
        </Card>

        {/* ---- Recent pings (honest queue state, never "delivered") ---- */}
        <Card>
          <View style={styles.cardHeaderRow}>
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Recent Pings
            </Text>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, fontVariant: ['tabular-nums'] }}>
              {latestLabel}
            </Text>
          </View>

          {pendingPings.length === 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
              No pings queued. Hold the circle above and your first Ping — 2–10 seconds, encrypted on this device —
              appears here until the server accepts it.
            </Text>
          ) : (
            pendingPings.slice(0, 4).map((row) => (
              <PressableScale
                key={row.id}
                label={`ping to ${recipient?.displayName ?? 'your circle'}, ${deliveryLabel(row)}. tap to retry sending queued pings`}
                onPress={() => {
                  void retryQueue();
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.md,
                  padding: theme.spacing.md,
                  paddingVertical: 10,
                  borderRadius: theme.radius.lg,
                }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: theme.radius.full,
                    backgroundColor: theme.colors.secondary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Mark name="wave" size={18} color={theme.colors.onSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <PingWave values={[]} color={theme.colors.secondary} />
                </View>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurface, fontVariant: ['tabular-nums'] }}>
                  {formatDuration(row.duration_ms)}
                </Text>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant, maxWidth: 120 }}>
                  {deliveryLabel(row)}
                </Text>
              </PressableScale>
            ))
          )}

          {pendingPings.length > 0 ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Queued pings leave this device only after the server accepts them. Nothing here is delivered yet.
            </Text>
          ) : null}
        </Card>

        {/* ---- Contacts: aim the mic, or fall back to a real call ---- */}
        <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}>
          talk to
        </Text>

        {contacts.loading ? <LoadingBlock rows={3} /> : null}
        {!contacts.loading && contacts.offline ? (
          <NoticeCard
            tone="offline"
            title="offline"
            message="You are offline, so your circle cannot be loaded. Recording a Ping still works; it is queued until you reconnect."
            actionLabel="retry"
            onAction={contacts.reload}
          />
        ) : null}
        {!contacts.loading && !contacts.offline && contacts.error ? (
          <NoticeCard tone="error" title="circle failed to load" message={contacts.error} actionLabel="retry" onAction={contacts.reload} />
        ) : null}
        {!contacts.loading && !contacts.offline && !contacts.error && list.length === 0 ? (
          <NoticeCard
            tone="empty"
            title="no one to talk to"
            message="Add a contact, then use an encrypted call or a private room until Walkie ships."
            actionLabel="open circle"
            onAction={() => router.push('/(main)/circle')}
          />
        ) : null}

        {list.map((contact) => (
          <View
            key={contact.id}
            style={[
              styles.row,
              {
                borderColor: recipient?.id === contact.id ? theme.colors.primary : theme.colors.outlineVariant,
                backgroundColor: theme.colors.surface,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`aim the mic at ${contact.displayName}`}
              accessibilityState={{ selected: recipient?.id === contact.id }}
              disabled={busy}
              onPress={() => {
                setRecipientId(contact.userId);
                setNotice(null);
              }}
              style={styles.rowMain}
            >
              <Avatar displayName={contact.displayName} size={44}  />
              <View style={{ flex: 1, gap: 2 }}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                  {contact.displayName}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  {recipient?.id === contact.id ? 'mic aimed here' : 'ping target'}
                </Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`call ${contact.displayName} instead of walkie`}
              disabled={busy}
              onPress={() => void startCallWith(contact)}
              style={styles.rowAction}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                call
              </Text>
            </Pressable>
          </View>
        ))}

        <PressableScale
          label="open private rooms"
          onPress={() => router.push('/rooms')}
          style={[styles.wideGhost, { borderColor: theme.colors.secondary }]}
        >
          <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.secondary }}>
            open private rooms ({stateOf('FEATURE_PRIVATE_ROOMS')})
          </Text>
        </PressableScale>
      </ScrollView>

      <ContactSheet
        visible={picking}
        contacts={list}
        selectedId={recipientId}
        busy={busy}
        onPick={(contact) => {
          setRecipientId(contact.userId);
          setPicking(false);
          setNotice(null);
        }}
        onCall={(contact) => {
          setPicking(false);
          void startCallWith(contact);
        }}
        onClose={() => setPicking(false)}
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
  center: { alignItems: 'center', gap: spacing.xl, paddingVertical: spacing['2xl'] },
  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderWidth: 1,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowAction: { minHeight: touch.minTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
  wideGhost: {
    minHeight: touch.minTarget + 8,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
});
