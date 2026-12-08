/**
 * Wave: short broadcast voice notes. The list, reactions and deletion are real
 * service calls. Posting records real audio, encrypts it on this device for the
 * chosen recipients' devices, uploads the ciphertext and creates the Wave with a
 * 24-hour default expiry.
 *
 * There is no offline queue for Waves, so this screen says that plainly and
 * disables the recorder while offline instead of accepting a recording that
 * could never be delivered.
 *
 * Visual system: "Tactile Bento" — see
 * docs/design/stitch/l._wave_voice_statuses/code.html.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import type { Contact, Wave } from '@hushh/contracts';
import { Icon, fireHaptic, type IconName } from '~/design';
import { useTheme, type Theme } from '~/theme';
import { isCryptoAvailable, useOnline, useResource } from './_layout';
import { createWave, deleteWave, listWaves, reactToWave } from '~/services/wave';
import { listContacts } from '~/services/contacts';
import { getMe } from '~/services/auth';
import { uuid } from '~/services/uuid';
import { errorMessage } from '~/services/api-client';
import {
  MAX_WAVE_RECIPIENTS,
  WAVE_DEFAULT_EXPIRY_MS,
  WAVE_MAX_MS,
  WAVE_MIN_MS,
  uploadEncryptedAudio,
  useVoiceRecorder,
  type EncryptedAudio,
} from '~/features/voice-send';

/* ------------------------------------------------------------------ *
 * Tactile Bento primitives
 * ------------------------------------------------------------------ */

const REACTIONS = ['❤️', '🔥', '😂'] as const;

const EXPIRY_OPTIONS: readonly { label: string; ms: number }[] = [
  { label: '1 hour', ms: 60 * 60 * 1000 },
  { label: '6 hours', ms: 6 * 60 * 60 * 1000 },
  { label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
];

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
  tone = 'elevated',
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

/** Initials avatar with the verified ring; Wave lists carry no avatar data. */
function Avatar({
  displayName,
  size = 44,
  verified = false,
  ring,
}: {
  displayName: string;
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
  );
}

/** Static waveform bars: a Wave's samples arrive with the ciphertext envelope. */
function Waveform({ values, height = 28 }: { values: readonly number[]; height?: number }): React.ReactElement {
  const theme = useTheme();
  if (values.length === 0) return <View style={{ height }} />;
  return (
    <View
      accessibilityLabel="waveform"
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height }}
    >
      {values.slice(-32).map((value, index) => (
        <View
          key={index}
          style={{
            width: 3,
            height: Math.max(3, Math.round(value * height)),
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.primary,
          }}
        />
      ))}
    </View>
  );
}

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

/* ------------------------------------------------------------------ *
 * Formatting helpers
 * ------------------------------------------------------------------ */

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** `18h`, `21h`, `4d` — the expiry chip copy in the Stitch spec. */
function expiryLabel(target: number, now: number): string {
  const remaining = target - now;
  if (remaining <= 0) return 'expired';
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

interface Notice {
  text: string;
  tone: 'info' | 'warn';
}

/**
 * Honest failure copy for a post. A schema mismatch on the *response* happens
 * after the server has already stored the Wave, so it must never be reported as
 * "nothing was posted" — it is reported as "posted, but unreadable here".
 */
function postFailureNotice(cause: unknown): Notice {
  const message = errorMessage(cause);
  if (/Unexpected server response|INVALID_RESPONSE/i.test(message)) {
    return {
      text: `${message} — the server may already have accepted this Wave even though this build cannot read its reply. Use "reload" to check the list.`,
      tone: 'warn',
    };
  }
  return { text: `${message} — nothing was posted.`, tone: 'warn' };
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function WaveRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const online = useOnline();
  const waves = useResource(['waves'], listWaves);
  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);

  const [composing, setComposing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [expiryMs, setExpiryMs] = useState<number>(WAVE_DEFAULT_EXPIRY_MS);
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [reactingTo, setReactingTo] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const list = useMemo(
    () => [...(waves.data ?? [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [waves.data],
  );
  const circle = useMemo(() => (contacts.data ?? []).filter((contact) => !contact.isBlocked), [contacts.data]);
  const cryptoReady = isCryptoAvailable();

  const toggle = (userId: string): void => {
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : current.length >= MAX_WAVE_RECIPIENTS
          ? current
          : [...current, userId],
    );
  };

  const onCaptured = useCallback(
    async (recording: EncryptedAudio): Promise<void> => {
      if (selected.length === 0) {
        setNotice({ text: 'Choose at least one contact before posting.', tone: 'warn' });
        return;
      }
      const waveId = uuid();
      setPosting(true);
      try {
        const objectId = await uploadEncryptedAudio(recording.envelope, `wave-${waveId}`);
        try {
          const wave = await createWave({
            id: waveId,
            objectId,
            durationMs: recording.durationMs,
            waveform: recording.waveform,
            recipientIds: selected,
            expiresAt: new Date(Date.now() + expiryMs).toISOString(),
            caption: caption.trim().length > 0 ? caption.trim() : undefined,
          });
          setNotice({
            text: `Wave posted to ${selected.length} contact${selected.length === 1 ? '' : 's'} · disappears ${new Date(
              wave.expiresAt,
            ).toLocaleString()}.`,
            tone: 'info',
          });
          setComposing(false);
          setSelected([]);
          setCaption('');
          waves.reload();
        } catch (cause) {
          setNotice(postFailureNotice(cause));
        }
      } catch (cause) {
        setNotice({ text: `${errorMessage(cause)} — nothing was uploaded or posted.`, tone: 'warn' });
      } finally {
        setPosting(false);
      }
    },
    [caption, expiryMs, selected, waves],
  );

  const recorder = useVoiceRecorder({
    recipientIds: () => selected,
    flag: 'FEATURE_WAVE',
    featureName: 'Posting a Wave',
    minMs: WAVE_MIN_MS,
    maxMs: WAVE_MAX_MS,
    label: 'A wave',
    onCaptured,
  });

  const noticeText = recorder.notice ?? notice?.text ?? '';
  const noticeTone = recorder.notice ? 'warn' : (notice?.tone ?? 'info');
  const busy = posting || busyId !== null;

  const react = async (wave: Wave, emoji: string): Promise<void> => {
    setBusyId(wave.id);
    setReactingTo(wave.id);
    setNotice(null);
    try {
      await reactToWave(wave.id, { emoji });
      waves.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (wave: Wave): Promise<void> => {
    setBusyId(wave.id);
    setNotice(null);
    try {
      await deleteWave(wave.id);
      waves.reload();
    } catch (cause) {
      setNotice({ text: errorMessage(cause), tone: 'warn' });
    } finally {
      setBusyId(null);
    }
  };

  const canCompose = online && cryptoReady;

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
            Wave
          </Text>
          <IconCircle
            icon="mic"
            label={composing ? 'close the wave composer' : 'post a new wave'}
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
          rollout state: {stateOf('FEATURE_WAVE')}
        </Text>

        {/* ---- Availability ---- */}
        <View
          style={{
            borderWidth: 1,
            borderColor: theme.colors.outlineVariant,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.xl,
            padding: theme.spacing.lg,
            gap: theme.spacing.sm,
          }}
        >
          <Text allowFontScaling style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
            {online ? 'posting is available' : 'posting needs the network'}
          </Text>
          <Text allowFontScaling style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant }}>
            {online
              ? 'Pick the contacts a wave is for, then record it. The audio is encrypted on this device for their devices and uploaded as ciphertext; only accepted contacts can be chosen. Waves disappear on their own — 24 hours by default.'
              : 'You are offline. A Wave is created by the server at the moment you post it and there is no offline queue for it, so recording here is disabled until you are back online. Pings and Drops still queue locally.'}
          </Text>
          {!cryptoReady ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.error }}>
              The crypto adapter is not exposed by this build, so audio cannot be encrypted for another device.
            </Text>
          ) : null}
          <Pill
            label="reload"
            accessibilityLabel="reload the wave list"
            disabled={waves.loading}
            onPress={() => waves.reload()}
          />
        </View>

        {/* ---- Composer ---- */}
        {composing && canCompose ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius['2xl'],
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
            }}
          >
            <Text allowFontScaling accessibilityRole="header" style={{ ...theme.typography['headline-md'], color: theme.colors.onSurface }}>
              new wave
            </Text>

            {contacts.loading ? (
              <Skeleton height={64} />
            ) : contacts.offline ? (
              <Banner tone="warn" text="You are offline, so your circle cannot be read right now." />
            ) : contacts.error ? (
              <Banner tone="warn" text={contacts.error} />
            ) : circle.length === 0 ? (
              <StateCard
                title="no one to wave at"
                message="Only accepted contacts can see a Wave. Add someone with a QR code or a username."
                actionLabel="open circle"
                onAction={() => router.push('/(main)/circle')}
              />
            ) : (
              <>
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
                  send to ({selected.length}/{MAX_WAVE_RECIPIENTS})
                </Text>
                <View style={styles.chips}>
                  {circle.map((contact: Contact) => {
                    const active = selected.includes(contact.userId);
                    return (
                      <Pill
                        key={contact.id}
                        label={contact.displayName}
                        tone={active ? 'primary' : 'neutral'}
                        accessibilityLabel={`include ${contact.displayName}`}
                        disabled={busy}
                        onPress={() => toggle(contact.userId)}
                      />
                    );
                  })}
                </View>
              </>
            )}

            <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
              disappears after
            </Text>
            <View style={styles.chips}>
              {EXPIRY_OPTIONS.map((option) => (
                <Pill
                  key={option.label}
                  label={option.label}
                  tone={expiryMs === option.ms ? 'primary' : 'neutral'}
                  accessibilityLabel={`expires after ${option.label}`}
                  disabled={busy}
                  onPress={() => setExpiryMs(option.ms)}
                />
              ))}
            </View>

            <TextInput
              accessibilityLabel="wave caption"
              allowFontScaling
              maxLength={120}
              editable={!busy}
              onChangeText={setCaption}
              placeholder="caption (optional, shown to recipients)"
              placeholderTextColor={theme.colors.outline}
              value={caption}
              style={[styles.input, { borderColor: theme.colors.outlineVariant, color: theme.colors.onSurface }]}
            />
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              The caption is metadata, not audio: it is not encrypted, so keep it non-identifying.
            </Text>

            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              Record {Math.round(WAVE_MIN_MS / 1000)}–{Math.round(WAVE_MAX_MS / 1000)} seconds. The recording is
              encrypted for the selected contacts' devices before anything is uploaded.
            </Text>

            {recorder.micBlocked ? (
              <Banner
                tone="warn"
                text="Microphone access is blocked in system settings. Open HUSSH settings to change it; recording stays disabled until you do."
              />
            ) : null}

            <View style={styles.recorder}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={selected.length > 0 ? 'record a wave' : 'choose recipients first'}
                accessibilityState={{ busy: recorder.state === 'sending' }}
                onPressIn={() => {
                  fireHaptic('medium');
                  if (selected.length === 0) {
                    setNotice({
                      text: 'Choose at least one contact first — a wave encrypted for nobody cannot be posted.',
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
                delayLongPress={400}
                style={({ pressed }) => [
                  {
                    width: 72,
                    height: 72,
                    borderRadius: theme.radius.full,
                    backgroundColor: recorder.state === 'idle' ? theme.colors.primary : theme.colors.error,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: recorder.state === 'sending' ? 0.6 : pressed ? 0.9 : 1,
                    transform: [{ scale: pressed ? theme.tapScale : 1 }],
                  },
                ]}
              >
                <Icon
                  name={recorder.state === 'idle' ? 'mic' : 'stop'}
                  color={theme.colors.onPrimary}
                  size={26}
                />
              </Pressable>
              <Text allowFontScaling style={{ ...theme.typography['mono-md'], color: theme.colors.onSurfaceVariant }}>
                {recorder.state === 'idle'
                  ? `hold to record · ${Math.round(WAVE_MIN_MS / 1000)}–${Math.round(WAVE_MAX_MS / 1000)}s`
                  : formatDuration(recorder.durationMs)}
              </Text>
              {recorder.levels.length > 0 ? (
                <Waveform values={recorder.levels} height={24} />
              ) : null}
              {recorder.state === 'recording' || recorder.state === 'locked' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md }}>
                  <Pill label="cancel take" accessibilityLabel="cancel this take" onPress={recorder.cancel} />
                  <Pill
                    label="send wave now"
                    accessibilityLabel="send this wave now"
                    onPress={() => void recorder.send()}
                  />
                </View>
              ) : null}
            </View>

            <Pill
              label={posting ? 'encrypting and uploading…' : 'post wave'}
              tone="primary"
              accessibilityLabel="post the recorded wave"
              disabled={busy || recorder.state === 'idle' || selected.length === 0}
              onPress={() => {
                void recorder.send();
              }}
              minHeight={52}
              flex
            />
            {selected.length === 0 ? (
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
                Choose at least one contact to enable posting.
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* ---- List ---- */}
        {waves.loading ? (
          <Skeleton height={132} />
        ) : waves.offline ? (
          <StateCard
            tone="error"
            title="offline"
            message="You are offline. Waves cannot be loaded right now."
            actionLabel="retry"
            onAction={waves.reload}
          />
        ) : waves.error ? (
          <StateCard tone="error" title="waves unavailable" message={waves.error} actionLabel="retry" onAction={waves.reload} />
        ) : list.length === 0 ? (
          <StateCard
            title="no waves"
            message="Waves are short broadcast notes that disappear. Nothing has been posted to you yet."
            actionLabel="open home"
            onAction={() => router.push('/(main)/home')}
          />
        ) : (
          list.map((wave, index) => {
            const mine = wave.authorId === me.data?.id;
            const counts = Object.entries(wave.reactionCounts ?? {}).map(([emoji, count]) => `${emoji} ${count}`);
            const lead = index === 0;
            const author = circle.find((contact) => contact.userId === wave.authorId);
            return (
              <View
                key={wave.id}
                style={{
                  borderWidth: lead ? 2 : 1,
                  borderColor: lead ? theme.colors.primary : theme.colors.outlineVariant,
                  backgroundColor: theme.colors.surface,
                  borderRadius: lead ? theme.radius['2xl'] : theme.radius.xl,
                  padding: lead ? theme.spacing.xl : theme.spacing.lg,
                  gap: theme.spacing.md,
                }}
              >
                <View style={styles.waveTop}>
                  <View style={styles.waveIdentity}>
                    <Avatar
                      displayName={mine ? 'you' : (author?.displayName ?? 'a contact')}
                      size={lead ? 48 : 44}
                      verified={author?.verified}
                      ring={lead ? 'primary' : author?.verified ? 'success' : undefined}
                    />
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['title-md'], color: theme.colors.onSurface }}>
                        {mine ? 'your wave' : `from ${author?.displayName ?? 'a contact'}`}
                      </Text>
                      <Text
                        allowFontScaling
                        numberOfLines={1}
                        style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}
                      >
                        Expires in {expiryLabel(new Date(wave.expiresAt).getTime(), now)} · {formatDuration(wave.durationMs)}
                      </Text>
                    </View>
                  </View>
                  <IconCircle
                    icon={wave.status === 'expired' ? 'alert' : 'clock'}
                    label={`this wave is ${wave.status}`}
                    tone={wave.status === 'expired' ? 'danger' : 'elevated'}
                    onPress={() =>
                      setNotice({
                        text: `This wave is ${wave.status}. ${
                          wave.status === 'expired'
                            ? 'The audio and its key material have already been removed.'
                            : 'Only the sender can delete a wave early.'
                        }`,
                        tone: wave.status === 'expired' ? 'warn' : 'info',
                      })
                    }
                  />
                </View>

                {wave.caption ? (
                  <Text allowFontScaling numberOfLines={3} style={{ ...theme.typography['body-md'], color: theme.colors.onSurface }}>
                    {wave.caption}
                  </Text>
                ) : null}

                <Waveform values={wave.waveform} height={lead ? 32 : 26} />

                {counts.length > 0 ? (
                  <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                    {counts.join('  ')} · {wave.viewCount} view{wave.viewCount === 1 ? '' : 's'}
                  </Text>
                ) : (
                  <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
                    no reactions · {wave.viewCount} view{wave.viewCount === 1 ? '' : 's'}
                  </Text>
                )}

                {reactingTo === wave.id ? (
                  <View style={styles.chips}>
                    {REACTIONS.map((emoji) => (
                      <Pill
                        key={emoji}
                        label={emoji}
                        accessibilityLabel={`react with ${emoji}`}
                        disabled={busyId === wave.id}
                        onPress={() => {
                          void react(wave, emoji);
                          setReactingTo(null);
                        }}
                        minHeight={40}
                      />
                    ))}
                  </View>
                ) : null}

                <View style={styles.waveActions}>
                  <Pill
                    label="Reply with voice"
                    tone="elevated"
                    accessibilityLabel="reply to this wave with voice"
                    disabled={!canCompose || busy}
                    onPress={() => {
                      setComposing(true);
                      if (!selected.includes(wave.authorId)) {
                        setSelected((current) =>
                          current.length >= MAX_WAVE_RECIPIENTS
                            ? current
                            : wave.authorId === me.data?.id
                              ? current
                              : [...current, wave.authorId],
                        );
                      }
                    }}
                    flex
                  />
                  <Pill
                    label="React"
                    tone="elevated"
                    accessibilityLabel={`react to the wave from ${mine ? 'you' : (author?.displayName ?? 'a contact')}`}
                    disabled={busy}
                    onPress={() => setReactingTo((current) => (current === wave.id ? null : wave.id))}
                    flex
                  />
                  {mine ? (
                    <Pill
                      label="Delete"
                      tone="danger"
                      accessibilityLabel="delete this wave"
                      disabled={busyId === wave.id}
                      onPress={() => void remove(wave)}
                      flex
                    />
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* ---- Footer ---- */}
      <View
        style={[
          styles.footer,
          { backgroundColor: theme.colors.background, borderTopColor: theme.colors.outlineVariant },
        ]}
      >
        <Pill
          label="Post a Wave"
          tone="primary"
          leading="wave"
          accessibilityLabel="post a wave"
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

      {/* The recipient picker lives inside the composer as chips, so there is no
          sheet to keep in sync. */}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16, flexGrow: 1 },
  header: { paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  recorder: { alignItems: 'center', gap: 12, paddingVertical: 4 },
  waveTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  waveIdentity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
  waveActions: { flexDirection: 'row', gap: 8 },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: 1 },
});