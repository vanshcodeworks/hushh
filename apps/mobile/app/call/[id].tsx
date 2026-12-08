/**
 * Call detail. REST lifecycle (accept / reject / end) is real and always
 * available. Live WebRTC audio only runs when the root layout successfully wired
 * `configureCallSession` — when it did not, this screen says so instead of
 * pretending that audio is flowing.
 *
 * Visual treatment follows the Stitch "Tactile Bento" Active Encrypted Call
 * screen: a concentric avatar that carries the callPulse ring while it rings, a
 * mono duration timer, a live voice-activity bar row while audio is connected,
 * and a bento footer card of round control pills (mute / speaker / buds / end).
 *
 * Trust Check is shown honestly: a connected call is never presented as a
 * verified one. The header pill, the footnote and the controls all read from the
 * same real inputs (`call.identityVerified`, the contact's verified fingerprint
 * and the live session snapshot).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import Svg, { Circle, Path } from 'react-native-svg';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isEnabled, stateOf } from '@hushh/config';
import { useTheme } from '~/theme';
import { radius, spacing, touch } from '~/theme/tokens';
import { fireHaptic, Icon, useReducedMotion } from '~/design';
import { LoadingBlock, NoticeBanner, routeParam, useResource } from '../_layout';
import { getMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { acceptCall, callHistory, endCall, rejectCall } from '~/services/calls';
import { CallSession, getCallSessionDeps, type CallSnapshot } from '~/features/calls/session';
import { errorMessage } from '~/services/api-client';
import type { Call } from '@hushh/contracts';

/* ------------------------------------------------------------------ *
 * Local chrome
 *
 * This screen owns its own primitives (nothing here is imported from
 * `~/components`, so the treatment below is built from design tokens only).
 * ------------------------------------------------------------------ */

/** `m:ss`, tabular — the same shape the shared DurationLabel helper produces. */
function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Stitch glyph names that are not in the shared vector set are drawn here. */
type MarkName =
  | 'alert'
  | 'bluetooth'
  | 'chevron-left'
  | 'lock'
  | 'mic'
  | 'mic-off'
  | 'phone-off'
  | 'shield-check'
  | 'voicemail'
  | 'volume';

function Mark({ name, size = 24, color }: { name: MarkName; size?: number; color: string }): React.ReactElement {
  switch (name) {
    case 'bluetooth':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
          <Path d="M12 2.4v19.2" stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
          <Path
            d="M12 2.4 17.6 7.2 12 12"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d="M12 12 17.6 16.8 12 21.6"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </Svg>
      );
    case 'voicemail':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
          <Circle cx={7.4} cy={12} r={4.4} stroke={color} strokeWidth={1.8} fill="none" />
          <Circle cx={16.6} cy={12} r={4.4} stroke={color} strokeWidth={1.8} fill="none" />
          <Path d="M7.4 12h9.2" stroke={color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
        </Svg>
      );
    case 'alert':
      return <Icon name="alert" color={color} size={size} strokeWidth={1.9} />;
    case 'chevron-left':
      return <Icon name="chevron-left" color={color} size={size} strokeWidth={1.9} />;
    case 'lock':
      return <Icon name="lock" color={color} size={size} strokeWidth={1.9} />;
    case 'mic':
      return <Icon name="mic" color={color} size={size} strokeWidth={1.9} />;
    case 'mic-off':
      return <Icon name="mic-off" color={color} size={size} strokeWidth={1.9} />;
    case 'phone-off':
      return <Icon name="phone-off" color={color} size={size} strokeWidth={1.9} />;
    case 'shield-check':
      return <Icon name="shield-check" color={color} size={size} strokeWidth={1.9} />;
    case 'volume':
      return <Icon name="volume" color={color} size={size} strokeWidth={1.9} />;
    default:
      return <View style={{ width: size, height: size }} />;
  }
}

/** Tactile press: 100ms tap-feedback with the token curve, never a dead press. */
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

/** Bento card: 1px outline-variant hairline on surface, 24px corners. */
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
          padding: theme.spacing.xl,
          gap: theme.spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Loading / offline / error / empty, in the same bento language on every screen. */
function NoticeCard({
  tone,
  title,
  message,
  actionLabel,
  onAction,
  busy,
}: {
  tone: 'loading' | 'offline' | 'error' | 'empty';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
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
      <Text
        allowFontScaling
        accessibilityRole="header"
        style={{ ...theme.typography['title-md'], color, textAlign: 'center' }}
      >
        {title}
      </Text>
      <Text
        allowFontScaling
        style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
      >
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
            {busy ? 'retrying…' : actionLabel}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** Initials (or the contact's avatar) with the Stitch concentric ring. */
function Avatar({
  displayName,
  avatarUrl,
  size = 112,
  ring = 'quiet',
}: {
  displayName: string;
  avatarUrl?: string | null;
  size?: number;
  ring?: 'quiet' | 'live' | 'none';
}): React.ReactElement {
  const theme = useTheme();
  const initial = useMemo(() => (displayName.trim()[0] ?? '?').toUpperCase(), [displayName]);
  const ringWidth = ring === 'live' ? 4 : 2;
  const ringColor = ring === 'live' ? theme.colors.primary : theme.colors.outlineVariant;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={displayName}
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        borderWidth: ring === 'none' ? 0 : ringWidth,
        borderColor: ringColor,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surfaceElevated,
      }}
    >
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={{ width: size, height: size, borderRadius: theme.radius.full }} />
      ) : (
        <Text
          allowFontScaling
          style={{
            ...theme.typography['headline-lg'],
            color: theme.colors.onSurfaceElevated,
            fontSize: Math.round(size / 3),
          }}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}

/** The design system's own callPulse (1400ms) as two offset rings. */
function PulseRings({ active, size, color }: { active: boolean; size: number; color: string }): React.ReactElement | null {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const values = useRef<Animated.Value[]>([new Animated.Value(0), new Animated.Value(0)]).current;

  useEffect(() => {
    if (!active || reduced) {
      values.forEach((value) => value.setValue(0));
      return;
    }
    const duration = theme.motion.callPulse.duration;
    const easing = Easing.bezier(
      theme.motion.callPulse.easing[0],
      theme.motion.callPulse.easing[1],
      theme.motion.callPulse.easing[2],
      theme.motion.callPulse.easing[3],
    );
    const animation = Animated.parallel(
      values.map((value, index) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(index * Math.round(duration / 2)),
            Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }),
            Animated.timing(value, { toValue: 0, duration: 1, useNativeDriver: true }),
          ]),
        ),
      ),
    );
    animation.start();
    return () => {
      animation.stop();
      values.forEach((value) => value.setValue(0));
    };
  }, [active, reduced, theme.motion.callPulse, values]);

  return (
    <>
      {values.map((value, index) => (
        <Animated.View
          key={`pulse-${index}`}
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: theme.radius.full,
            borderWidth: 1,
            borderColor: color,
            opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
            transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.34] }) }],
          }}
        />
      ))}
    </>
  );
}

/** Six bars, exactly as the Stitch voice-activity row; live while connected. */
const WAVE_BARS: readonly { height: number; variant: 'primary' | 'secondary' }[] = [
  { height: 12, variant: 'primary' },
  { height: 24, variant: 'primary' },
  { height: 32, variant: 'primary' },
  { height: 16, variant: 'primary' },
  { height: 28, variant: 'secondary' },
  { height: 12, variant: 'primary' },
];

function VoiceWave({ active }: { active: boolean }): React.ReactElement {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const values = useRef<Animated.Value[]>(WAVE_BARS.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    if (!active || reduced) {
      values.forEach((value) => value.setValue(0));
      return;
    }
    const duration = theme.motion.callPulse.duration;
    const easing = Easing.bezier(
      theme.motion.callPulse.easing[0],
      theme.motion.callPulse.easing[1],
      theme.motion.callPulse.easing[2],
      theme.motion.callPulse.easing[3],
    );
    const animation = Animated.parallel(
      values.map((value, index) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(index * 110),
            Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }),
            Animated.timing(value, { toValue: 0, duration: 1, useNativeDriver: true }),
          ]),
        ),
      ),
    );
    animation.start();
    return () => {
      animation.stop();
      values.forEach((value) => value.setValue(0));
    };
  }, [active, reduced, theme.motion.callPulse, values]);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={active ? 'voice activity' : 'no voice activity'}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32 }}
    >
      {WAVE_BARS.map((bar, index) => (
        <Animated.View
          key={`wave-${index}`}
          style={{
            width: 4,
            height: bar.height,
            borderRadius: theme.radius.full,
            backgroundColor: bar.variant === 'primary' ? theme.colors.primary : theme.colors.secondary,
            opacity: active ? 1 : 0.4,
            transform: [
              {
                scaleY: values[index]?.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.1] }) ?? 1,
              },
            ],
          }}
        />
      ))}
    </View>
  );
}

/** Small status pill: surface chip with a hairline border and a leading mark. */
function StatusChip({
  label,
  mark,
  color,
}: {
  label: string;
  mark: MarkName;
  color: string;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.surface,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
      }}
    >
      <Mark name={mark} size={14} color={color} />
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color }}>
        {label}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ *
 * Screen
 * ------------------------------------------------------------------ */

export default function CallRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const callId = routeParam(params.id);

  const calls = useResource(['call-history'], callHistory);
  const contacts = useResource(['contacts'], listContacts);
  const me = useResource(['me'], getMe);

  const call: Call | undefined = useMemo(
    () => calls.data?.find((candidate) => candidate.id === callId),
    [calls.data, callId],
  );
  const peerId = call ? (call.callerId === me.data?.id ? call.calleeId : call.callerId) : undefined;
  const peer = useMemo(
    () => contacts.data?.find((contact) => contact.userId === peerId || contact.id === peerId),
    [contacts.data, peerId],
  );

  const [acting, setActing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [snapshot, setSnapshot] = useState<CallSnapshot | null>(null);
  const sessionRef = useRef<CallSession | null>(null);

  // A live session exists only when the crypto adapter was available at boot.
  const liveDeps = getCallSessionDeps();

  useEffect(() => {
    if (!call || !peerId || !liveDeps) return;
    const session = new CallSession(liveDeps);
    sessionRef.current = session;
    const unsubscribe = session.subscribe(setSnapshot);
    const info = {
      callId: call.id,
      peerId,
      peerName: peer?.displayName,
      fingerprint: call.peerFingerprint ?? undefined,
    };
    if (call.direction === 'outgoing' && call.status === 'ringing') void session.startOutgoing(info);
    else if (call.status === 'ringing') void session.receiveIncoming(info);
    return () => {
      unsubscribe();
      session.destroy();
      sessionRef.current = null;
    };
  }, [call?.id, call?.direction, call?.status, peerId, peer?.displayName, liveDeps]);

  // A real, visible timer for a connected call.
  useEffect(() => {
    const active = call?.status === 'connected' && !call.endedAt;
    if (!active) return;
    const startedAt = call?.connectedAt ? new Date(call.connectedAt).getTime() : Date.now();
    const tick = (): void => setSeconds(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [call?.status, call?.connectedAt, call?.endedAt]);

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setActing(true);
    setNotice(null);
    try {
      await action();
      calls.reload();
      router.back();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setActing(false);
    }
  };

  /** Like run(), but stays on screen (answer) and just refreshes the record. */
  const actAndStay = async (action: () => Promise<unknown>): Promise<void> => {
    setActing(true);
    setNotice(null);
    try {
      await action();
      calls.reload();
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setActing(false);
    }
  };

  if (calls.loading || contacts.loading || me.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <LoadingBlock rows={3} />
      </View>
    );
  }

  if (calls.offline || contacts.offline || me.offline) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <NoticeCard
          tone="offline"
          title="offline"
          message="You are offline, so the call record cannot be loaded. Reconnect and try again; the call itself is already over on the server."
          actionLabel="retry"
          onAction={() => {
            calls.reload();
            contacts.reload();
            me.reload();
          }}
        />
      </View>
    );
  }

  if (!call) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <NoticeCard
          tone="empty"
          title="call not found"
          message="This call is not in this device's history. It may have expired or belong to another account."
          actionLabel="back"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  if (contacts.error || me.error || calls.error) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        <NoticeCard
          tone="error"
          title="call record failed to load"
          message={contacts.error ?? me.error ?? calls.error ?? 'Unknown error.'}
          actionLabel="retry"
          onAction={() => {
            calls.reload();
            contacts.reload();
            me.reload();
          }}
        />
      </View>
    );
  }

  const ringing = call.status === 'ringing';
  const ended =
    call.status === 'ended' || call.status === 'missed' || call.status === 'declined' || call.status === 'failed';
  const liveState = snapshot?.state ?? 'idle';
  const liveConnected = liveState === 'connected';
  const muted = snapshot?.muted ?? false;
  const speakerOn = snapshot?.speakerOn ?? false;
  const budsActive = (snapshot?.audioRoutes ?? []).includes('bluetooth');

  const verified = Boolean(call.identityVerified) && Boolean(peer?.verified) && !peer?.fingerprintChanged;
  const identityChanged = Boolean(peer?.fingerprintChanged);

  const liveNotice = liveDeps
    ? snapshot?.error
      ? `Live audio: ${snapshot.error}`
      : snapshot
        ? `WebRTC: ${liveState} · quality ${snapshot.quality} · signaling ${snapshot.signaling}`
        : ''
    : 'Live audio is not available on this build: the crypto adapter did not initialise, so only the call record above is real.';

  const qualityLabel = liveConnected
    ? snapshot?.quality === 'poor'
      ? 'Poor signal'
      : snapshot?.quality === 'lost'
        ? 'No audio'
        : 'HD Voice'
    : ringing
      ? 'Connecting'
      : call.status;

  const statusLine = ended
    ? `${call.status}${call.endReason ? ` · ${call.endReason}` : ''}`
    : liveConnected
      ? formatDuration(seconds * 1000)
      : ringing
        ? call.direction === 'outgoing'
          ? 'calling…'
          : 'incoming call'
        : call.status;

  const trustLabel = identityChanged
    ? 'Encrypted · identity changed'
    : verified
      ? 'Encrypted · Trust Checked'
      : 'Encrypted · not verified';
  const trustMark: MarkName = identityChanged ? 'alert' : verified ? 'shield-check' : 'lock';
  const trustColor = identityChanged
    ? theme.colors.error
    : verified
      ? theme.colors.success
      : theme.colors.onSurfaceVariant;
  const trustDetail = identityChanged
    ? 'Trust Check: your contact’s fingerprint changed after you verified it, so this call is not verified.'
    : verified
      ? 'Trust Check: the DTLS fingerprint for this call was compared with the identity you verified.'
      : 'Trust Check: fingerprints have not been compared for this call, so the identity is not verified.';

  const groupCallState = stateOf('FEATURE_GROUP_CALLS');
  const groupEnabled = groupCallState !== 'disabled';

  const peerName = peer?.displayName ?? (call.direction === 'outgoing' ? 'calling…' : 'incoming call');

  /* ---- Ended / missed / declined: the Stitch voicemail treatment ---- */
  if (ended) {
    const heading =
      call.status === 'missed'
        ? 'missed call'
        : call.status === 'declined'
          ? 'declined'
          : call.status === 'busy'
            ? 'busy'
            : call.status === 'failed'
              ? 'call failed'
              : 'call ended';
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <View style={[styles.header, { paddingTop: insets.top + theme.spacing.sm }]}>
          <PressableScale
            label="close this call"
            onPress={() => router.back()}
            haptic="light"
            style={{
              width: touch.minTarget,
              height: touch.minTarget,
              borderRadius: theme.radius.full,
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.outlineVariant,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Mark name="chevron-left" size={20} color={theme.colors.onSurface} />
          </PressableScale>
          <Text
            allowFontScaling
            style={{
              ...theme.typography['mono-sm'],
              color: call.status === 'missed' || call.status === 'failed' ? theme.colors.error : theme.colors.onSurfaceVariant,
              fontVariant: ['tabular-nums'],
            }}
          >
            {call.status === 'missed' ? 'NO ANSWER' : call.status.toUpperCase()}
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView contentContainerStyle={styles.bodyScroll}>
          <View style={styles.identity}>
            <Avatar displayName={peerName} avatarUrl={peer?.avatarUrl} size={96} />
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground, textAlign: 'center' }}
            >
              {heading}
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
              {peer
              ? `Leave an explicit encrypted voicemail for ${peerName}. Nothing is recorded unless you tap below.`
              : 'Leave an explicit encrypted voicemail. Nothing is recorded unless you tap below.'}
            </Text>
            <Text
              allowFontScaling
              style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center', maxWidth: 320 }}
            >
              {trustDetail}
            </Text>
          </View>

          <NoticeBanner text={notice ?? ''} tone={notice ? 'warn' : 'info'} />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing['2xl'] }]}>
          {peer ? (
            <View style={{ alignItems: 'center', gap: theme.spacing.md }}>
              <PressableScale
                label={`record an encrypted voicemail for ${peer.displayName}`}
                hint="opens the conversation in record mode"
                onPress={() => router.push(`/conversation/${peer.id}?record=1`)}
                haptic="medium"
                style={styles.voicemailButton}
              >
                <Mark name="voicemail" size={32} color={theme.colors.onPrimary} />
              </PressableScale>
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                Tap to record voicemail
              </Text>
            </View>
          ) : (
            <Text
              allowFontScaling
              style={{ ...theme.typography['body-md'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
            >
              This caller is not in your circle, so there is nowhere to record a voicemail for.
            </Text>
          )}
          <PressableScale
            label="close"
            onPress={() => router.back()}
            style={styles.wideGhost}
          >
            <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurface }}>
              Close
            </Text>
          </PressableScale>
          {acting ? (
            <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
              updating the call record…
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  /* ---- Ringing / connected: the Stitch active-call treatment ---- */
  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + theme.spacing.sm }]}>
        <StatusChip label={trustLabel} mark={trustMark} color={trustColor} />
        <Text
          allowFontScaling
          style={{
            ...theme.typography['mono-sm'],
            color: theme.colors.onSurfaceVariant,
            fontVariant: ['tabular-nums'],
          }}
        >
          {qualityLabel}
        </Text>
      </View>

      <View style={styles.body}>
        <View style={styles.identity}>
          <View style={{ alignItems: 'center', justifyContent: 'center' }}>
            <View
              style={{
                width: 192,
                height: 192,
                borderRadius: theme.radius.full,
                borderWidth: 1,
                borderColor: theme.colors.outlineVariant,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: 144,
                  height: 144,
                  borderRadius: theme.radius.full,
                  borderWidth: 1,
                  borderColor: theme.colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Avatar displayName={peerName} avatarUrl={peer?.avatarUrl} size={112} />
              </View>
            </View>
            {ringing ? <PulseRings active size={192} color={theme.colors.primary} /> : null}
          </View>

          <View style={{ gap: theme.spacing.xs, alignItems: 'center' }}>
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={{ ...theme.typography['headline-lg'], color: theme.colors.onBackground, textAlign: 'center' }}
            >
              {peerName}
            </Text>
            <Text
              allowFontScaling
              style={{
                ...theme.typography['mono-md'],
                color: theme.colors.primary,
                fontVariant: ['tabular-nums'],
              }}
            >
              {statusLine}
            </Text>
          </View>

          <VoiceWave active={liveConnected && !muted} />

          <Text
            allowFontScaling
            style={{
              ...theme.typography['label-sm'],
              color: identityChanged ? theme.colors.error : theme.colors.onSurfaceVariant,
              textAlign: 'center',
              maxWidth: 320,
            }}
          >
            {trustDetail}
          </Text>

          <NoticeBanner text={notice ?? liveNotice} tone={notice ? 'warn' : 'info'} />
          {isEnabled('FEATURE_CALLS') ? null : (
            <NoticeBanner text="Calling is gated by the FEATURE_CALLS rollout state." tone="warn" />
          )}
        </View>
      </View>

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing['2xl'] }]}>
        <Card>
          {ringing && call.direction === 'incoming' ? (
            <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              <PressableScale
                label="answer this call"
                disabled={acting}
                onPress={() => {
                  void actAndStay(async () => {
                    await acceptCall(call.id, {});
                    if (sessionRef.current) await sessionRef.current.accept();
                  });
                }}
                haptic="medium"
                style={[styles.widePill, { backgroundColor: theme.colors.success }]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSuccess }}>
                  answer
                </Text>
              </PressableScale>
              <PressableScale
                label="decline this call"
                disabled={acting}
                onPress={() => {
                  void run(async () => {
                    if (sessionRef.current) await sessionRef.current.reject();
                    else await rejectCall(call.id, 'rejected');
                  });
                }}
                haptic="medium"
                style={[styles.widePill, { backgroundColor: theme.colors.error }]}
              >
                <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onError }}>
                  decline
                </Text>
              </PressableScale>
            </View>
          ) : null}

          <View style={styles.controlGrid}>
            <ControlPill
              label="Mute"
              mark={muted ? 'mic-off' : 'mic'}
              active={muted}
              disabled={!liveDeps}
              hint={liveDeps ? undefined : 'live audio is not wired in this build'}
              onPress={() => {
                void sessionRef.current?.setMuted(!muted);
              }}
            />
            <ControlPill
              label="Speaker"
              mark="volume"
              active={speakerOn}
              disabled={!liveDeps}
              hint={liveDeps ? undefined : 'live audio is not wired in this build'}
              onPress={() => {
                void sessionRef.current?.toggleSpeaker();
              }}
            />
            <ControlPill
              label="Buds"
              mark="bluetooth"
              active={budsActive}
              disabled={!liveDeps}
              hint={
                liveDeps
                  ? budsActive
                    ? 'audio is routed to your bluetooth buds'
                    : 'route audio to bluetooth'
                  : 'live audio is not wired in this build'
              }
              onPress={() => {
                void sessionRef.current?.selectAudioRoute('bluetooth');
              }}
            />
            <ControlPill
              label="End"
              mark="phone-off"
              tone="danger"
              disabled={acting}
              hint={acting ? 'ending call' : undefined}
              onPress={() => {
                void run(async () => {
                  if (sessionRef.current) await sessionRef.current.end('normal');
                  else await endCall(call.id, 'normal');
                });
              }}
            />
          </View>

          {liveDeps ? null : (
            <Text
              allowFontScaling
              style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
            >
              Live audio is not wired in this build, so mute, speaker and audio-route controls stay disabled. End is a
              real call-record action.
            </Text>
          )}
          {groupEnabled ? (
            <PressableScale
              label="group calls are not wired yet — open private rooms"
              onPress={() => router.push('/rooms')}
              style={[styles.widePill, { backgroundColor: theme.colors.surfaceElevated }]}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-lg'], color: theme.colors.onSurfaceElevated }}>
                Group calls · open rooms
              </Text>
            </PressableScale>
          ) : (
            <Text
              allowFontScaling
              style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
            >
              Group calls are not enabled in this build ({'FEATURE_GROUP_CALLS'}: {groupCallState}). Private rooms are
              the group space until then.
            </Text>
          )}
        </Card>

        {acting ? (
          <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant }}>
            updating the call record…
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** One footer control: 56px circle, label below, colour carries the state. */
function ControlPill({
  label,
  mark,
  active,
  tone = 'default',
  disabled = false,
  hint,
  onPress,
}: {
  label: string;
  mark: MarkName;
  active?: boolean;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  hint?: string;
  onPress: () => void;
}): React.ReactElement {
  const theme = useTheme();
  const background =
    tone === 'danger'
      ? theme.colors.error
      : active
        ? theme.colors.primary
        : theme.colors.surfaceElevated;
  const foreground = tone === 'danger' ? theme.colors.onError : active ? theme.colors.onPrimary : theme.colors.onSurfaceElevated;
  const labelColor =
    tone === 'danger' ? theme.colors.error : active ? theme.colors.primary : theme.colors.onSurfaceVariant;
  return (
    <PressableScale
      label={label.toLowerCase()}
      hint={hint}
      disabled={disabled}
      onPress={onPress}
      haptic="medium"
      style={{ alignItems: 'center', gap: theme.spacing.xs, opacity: disabled ? 0.45 : 1 }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: theme.radius.full,
          backgroundColor: background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Mark name={mark} size={24} color={foreground} />
      </View>
      <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: labelColor }}>
        {label}
      </Text>
    </PressableScale>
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
  headerSpacer: { width: touch.minTarget },
  body: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xl,
    paddingHorizontal: spacing.pageMargin,
  },
  identity: { alignItems: 'center', gap: spacing.xl },
  bodyScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xl,
    paddingHorizontal: spacing.pageMargin,
    paddingVertical: spacing['2xl'],
  },
  footer: { paddingHorizontal: spacing.pageMargin, gap: spacing.md },
  controlGrid: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  widePill: {
    flex: 1,
    minHeight: touch.minTarget + 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
  },
  wideGhost: {
    minHeight: touch.minTarget + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicemailButton: {
    width: 80,
    height: 80,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});