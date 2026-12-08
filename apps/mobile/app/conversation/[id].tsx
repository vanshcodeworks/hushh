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
  RecorderColumn,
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
import {
  deliveryLabel,
  enqueue,
  flushOutbox,
  getOutboxEntry,
  listUnsent,
  removeUnsentOutboxEntry,
  type OutboxRow,
} from '~/services/outbox';
import { rememberLastTarget } from '~/services/last-target';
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
  highlighted = false,
  autoplay = false,
  preferredFingerprint,
  onMarkRead,
}: {
  message: Message;
  outgoing: boolean;
  unread: boolean;
  /** Deep-linked target (`?dropId=` / widget & notification Play): ring it. */
  highlighted?: boolean;
  /** Play once on mount — only ever set together with `highlighted`. */
  autoplay?: boolean;
  preferredFingerprint?: string;
  onMarkRead: () => void;
}): React.ReactElement {
  const theme = useTheme();
  // An outgoing Drop is passed as `null` so the hook never stages a file that
  // this device cannot decrypt.
  const playback = useDropPlayback(outgoing ? null : message, { preferredFingerprint });
  const autoplayFired = useRef(false);

  // One-tap Play from a widget/notification/Drops deep link: start this Drop
  // (and only this Drop) as soon as its bubble mounts. `toggle` itself guards
  // expired/unavailable/consumed phases, so this can never fake playback.
  useEffect(() => {
    if (!autoplay || outgoing || autoplayFired.current) return;
    autoplayFired.current = true;
    playback.toggle();
    // `toggle` identity changes with playback state; firing on mount only is
    // the point, hence the ref guard above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, outgoing]);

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
          borderColor: unread || highlighted ? theme.colors.primary : theme.colors.outlineVariant,
          backgroundColor: outgoing ? theme.colors.surfaceElevated : theme.colors.surface,
        },
      ]}
    >
      <View style={styles.bubbleWave}>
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
            maxBars={36}
            accessibilityLabel={`waveform ${outgoing ? 'sent' : 'received'}`}
          />
        )}
      </View>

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

/**
 * A Drop still in the local outbox, shown in-thread with its TRUE queue state
 * (`deliveryLabel`) — never as sent. Failed rows get an inline Retry that
 * flushes the outbox.
 */
function UnsentBubble({
  row,
  onRetry,
}: {
  row: OutboxRow;
  onRetry: () => void;
}): React.ReactElement {
  const theme = useTheme();
  let waveform: number[] = [];
  try {
    const parsed: unknown = JSON.parse(row.waveform);
    if (Array.isArray(parsed)) waveform = parsed.filter((value): value is number => typeof value === 'number');
  } catch {
    waveform = [];
  }
  const failed = row.state === 'failed';
  return (
    <View
      accessibilityLabel={`queued drop, ${deliveryLabel(row)}`}
      style={[
        styles.bubble,
        styles.unsentBubble,
        {
          alignSelf: 'flex-end',
          borderColor: failed ? theme.colors.error : theme.colors.outlineVariant,
          backgroundColor: theme.colors.surfaceElevated,
        },
      ]}
    >
      <View style={styles.bubbleWave}>
        <Waveform values={waveform} height={30} maxBars={36} accessibilityLabel="waveform, waiting to send" />
      </View>
      <View style={styles.bubbleMeta}>
        <DurationLabel durationMs={row.duration_ms} />
        <Text
          allowFontScaling
          numberOfLines={2}
          style={{
            ...theme.typography['mono-sm'],
            color: failed ? theme.colors.error : theme.colors.onSurfaceVariant,
            flexShrink: 1,
          }}
        >
          {deliveryLabel(row)}
        </Text>
        {failed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="retry sending this drop"
            onPress={onRetry}
            style={styles.retry}
          >
            <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.primary }}>
              Retry
            </Text>
          </Pressable>
        ) : null}
        <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
          {new Date(row.created_at).toLocaleTimeString()}
        </Text>
      </View>
    </View>
  );
}

export default function ConversationRoute(): React.ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const target = routeParam(params.id);
  const primed = params.record === '1' || params.fromWidget === '1';
  // Explicit deep-link target (`?dropId=` from widget Play / notification tap /
  // Drops open). Without it, a `:id` that IS a message id (the legacy
  // hushh://drop/:id and hushh://widget/play/:id shape) counts as the target.
  const dropIdParam = routeParam(params.dropId);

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
  // Send-undo: row id of the just-queued (not yet sent) Drop, for 3 seconds.
  const [undoRowId, setUndoRowId] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<{ scrollTo: (options: { y: number; animated?: boolean }) => void } | null>(null);
  const bubbleOffsets = useRef(new Map<string, number>());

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

  const highlightedId = useMemo(() => {
    if (dropIdParam && thread.some((message) => message.id === dropIdParam)) return dropIdParam;
    if (thread.some((message) => message.id === target)) return target;
    return dropIdParam ?? null;
  }, [dropIdParam, target, thread]);

  // Locally queued Drops for this peer, oldest first, true state from the row.
  const peerUnsent = useMemo(() => {
    if (!peer) return [] as OutboxRow[];
    return (unsent.data ?? [])
      .filter((row) => row.recipient_id === peer.userId && row.room_id == null)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }, [unsent.data, peer]);

  // Deep-linked Play: bring the target bubble into view once it has laid out.
  useEffect(() => {
    if (!highlightedId) return;
    const y = bubbleOffsets.current.get(highlightedId);
    if (y === undefined) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - theme.spacing.lg), animated: false });
  }, [highlightedId, thread.length, theme.spacing.lg]);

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
      if (undoTimer.current) clearTimeout(undoTimer.current);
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
      const row = await enqueue({
        kind: 'drop',
        recipientId: peer.userId,
        objectId: uuid(),
        durationMs: Math.round(elapsed),
        waveform,
        envelope,
      });
      await Audio.setAudioModeAsync({ allowsRecording: false });
      await flushOutbox();
      // Remember the target for the home mic, and offer undo only while the
      // row is genuinely unsent — a sent row has left this device's control.
      void rememberLastTarget(peer.userId);
      const after = await getOutboxEntry(row.id).catch(() => undefined);
      if (after && after.state !== 'sent') {
        setUndoRowId(after.id);
        if (undoTimer.current) clearTimeout(undoTimer.current);
        undoTimer.current = setTimeout(() => setUndoRowId(null), 3000);
      }
      setVoiceState('idle');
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

  const retryOutbox = (): void => {
    void flushOutbox()
      .then(() => {
        unsent.reload();
        messages.reload();
      })
      .catch((cause: unknown) => setNotice(errorMessage(cause)));
  };

  const undoSend = (): void => {
    const id = undoRowId;
    if (!id) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoRowId(null);
    void removeUnsentOutboxEntry(id)
      .then((removed) => {
        unsent.reload();
        messages.reload();
        setNotice(
          removed
            ? 'Undone — that Drop was still queued on this device and nothing was sent.'
            : 'That Drop had already been sent, so it could not be undone.',
        );
      })
      .catch((cause: unknown) => setNotice(errorMessage(cause)));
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

      <ScrollView
        ref={(instance) => {
          scrollRef.current = instance as unknown as typeof scrollRef.current;
        }}
        contentContainerStyle={[styles.list, { paddingTop: insets.top + theme.spacing.lg }]}
      >
        {thread.length === 0 && peerUnsent.length === 0 && !messages.loading ? (
          <EmptyState
            title="no drops yet"
            message={`Hold the record button below to send ${peer.displayName} their first Drop.`}
          />
        ) : null}
        {thread.map((message) => {
          const outgoing = message.senderId === me.data?.id;
          const unread = !outgoing && !message.readAt;
          const highlighted = message.id === highlightedId;
          return (
            <View
              key={message.id}
              onLayout={(event) => {
                bubbleOffsets.current.set(message.id, event.nativeEvent.layout.y);
              }}
            >
              <ThreadBubble
                message={message}
                outgoing={outgoing}
                unread={unread}
                highlighted={highlighted}
                autoplay={highlighted}
                preferredFingerprint={peer?.verified ? (peer.fingerprint ?? undefined) : undefined}
                onMarkRead={() => {
                  void sendReceipt(message.id, { type: 'read', at: new Date().toISOString() })
                    .then(messages.reload)
                    .catch((cause: unknown) => setNotice(errorMessage(cause)));
                }}
              />
            </View>
          );
        })}
        {peerUnsent.map((row) => (
          <UnsentBubble key={row.id} row={row} onRetry={retryOutbox} />
        ))}
      </ScrollView>

      {micBlocked ? (
        <View style={[styles.recorderBanner, { paddingHorizontal: theme.spacing.lg }]}>
          <NoticeBanner
            tone="warn"
            text="Microphone access is blocked in system settings. Open HUSHH settings to change it; recording stays disabled until you do."
          />
        </View>
      ) : null}
      <RecorderColumn
        state={voiceState}
        durationMs={durationMs}
        levels={levels}
        bottomInset={insets.bottom}
        accessibilityLabel={`record a drop for ${peer.displayName}`}
        sendLabel={`send this drop to ${peer.displayName}`}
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
        onSend={() => void sendRecording()}
      >
        {undoRowId ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.undoToast,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.radius.full,
                paddingHorizontal: theme.spacing.md,
                minHeight: theme.touch.minTarget,
              },
            ]}
          >
            <Text allowFontScaling numberOfLines={1} style={{ ...theme.typography['label-sm'], color: theme.colors.onSurfaceVariant, flexShrink: 1 }}>
              Drop queued on this device
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="undo send"
              onPress={undoSend}
              style={styles.undoButton}
            >
              <Text allowFontScaling style={{ ...theme.typography['label-sm'], color: theme.colors.primary }}>
                Undo
              </Text>
            </Pressable>
          </View>
        ) : null}
        {sending ? (
          <Text allowFontScaling style={{ ...theme.typography['mono-sm'], color: theme.colors.onSurfaceVariant }}>
            encrypting and queueing…
          </Text>
        ) : null}
      </RecorderColumn>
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
  bubble: { maxWidth: '80%', borderWidth: 1, borderRadius: 20, padding: 12, gap: 8, overflow: 'hidden', flexShrink: 1 },
  bubbleWave: { width: '100%', maxWidth: '100%', overflow: 'hidden', flexShrink: 1 },
  unsentBubble: { opacity: 0.9 },
  bubbleMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  retry: { minHeight: 24, justifyContent: 'center', paddingHorizontal: 4 },
  recorderBanner: { paddingTop: 8 },
  undoToast: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1 },
  undoButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});