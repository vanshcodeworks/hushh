/**
 * Capsules: scheduled Drops. Record → recipient → schedule → list. List,
 * reschedule and cancel are real service calls; a new capsule records real
 * audio, encrypts it on this device, uploads the ciphertext and creates the
 * capsule with the device's IANA timezone. There is no offline queue for
 * capsules — the screen says so instead of pretending a recording made offline
 * will arrive on time.
 *
 * Visual system: "Tactile Bento" — see
 * docs/design/stitch/k._capsules_scheduled_voice/code.html.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { stateOf } from '@hushh/config';
import type { Capsule, Contact } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import {
  isCryptoAvailable,
  unavailableMessage,
  useOnline,
  useResource,
} from './_layout';
import { createCapsule, deleteCapsule, listCapsules, updateCapsule } from '~/services/capsules';
import { listContacts } from '~/services/contacts';
import { uuid } from '~/services/uuid';
import { errorMessage } from '~/services/api-client';
import {
  CAPSULE_MAX_MS,
  CAPSULE_MIN_MS,
  uploadEncryptedAudio,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';
import type { VoiceButtonState } from '~/components/VoiceButton';

/* ------------------------------------------------------------------ *
 * Tactile Bento primitives
 * ------------------------------------------------------------------ */

type Tone = 'neutral' | 'primary' | 'secondary' | 'danger' | 'success' | 'elevated';

function toneOf(theme: Theme, tone: Tone): { background: string; foreground: string; border: string } {
  switch (tone) {
    case 'primary':
      return { background: theme.colors.primary, foreground: theme.colors.onPrimary, border: theme.colors.primary };
    case 'secondary':
      return { background: theme.colors.secondary, foreground: theme.colors.onSecondary, border: theme.colors.secondary };
    case 'danger':
      return { background: theme.colors.error, foreground: theme.colors.onError, border: theme.colors.error };
    case 'success':
      return { background: theme.colors.success, foreground: theme.colors.onSuccess, border: theme.colors.success };
    case 'elevated':
      return {
        background: theme.colors.surfaceElevated,
        foreground: theme.colors.onSurfaceElevated,
        border: theme.colors.outlineVariant,
      };
    default:
      return {
        background: theme.colors.surface,
        foreground: theme.colors.onSurface,
        border: theme.colors.outlineVariant,
      };
  }
}

function Tappable({
  onPress,
  disabled = false,
  label,
  hint,
  role = 'button',
  selected,
  checked,
  style,
  children,
  haptic = 'light',
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  role?: 'button' | 'checkbox' | 'radio' | 'tab' | 'switch';
  selected?: boolean;
  checked?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  haptic?: 'light' | 'selection' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected, checked }}
      disabled={disabled}
      onPress={() => {
        if (haptic !== 'none') fireHaptic(haptic);
        onPress();
      }}
      style={({ pressed }) => [
        style,
        pressed && !disabled ? { opacity: 0.9, transform: [{ scale: theme.tapScale }] } : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

function Pill({
  label,
  tone = 'neutral',
  onPress,
  disabled = false,
  accessibilityLabel,
  leading,
  minHeight = 36,
  flex = false,
}: {
  label: string;
  tone?: Tone;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  leading?: IconName;
  minHeight?: number;
  flex?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  const body = (
    <>
      {leading ? <Icon name={leading} color={colors.foreground} size={16} /> : null}
      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: colors.foreground }}>
        {label}
      </Text>
    </>
  );
  const style: StyleProp<ViewStyle> = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    minHeight,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    flex: flex ? 1 : undefined,
  };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Tappable
      label={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={[style, disabled ? { opacity: 0.45 } : null]}
    >
      {body}
    </Tappable>
  );
}

function IconCircle({
  icon,
  label,
  tone = 'neutral',
  onPress,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  tone?: Tone;
  onPress: () => void;
  disabled?: boolean;
}): React.ReactElement {
  const theme = useTheme();
  const colors = toneOf(theme, tone);
  return (
    <Tappable
      label={label}
      disabled={disabled}
      onPress={onPress}
      style={[
        {
          width: 40,
          height: 40,
          borderRadius: theme.radius.full,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        },
        disabled ? { opacity: 0.45 } : null,
      ]}
    >
      <Icon name={icon} color={colors.foreground} size={20} />
    </Tappable>
  );
}

function Avatar({
  displayName,
  size = 44,
  verified = false,
  ring,
}: {
  displayName: string;
  /** Accepted for the shared avatar API; the list endpoints do not carry it. */
  avatarUrl?: string | null;
  size?: number;
  verified?: boolean;
  ring?: Tone;
}): React.ReactElement {
  const theme = useTheme();
  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  const radius = size / 2;
  const ringTone = toneOf(theme, ring ?? 'neutral');
  const ringWidth = ring && ring !== 'neutral' ? 2 : verified ? 2 : 0;
  const ringColor = ring && ring !== 'neutral' ? ringTone.border : verified ? theme.colors.primary : 'transparent';
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${displayName}${verified ? ', verified identity' : ''}`}
      style={{ width: size, height: size }}
    >
      {/*
        Avatars are rendered from the initials, not from a remote picture: a
        contact's avatar is private data and the list endpoint does not carry
        it, so a placeholder would be a lie about what the server returned.
      */}
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          borderWidth: ringWidth,
          borderColor: ringColor,
          backgroundColor: theme.colors.surfaceElevated,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurfaceElevated }}>
          {initial}
        </Text>
      </View>
    </View>
  );
}

/** Inline alert / info strip: the only notice affordance on this screen. */
function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' }): React.ReactElement | null {
  const theme = useTheme();
  if (!text) return null;
  const border = tone === 'warn' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole="alert"
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.md,
        padding: theme.spacing.md,
      }}
    >
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurface }}>
        {text}
      </Text>
    </View>
  );
}

/** Hairline card: 1px outline-variant on `surface`. */
function Card({
  style,
  children,
  borderColor,
}: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  borderColor?: string;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      style={[
        {
          borderWidth: 1,
          borderColor: borderColor ?? theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.xl,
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

/** The record control: 72px primary circle, duration in mono underneath. */
function RecordButton({
  state,
  durationMs,
  label,
  onPressIn,
  onPressOut,
  onLongPress,
  onCancel,
  onSend,
}: {
  state: VoiceButtonState;
  durationMs: number;
  label: string;
  onPressIn: () => void;
  onPressOut: () => void;
  onLongPress: () => void;
  onCancel: () => void;
  onSend: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const recording = state === 'recording' || state === 'locked';
  const accent = recording ? theme.colors.error : theme.colors.primary;
  const foreground = theme.colors.onPrimary;
  return (
    <View style={{ alignItems: 'center', gap: theme.spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: state === 'sending' }}
        onPressIn={() => {
          fireHaptic('medium');
          onPressIn();
        }}
        onPressOut={onPressOut}
        onLongPress={() => {
          fireHaptic('medium');
          onLongPress();
        }}
        delayLongPress={400}
        style={({ pressed }) => [
          {
            width: 72,
            height: 72,
            borderRadius: theme.radius.full,
            backgroundColor: accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: state === 'sending' ? 0.6 : pressed ? 0.9 : 1,
            transform: [{ scale: pressed ? theme.tapScale : 1 }],
          },
        ]}
      >
        <Icon name={recording ? 'stop' : 'mic'} color={foreground} size={26} />
      </Pressable>
      <Text allowFontScaling style={{ ...theme.typography['mono-md'], color: theme.colors.onSurfaceVariant }}>
        {recording || state === 'sending'
          ? formatDuration(durationMs)
          : `hold to record · ${Math.round(CAPSULE_MIN_MS / 1000)}–${Math.round(CAPSULE_MAX_MS / 1000)}s`}
      </Text>
      {recording ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
          <Pill label="cancel take" tone="neutral" onPress={onCancel} />
          <Pill label="send capsule now" tone="primary" onPress={onSend} />
        </View>
      ) : null}
    </View>
  );
}

/** Metering bars while a take is in flight. */
function Levels({ values }: { values: readonly number[] }): React.ReactElement {
  const theme = useTheme();
  if (values.length === 0) return <></>;
  return (
    <View
      accessibilityLabel="recording level"
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 28 }}
    >
      {values.slice(-28).map((value, index) => (
        <View
          key={index}
          style={{
            width: 3,
            height: Math.max(3, Math.round(value * 28)),
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.primary,
          }}
        />
      ))}
    </View>
  );
}

function Skeleton({ height = 72 }: { height?: number }): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel="loading"
      style={{
        height,
        borderRadius: theme.radius.xl,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        backgroundColor: theme.colors.surfaceElevated,
      }}
    />
  );
}

function StateCard({
  title,
  message,
  tone = 'neutral',
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  tone?: 'neutral' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const border = tone === 'error' ? theme.colors.error : theme.colors.outline;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      style={{
        borderWidth: 1,
        borderColor: border,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius['2xl'],
        padding: theme.spacing.xl,
        gap: theme.spacing.sm,
        alignItems: 'center',
      }}
    >
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography['title-md'], color: theme.colors.onSurface, textAlign: 'center' }}
      >
        {title}
      </Text>
      <Text
        allowFontScaling
        style={{
          ...theme.typography['body-md'],
          color: theme.colors.onSurfaceVariant,
          textAlign: 'center',
          maxWidth: 320,
        }}
      >
        {message}
      </Text>
      {actionLabel && onAction ? <Pill label={actionLabel} tone="primary" onPress={onAction} minHeight={44} /> : null}
    </View>
  );
}

/** Bottom sheet with the sheetEnter curve; no external dependency. */
function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}): React.ReactElement | null {
  const theme = useTheme();
  if (!visible) return null;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdropWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="close"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.onBackground, opacity: 0.5 }]}
        />
        <View
          style={{
            backgroundColor: theme.colors.background,
            borderTopLeftRadius: theme.radius['2xl'],
            borderTopRightRadius: theme.radius['2xl'],
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            padding: theme.spacing.xl,
            gap: theme.spacing.md,
            maxHeight: '80%',
          }}
        >
          <View style={styles.sheetHeader}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground }}
            >
              {title}
            </Text>
            <IconCircle icon="close" label="close" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ gap: theme.spacing.sm, paddingBottom: theme.spacing.xl }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Formatting helpers
 * ------------------------------------------------------------------ */

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Tabular countdown to delivery, e.g. `6d 11h` / `3h 20m` / `2m 05s`. */
function countdownTo(target: number, now: number): string {
  const remaining = target - now;
  if (remaining <= 0) return 'unlocked';
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function timeOfDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function nextWeekIso(): string {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
}

/** The device's IANA zone; never guesses. Falls back to UTC and says so. */
function deviceTimezone(): { timezone: string; exact: boolean } {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof zone === 'string' && zone.length > 0) return { timezone: zone, exact: true };
  } catch {
    // Intl is unavailable in this runtime.
  }
  return { timezone: 'UTC', exact: false };
}

interface Notice {
  text: string;
  tone: 'info' | 'warn';
}

const MAX_STEP = { days: 365, hours: 23, minutes: 59 } as const;

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function CapsulesRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();
  const capsules = useResource(['capsules'], listCapsules);
  const contacts = useResource(['contacts'], listContacts);
  const cryptoReady = isCryptoAvailable();

  const [composing, setComposing] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [note, setNote] = useState('');
  const [days, setDays] = useState(1);
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const zone = useMemo(() => deviceTimezone(), []);
  const list = useMemo(() => capsules.data ?? [], [capsules.data]);
  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const recipient = useMemo(
    () => circle.find((contact) => contact.userId === recipientId) ?? null,
    [circle, recipientId],
  );

  const scheduled = useMemo(
    () =>
      list
        .filter((capsule) => capsule.status === 'scheduled')
        .sort((a, b) => new Date(a.deliverAt).getTime() - new Date(b.deliverAt).getTime()),
    [list],
  );
  const hero = scheduled[0];
  const rest = useMemo(() => {
    const others = hero ? list.filter((capsule) => capsule.id !== hero.id) : list;
    return [...others].sort((a, b) => new Date(b.deliverAt).getTime() - new Date(a.deliverAt).getTime());
  }, [list, hero]);

  const offsetMs = ((days * 24 + hours) * 60 + minutes) * 60 * 1000;
  const deliverAt = new Date(Date.now() + offsetMs);
  const deliverInFuture = deliverAt.getTime() > Date.now() + 30_000;

  /** Simple numeric picker: days clamp at 0, hours and minutes wrap. */
  const STEPS: readonly { label: string; value: number; setter: (next: number) => void; max: number; wrap: boolean }[] = [
    { label: 'days', value: days, setter: setDays, max: MAX_STEP.days, wrap: false },
    { label: 'hours', value: hours, setter: setHours, max: MAX_STEP.hours, wrap: true },
    { label: 'min', value: minutes, setter: setMinutes, max: MAX_STEP.minutes, wrap: true },
  ];

  const onCaptured = async (recording: EncryptedAudio): Promise<void> => {
    if (!recipient) {
      setNotice({ text: 'Choose a recipient before scheduling.', tone: 'warn' });
      return;
    }
    const capsuleId = uuid();
    setSending(true);
    try {
      // Step 1 of 2: the ciphertext object. If this succeeds and the capsule is
      // not created, the user is told exactly that — never "scheduled".
      const objectId = await uploadEncryptedAudio(recording.envelope, `capsule-${capsuleId}`);
      try {
        const capsule = await createCapsule({
          id: capsuleId,
          recipientId: recipient.userId,
          objectId,
          deliverAt: deliverAt.toISOString(),
          durationMs: recording.durationMs,
          waveform: recording.waveform,
          timezone: zone.timezone,
          note: note.trim().length > 0 ? note.trim() : undefined,
        });
        setNotice({
          text: `Scheduled: encrypted audio uploaded and the capsule delivers ${new Date(
            capsule.deliverAt,
          ).toLocaleString()} (${capsule.timezone}).`,
          tone: 'info',
        });
        setComposing(false);
        setNote('');
        capsules.reload();
      } catch (cause) {
        setNotice({
          text: `${errorMessage(cause)} — the encrypted audio was uploaded but the capsule was not created, so nothing is scheduled.`,
          tone: 'warn',
        });
      }
    } catch (cause) {
      setNotice({
        text: `${errorMessage(cause)} — nothing was uploaded or scheduled.`,
        tone: 'warn',
      });
    } finally {
      setSending(false);
    }
  };

  const recorder = useVoiceRecorder({
    recipientIds: () => (recipient ? [recipient.userId] : []),
    flag: 'FEATURE_CAPSULES',
    featureName: 'Scheduling a Capsule',
    minMs: CAPSULE_MIN_MS,
    maxMs: CAPSULE_MAX_MS,
    label: 'A capsule',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = sending || busyId !== null;

  const nudge = (
    value: number,
    setter: (next: number) => void,
    max: number,
    delta: number,
    wrap: boolean,
  ): void => {
    const next = value + delta;
    if (wrap) {
      const span = max + 1;
      setter(((next % span) + span) % span);
    } else {
      setter(Math.max(0, Math.min(max, next)));
    }
  };

  const reschedule = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await updateCapsule(capsule.id, { deliverAt: nextWeekIso() });
      capsules.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (capsule: Capsule): Promise<void> => {
    setBusyId(capsule.id);
    setNotice(null);
    try {
      await deleteCapsule(capsule.id);
      capsules.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const canCompose = cryptoReady && online;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + theme.spacing.lg }]} keyboardShouldPersistTaps="handled">
        {/* ---- Header ---- */}
        <View style={styles.header}>
          <IconCircle icon="chevron-left" label="back to home" tone="neutral" onPress={() => router.back()} />
          <Text
            allowFontScaling
            accessibilityRole="header"
            style={{ ...theme.typography['headline-md'], color: theme.colors.onBackground, flex: 1 }}
          >
            Capsules
          </Text>
          <IconCircle
            icon="plus"
            label={composing ? 'close the capsule composer' : 'schedule a new capsule'}
            tone="primary"
            disabled={!canCompose}
            onPress={() => {
              setComposing((value) => !value);
              recorder.clearNotice();
              setNotice(null);
            }}
          />
        </View>

        <Banner text={noticeText} tone={noticeTone} />

        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          rollout state: {stateOf('FEATURE_CAPSULES')} · device timezone: {zone.timezone}
          {zone.exact ? '' : ' (unresolved — UTC used)'}
        </Text>

        {/* ---- Availability ---- */}
        <Card>
          <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {cryptoReady ? 'scheduling is available' : 'scheduling is not available yet'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            {cryptoReady
              ? 'Record a capsule, choose a recipient and a delivery moment. The audio is encrypted on this device and uploaded as ciphertext; the capsule is created on the server immediately, so this needs the network.'
              : 'A Capsule carries encrypted audio. The crypto adapter is not exposed by this build, so new capsules cannot be created here. Existing ones can still be rescheduled or cancelled.'}
          </Text>
          {!cryptoReady ? (
            <Pill
              label="why can't I schedule?"
              accessibilityLabel="why scheduling is unavailable"
              onPress={() => setNotice({ text: unavailableMessage('FEATURE_CAPSULES', 'Scheduling a Capsule'), tone: 'warn' })}
            />
          ) : null}
          {!online ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.error }}>
              You are offline. Capsules cannot be scheduled or listed right now — recording below is disabled because
              there is no offline queue for capsules. Pings and Drops still queue locally.
            </Text>
          ) : null}
        </Card>

        {/* ---- Hero capsule ---- */}
        {capsules.loading ? (
          <Skeleton height={168} />
        ) : capsules.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Capsules cannot be loaded right now."
            actionLabel="retry"
            onAction={capsules.reload}
          />
        ) : capsules.error ? (
          <StateCard tone="error" title="capsules unavailable" message={capsules.error} actionLabel="retry" onAction={capsules.reload} />
        ) : hero ? (
          <Card
            style={{
              borderRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.lg,
            }}
          >
            <View style={styles.heroTop}>
              <Pill label="Scheduled" tone="elevated" leading="clock" />
              <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                {shortDate(hero.deliverAt)} · {timeOfDay(hero.deliverAt)}
              </Text>
            </View>

            <View style={styles.heroIdentity}>
              {(() => {
                const target = circle.find((contact) => contact.userId === hero.recipientId);
                return (
                  <Avatar
                    displayName={target?.displayName ?? 'unknown recipient'}
                    avatarUrl={target?.avatarUrl}
                    size={56}
                    verified={target?.verified}
                    ring="secondary"
                  />
                );
              })()}
              <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                <Text
                  allowFontScaling
                  accessibilityRole="header"
                  style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}
                >
                  For {circle.find((contact) => contact.userId === hero.recipientId)?.displayName ?? 'unknown'}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-md'], color: theme.colors.primary }}>
                  Unlocks in {countdownTo(new Date(hero.deliverAt).getTime(), now)} · {formatDuration(hero.durationMs)}
                </Text>
              </View>
            </View>

            <View style={styles.heroActions}>
              <Pill
                label={busyId === hero.id ? 'rescheduling…' : 'Reschedule'}
                accessibilityLabel={`reschedule the capsule for ${circle.find((contact) => contact.userId === hero.recipientId)?.displayName ?? 'unknown'} one week later`}
                disabled={busy}
                onPress={() => void reschedule(hero)}
                minHeight={44}
                flex
              />
              <Pill
                label="Cancel"
                tone="danger"
                accessibilityLabel="cancel this capsule"
                disabled={busy}
                onPress={() => void cancel(hero)}
                minHeight={44}
                flex
              />
            </View>
          </Card>
        ) : null}

        {/* ---- Composer: record → recipient → schedule ---- */}
        {composing && canCompose ? (
          <Card>
            <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}>
              new capsule
            </Text>

            <Tappable
              label="choose a recipient for the capsule"
              disabled={busy}
              onPress={() => setSheetOpen(true)}
              style={[
                styles.recipientRow,
                { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceElevated },
              ]}
            >
              {recipient ? (
                <Avatar displayName={recipient.displayName} avatarUrl={recipient.avatarUrl} size={40} verified={recipient.verified} />
              ) : (
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: theme.radius.full,
                    borderWidth: 1,
                    borderColor: theme.colors.outline,
                  }}
                />
              )}
              <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurfaceElevated }}>
                  {recipient?.displayName ?? 'choose a recipient'}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  {recipient ? `@${recipient.username}` : 'only accepted contacts can receive a capsule'}
                </Text>
              </View>
              <Icon name="chevron-right" color={theme.colors.onSurfaceVariant} size={20} />
            </Tappable>

            <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
              deliver in
            </Text>
            <View style={styles.stepperRow}>
              {STEPS.map((field) => (
                <View
                  key={field.label}
                  style={{
                    flex: 1,
                    gap: theme.spacing.xs,
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: theme.colors.outlineVariant,
                    backgroundColor: theme.colors.surfaceElevated,
                    borderRadius: theme.radius.md,
                    paddingVertical: theme.spacing.sm,
                  }}
                >
                  <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                    {field.label}
                  </Text>
                  <View style={styles.stepperControls}>
                    <Pill
                      label="−"
                      accessibilityLabel={`decrease ${field.label}`}
                      disabled={busy}
                      onPress={() => nudge(field.value, field.setter, field.max, -1, field.wrap)}
                      minHeight={36}
                    />
                    <Text
                      allowFontScaling
                      style={{
                        ...theme.typography['headline-md'],
                        color: theme.colors.onSurface,
                        minWidth: 36,
                        textAlign: 'center',
                      }}
                    >
                      {field.value}
                    </Text>
                    <Pill
                      label="+"
                      accessibilityLabel={`increase ${field.label}`}
                      disabled={busy}
                      onPress={() => nudge(field.value, field.setter, field.max, 1, field.wrap)}
                      minHeight={36}
                    />
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.presetRow}>
              <Pill
                label="in 1 hour"
                accessibilityLabel="deliver in one hour"
                disabled={busy}
                onPress={() => {
                  setDays(0);
                  setHours(1);
                  setMinutes(0);
                }}
              />
              <Pill
                label="in 1 week"
                accessibilityLabel="deliver in one week"
                disabled={busy}
                onPress={() => {
                  setDays(7);
                  setHours(0);
                  setMinutes(0);
                }}
              />
            </View>
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary }}>
              delivers {deliverAt.toLocaleString()} · {zone.timezone}
              {deliverInFuture ? '' : ' · too soon, pick a later moment'}
            </Text>

            <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
              note (optional, stays on the server)
            </Text>
            <TextInput
              accessibilityLabel="capsule note"
              allowFontScaling
              maxLength={120}
              editable={!busy}
              onChangeText={setNote}
              placeholder="what this capsule is, shown before it opens"
              placeholderTextColor={theme.colors.outline}
              value={note}
              style={[styles.input, { borderColor: theme.colors.outlineVariant, color: theme.colors.onSurface }]}
            />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              The note is metadata, not audio: it is never encrypted, so keep it non-identifying.
            </Text>

            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Record {Math.round(CAPSULE_MIN_MS / 1000)}–{Math.round(CAPSULE_MAX_MS / 1000)} seconds. The recording is
              encrypted on this device before anything is uploaded.
            </Text>

            {recorder.micBlocked ? (
              <Banner
                tone="warn"
                text="Microphone access is blocked in system settings. Open HUSSH settings to change it; recording stays disabled until you do."
              />
            ) : null}

            <View style={styles.recorder}>
              <RecordButton
                state={recorder.state}
                durationMs={recorder.durationMs}
                label={recipient ? `record a capsule for ${recipient.displayName}` : 'choose a recipient first'}
                onPressIn={() => {
                  if (!recipient) {
                    setNotice({
                      text: 'Choose a recipient first — a take recorded with nobody to encrypt it for cannot be saved.',
                      tone: 'warn',
                    });
                    return;
                  }
                  void recorder.start();
                }}
                onPressOut={() => {
                  void recorder.send();
                }}
                onLongPress={recorder.lock}
                onCancel={recorder.cancel}
                onSend={() => void recorder.send()}
              />
              <Levels values={recorder.levels} />
            </View>

            <Pill
              label={sending ? 'encrypting and uploading…' : 'schedule this capsule'}
              tone="primary"
              accessibilityLabel="upload and schedule the recorded capsule"
              disabled={busy || recorder.state === 'idle' || !recipient || !deliverInFuture}
              onPress={() => {
                void recorder.send();
              }}
              minHeight={52}
              flex
            />
            {!recipient ? (
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                Choose a recipient to enable scheduling.
              </Text>
            ) : null}
          </Card>
        ) : null}

        {/* ---- Remaining capsules ---- */}
        {!capsules.loading && !capsules.offline && !capsules.error && list.length === 0 ? (
          <StateCard
            title="no capsules"
            message="A Capsule is a Drop that arrives at an exact moment, in the recipient's timezone."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : null}

        {rest.map((capsule) => {
          const target = circle.find((contact) => contact.userId === capsule.recipientId);
          const scheduledState = capsule.status === 'scheduled';
          return (
            <View
              key={capsule.id}
              style={[
                styles.listRow,
                { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surface },
              ]}
            >
              <View style={styles.listIdentity}>
                <Avatar
                  displayName={target?.displayName ?? 'unknown'}
                  avatarUrl={target?.avatarUrl}
                  size={44}
                  verified={target?.verified}
                />
                <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                    {capsule.note ?? 'scheduled drop'} · {capsule.status}
                  </Text>
                  <Text
                    allowFontScaling
                    numberOfLines={1}
                    style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                  >
                    {shortDate(capsule.deliverAt)} · {timeOfDay(capsule.deliverAt)} · {formatDuration(capsule.durationMs)}
                    {capsule.deliveredAt ? ` · delivered ${shortDate(capsule.deliveredAt)}` : ''}
                  </Text>
                </View>
              </View>
              <View style={{ alignItems: 'flex-end', gap: theme.spacing.xs }}>
                {scheduledState ? (
                  <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.secondary }}>
                    in {countdownTo(new Date(capsule.deliverAt).getTime(), now)}
                  </Text>
                ) : null}
                <Pill
                  label={capsule.status === 'cancelled' || capsule.status === 'delivered' ? capsule.status : 'cancel'}
                  tone={scheduledState ? 'neutral' : 'elevated'}
                  accessibilityLabel={`cancel the capsule scheduled for ${target?.displayName ?? 'unknown'}`}
                  disabled={busy || !scheduledState}
                  onPress={() => void cancel(capsule)}
                />
              </View>
            </View>
          );
        })}

        <View style={{ height: theme.spacing.xl }} />
      </ScrollView>

      {/* ---- Footer ---- */}
      <View
        style={[
          styles.footer,
          { backgroundColor: theme.colors.background, borderTopColor: theme.colors.outlineVariant },
        ]}
      >
        <Pill
          label="Record a Capsule"
          tone="primary"
          leading="mic"
          accessibilityLabel="record a capsule"
          disabled={!canCompose || busy}
          onPress={() => {
            setComposing(true);
            recorder.clearNotice();
            setNotice(null);
          }}
          minHeight={56}
          flex
        />
      </View>

      {/* ---- Recipient sheet ---- */}
      <Sheet visible={sheetOpen} title="deliver to" onClose={() => setSheetOpen(false)}>
        {circle.length === 0 ? (
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            You have no contacts yet. Scan someone's invite QR to add them, then schedule a capsule.
          </Text>
        ) : (
          circle.map((contact: Contact) => (
            <Tappable
              key={contact.id}
              label={`choose ${contact.displayName}`}
              onPress={() => {
                setRecipientId(contact.userId);
                setSheetOpen(false);
              }}
              style={[
                styles.sheetRow,
                {
                  borderColor: recipientId === contact.userId ? theme.colors.primary : theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            >
              <Avatar displayName={contact.displayName} avatarUrl={contact.avatarUrl} size={40} verified={contact.verified} />
              <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                  {contact.displayName}
                </Text>
                <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                  @{contact.username}
                  {contact.fingerprintChanged ? ' · identity changed — verify again' : ''}
                </Text>
              </View>
            </Tappable>
          ))
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16, flexGrow: 1 },
  header: { paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heroIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroActions: { flexDirection: 'row', gap: 8 },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
  },
  stepperRow: { flexDirection: 'row', gap: 8 },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  presetRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  recorder: { alignItems: 'center', gap: 12, paddingVertical: 4 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
  },
  listIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: 1 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backdropWrap: { flex: 1, justifyContent: 'flex-end' },
});