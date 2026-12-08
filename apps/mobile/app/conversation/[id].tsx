/**
 * Conversation with one contact.
 *
 * `id` accepts either a contact id (the normal case, including
 * hushh://widget/record/:contactId) or a drop id (from hushh://drop/:id and
 * hushh://widget/play/:id), which is resolved to its peer first.
 *
 * Recording is real (expo-audio, real files, real microphone permission). The
 * captured bytes are handed to the crypto adapter path in `~/services/devices`
 * before the local outbox, so if @hushh/crypto exposes no adapter the screen
 * says so instead of sending anything in the clear.
 *
 * Playback is real too: a received Drop is fetched, decrypted on this device and
 * played from a temporary cache file (see `~/features/audio/playback` and
 * `~/hooks/useDropPlayback`). Drops we sent are only ever wrapped for the
 * recipient's devices, so they are shown as audio we cannot play back here rather
 * than as a dead button.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Audio from 'expo-audio';
import { File } from 'expo-file-system';
import { isEnabled } from '@hushh/config';
import type { RecordingOptions } from 'expo-audio';
import {
  ContactAvatar,
  DurationLabel,
  EmptyState,
  EncryptedBadge,
  ErrorState,
  PlaybackControls,
  PrivacyIndicator,
  RecordingIndicator,
  VoiceButton,
  Waveform,
  formatDuration,
  type VoiceButtonState,
} from '~/components';
import { useTheme } from '~/theme';
import { playbackStatusCopy } from '~/features/audio/playback';
import { useDropPlayback } from '~/hooks/useDropPlayback';
import {
  LoadingBlock,
  NoticeBanner,
  routeParam,
  unavailableMessage,
  useResource,
} from '../_layout';
import { getMe } from '~/services/auth';
import { listContacts } from '~/services/contacts';
import { getMessage, listMessages, sendReceipt } from '~/services/messages';
import { getPreKeyBundle } from '~/services/devices';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { enqueue, flushOutbox, listUnsent } from '~/services/outbox';
import { uuid } from '~/services/uuid';
import { errorMessage } from '~/services/api-client';
import type { Contact, Message } from '@hushh/contracts';

const SAMPLE_INTERVAL_MS = 100;
const MAX_LEVELS = 120;

const RECORDING_OPTIONS: RecordingOptions = {
  ...Audio.RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

function levelFromMetering(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value)) return 0.08;
  if (value > 0) return Math.min(1, value);
  return Math.min(1, Math.max(0, (value + 60) / 60));
}

/**
 * A Drop in the thread. Received Drops are playable (real download + decryption
 * + temporary cache file); outgoing Drops are not, because their content key is
 * only wrapped for the recipient's devices.
 */
function ThreadBubble({
  message,
  outgoing,
  unread,
  preferredFingerprint,
  onMarkRead,
}: {
  message: Message;
  outgoing: boolean;
  unread: boolean;
  preferredFingerprint?: string;
  onMarkRead: () => void;
}): React.ReactElement {
  const theme = useTheme();
  // An outgoing Drop is passed as `null` so the hook never stages a file that
  // this device cannot decrypt.
  const playback = useDropPlayback(outgoing ? null : message, { preferredFingerprint });

  const playable = !outgoing && !playback.expired;
  const status = playbackStatusCopy(playback);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${outgoing ? 'sent' : 'received'} drop, ${message.durationMs} milliseconds${
        unread ? ', unread' : ''
      }`}
      onPress={() => {
        if (!unread || outgoing) return;
        onMarkRead();
      }}
      style={[
        styles.bubble,
        {
          alignSelf: outgoing ? 'flex-end' : 'flex-start',
          borderColor: unread ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: outgoing ? theme.colors.surfaceElevated : theme.colors.surface,
        },
      ]}
    >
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
          height={30}
          accessibilityLabel={`waveform ${outgoing ? 'sent' : 'received'}`}
        />
      )}

      <View style={styles.bubbleMeta}>
        <DurationLabel durationMs={message.durationMs} />
        {outgoing ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            encrypted for the recipient
          </Text>
        ) : null}
        {!outgoing && message.playOnce ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            play once
          </Text>
        ) : null}
        {playback.playing || playback.phase === 'paused' ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {formatDuration(playback.positionMs)} / {formatDuration(playback.durationMs)}
          </Text>
        ) : null}
        {status ? (
          <Text
            allowFontScaling
            numberOfLines={2}
            style={{
              ...theme.typography['mono-sm'],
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
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {new Date(message.createdAt).toLocaleTimeString()}
          {unread ? ' · new' : ''}
        </Text>
      </View>
    </Pressable>
  );
}

export default function ConversationRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const target = routeParam(params.id);
  const primed = params.record === '1' || params.fromWidget === '1';

  const me = useResource(['me'], getMe);
  const contacts = useResource(['contacts'], listContacts);
  const messages = useResource(['drops', target], () => listMessages({ limit: 100 }));
  const unsent = useResource(['outbox', 'unsent'], listUnsent);

  const [peer, setPeer] = useState<Contact | null>(null);
  const [resolving, setResolving] = useState(true);

  const recorder = Audio.useAudioRecorder(RECORDING_OPTIONS);
  const [voiceState, setVoiceState] = useState<VoiceButtonState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [micBlocked, setMicBlocked] = useState(false);
  const samples = useRef<number[]>([]);
  const sampleTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const startingRef = useRef(false);

  const list = messages.data?.items ?? [];

  const thread = useMemo(() => {
    const selfId = me.data?.id;
    if (!peer || !selfId) return [] as Message[];
    return list
      .filter((message) => {
        const outgoing = message.senderId === selfId;
        const other = outgoing ? message.recipientId : message.senderId;
        return other === peer.userId || other === peer.id || other === null;
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [list, peer, me.data]);

  // Resolve the peer: contact id first, drop id second.
  useEffect(() => {
    let alive = true;
    const list_ = contacts.data ?? [];
    const direct = list_.find((contact) => contact.id === target || contact.userId === target);
    if (direct) {
      setPeer(direct);
      setResolving(false);
      return () => {
        alive = false;
      };
    }
    void (async () => {
      try {
        const message = await getMessage(target);
        const otherId = message.senderId === me.data?.id ? message.recipientId : message.senderId;
        const found = otherId ? list_.find((contact) => contact.userId === otherId || contact.id === otherId) : undefined;
        if (alive) setPeer(found ?? null);
      } catch {
        if (alive) setPeer(null);
      } finally {
        if (alive) setResolving(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [target, contacts.data, me.data]);

  useEffect(
    () => () => {
      if (sampleTimer.current) clearInterval(sampleTimer.current);
    },
    [],
  );

  const stopSampling = (): void => {
    if (sampleTimer.current) clearInterval(sampleTimer.current);
    sampleTimer.current = null;
  };

  const startRecording = async (): Promise<void> => {
    if (!peer) return;
    if (!isEnabled('FEATURE_VOICE_DROPS')) {
      setNotice(unavailableMessage('FEATURE_VOICE_DROPS', 'Voice Drops'));
      return;
    }
    if (startingRef.current || recorder.isRecording) return;
    setNotice(null);
    startingRef.current = true;
    try {
      const permission = await Audio.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setMicBlocked(!permission.canAskAgain);
        setNotice(
          permission.canAskAgain
            ? 'Microphone access is required to record a Drop.'
            : 'Microphone access is blocked in system settings. Open HUSHH settings to change it.',
        );
        return;
      }
      samples.current = [];
      setLevels([]);
      setDurationMs(0);
      await recorder.prepareToRecordAsync();
      await Audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      recorder.record();
      setVoiceState('recording');
      sampleTimer.current = setInterval(() => {
        const level = levelFromMetering(recorder.getStatus().metering);
        samples.current = [...samples.current, level].slice(-MAX_LEVELS);
        setLevels(samples.current);
        setDurationMs(recorder.getStatus().durationMillis);
      }, SAMPLE_INTERVAL_MS);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      startingRef.current = false;
    }
  };

  const lockRecording = (): void => {
    setVoiceState('locked');
  };

  const cancelRecording = (): void => {
    stopSampling();
    void recorder.stop().catch(() => undefined);
    setVoiceState('idle');
    setDurationMs(0);
    setLevels([]);
  };

  const sendRecording = async (): Promise<void> => {
    if (!peer || sending) return;
    stopSampling();
    const uri = recorder.uri;
    const elapsed = recorder.getStatus().durationMillis || durationMs;
    try {
      if (!uri || elapsed < 1) {
        setNotice('The recording was too short to send.');
        setVoiceState('idle');
        return;
      }
      setVoiceState('sending');
      setSending(true);
      await recorder.stop();
      const bytes = await new File(uri).bytes();
      try {
        new File(uri).delete();
      } catch {
        // The cache file is disposable; deleting it is best effort.
      }
      const waveform = samples.current.length > 0 ? samples.current : levels;
      const bundle = await getPreKeyBundle(peer.userId);
      const adapter = getCryptoAdapter();
      const envelope = await adapter.encryptVoice(bytes, bundle.devices);
      await enqueue({
        kind: 'drop',
        recipientId: peer.userId,
        objectId: uuid(),
        durationMs: Math.round(elapsed),
        waveform,
        envelope,
      });
      await Audio.setAudioModeAsync({ allowsRecording: false });
      await flushOutbox();
      messages.reload();
      unsent.reload();
    } catch (cause) {
      await Audio.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      setVoiceState('idle');
      setNotice(
        `${errorMessage(cause)} — encryption of the captured audio is unavailable in this build, so nothing was sent.`,
      );
    } finally {
      setSending(false);
    }
  };

  const onRelease = (): void => {
    if (voiceState !== 'recording') return;
    void sendRecording();
  };

  const openContact = (): void => {
    if (peer) router.push(`/contacts/${peer.id}`);
  };

  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={() => router.back()} style={styles.back}>
        <View style={[styles.backChevron, { borderColor: theme.colors.onSurfaceVariant }]} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`open ${peer?.displayName ?? 'contact'}`} onPress={openContact} style={styles.headerMain}>
        <ContactAvatar
          displayName={peer?.displayName ?? 'unknown'}
          avatarUrl={peer?.avatarUrl}
          size={40}
          verified={peer?.verified ?? false}
        />
        <View style={styles.headerText}>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-lg'], color: theme.colors.onBackground }}>
            {peer?.displayName ?? 'resolving…'}
          </Text>
          <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            {peer ? (peer.fingerprintChanged ? 'identity changed — verify again' : '@' + peer.username) : ' '}
          </Text>
        </View>
        <EncryptedBadge verified={peer?.verified ?? false} />
      </Pressable>
    </View>
  );

  if (resolving || contacts.loading || me.loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        {header}
        <LoadingBlock rows={3} />
      </View>
    );
  }

  if (!peer) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
        {header}
        <EmptyState
          title="conversation not found"
          message="This link points at a contact or a Drop that is not in your circle on this device."
          actionLabel="open circle"
          onAction={() => router.push('/(main)/circle')}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background, paddingTop: insets.top }]}>
      {header}

      <NoticeBanner
        text={
          notice ??
          (primed ? `Primed for a Drop to ${peer.displayName}. Hold the record button to capture it.` : '')
        }
        tone={notice ? 'warn' : 'info'}
      />

      {peer.isBlocked ? <ErrorState message={`${peer.displayName} is blocked. Unblock them from their card to send Drops.`} /> : null}

      {messages.loading ? <LoadingBlock rows={3} /> : null}
      {!messages.loading && messages.offline ? (
        <ErrorState offline message="You are offline. Only locally queued Drops are shown." onRetry={messages.reload} />
      ) : null}
      {!messages.loading && !messages.offline && messages.error ? (
        <ErrorState message={messages.error} onRetry={messages.reload} />
      ) : null}

      <ScrollView contentContainerStyle={[styles.list, { paddingTop: insets.top + theme.spacing.lg }]}>
        {thread.length === 0 && !messages.loading ? (
          <EmptyState
            title="no drops yet"
            message={`Hold the record button below to send ${peer.displayName} their first Drop.`}
          />
        ) : null}
        {thread.map((message) => {
          const outgoing = message.senderId === me.data?.id;
          const unread = !outgoing && !message.readAt;
          return (
            <ThreadBubble
              key={message.id}
              message={message}
              outgoing={outgoing}
              unread={unread}
              preferredFingerprint={peer?.verified ? (peer.fingerprint ?? undefined) : undefined}
              onMarkRead={() => {
                void sendReceipt(message.id, { type: 'read', at: new Date().toISOString() })
                  .then(messages.reload)
                  .catch((cause: unknown) => setNotice(errorMessage(cause)));
              }}
            />
          );
        })}
      </ScrollView>

      <View style={styles.recorder}>
        <PrivacyIndicator visible={voiceState === 'recording' || voiceState === 'locked'} label="recording drop" />
        {micBlocked ? (
          <NoticeBanner
            tone="warn"
            text="Microphone access is blocked in system settings. Open HUSHH settings to change it; recording stays disabled until you do."
          />
        ) : null}
        <RecordingIndicator visible={voiceState !== 'idle'} durationMs={durationMs} levels={levels} />
        <VoiceButton
          state={voiceState}
          durationMs={durationMs}
          accessibilityLabel={`record a drop for ${peer.displayName}`}
          onPressIn={() => {
            // Locked takes stop+send on tap; idle starts a new hold-to-record.
            if (voiceState === 'locked') {
              void sendRecording();
              return;
            }
            void startRecording();
          }}
          onPressOut={onRelease}
          onLongPress={lockRecording}
          onCancel={cancelRecording}
        />
        {sending ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            encrypting and queueing…
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  back: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  backChevron: { width: 10, height: 10, borderLeftWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }] },
  headerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  headerText: { flex: 1, gap: 2 },
  list: { padding: 20, gap: 12, flexGrow: 1 },
  bubble: { maxWidth: '80%', borderWidth: 1, borderRadius: 20, padding: 12, gap: 8 },
  bubbleMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  retry: { minHeight: 24, justifyContent: 'center', paddingHorizontal: 4 },
  recorder: { alignItems: 'center', gap: 12, paddingBottom: 24, paddingTop: 8 },
});