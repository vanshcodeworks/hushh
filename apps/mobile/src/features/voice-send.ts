/**
 * The ONE record → encrypt → send implementation shared by every HUSHH voice
 * variant: Drop, Ping, Voicemail, Wave, Capsule and Room drop.
 *
 * The contract this module keeps, in order:
 *   1. Plaintext audio exists only inside `captureEncryptedAudio`, in memory,
 *      for the microseconds between stopping the recorder and handing the bytes
 *      to the crypto adapter. It is never returned, never stored and never
 *      uploaded. The cache file is deleted immediately after it is read.
 *   2. What is uploaded is always `JSON.stringify(envelope)` — ciphertext plus
 *      opaque wrapped-key metadata. The outbox already works this way; the
 *      direct (Capsule/Wave) path goes through the same media helpers so both
 *      paths are byte-for-byte the same shape.
 *   3. Delivery is only claimed from the queue row's real state. A locally
 *      queued item is reported as `Queued · waiting for network`, never as sent.
 *
 * Screens use `useVoiceRecorder` for the microphone lifecycle and
 * `captureEncryptedAudio` for the encryption, then decide delivery themselves:
 *   - Ping / Voicemail / Room drop → `sendVoiceMessage` (outbox, offline-safe)
 *   - Wave / Capsule → `uploadEncryptedAudio` + the variant's own service call
 *     (online only, and each screen says so)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Audio from 'expo-audio';
import { File } from 'expo-file-system';
import { isEnabled, stateOf } from '@hushh/config';
import type { DeviceBundle, EncryptedEnvelope, FeatureFlag, MessageKind, Waveform } from '@hushh/contracts';
import type { AudioRecorder, RecordingOptions } from 'expo-audio';
import type { VoiceButtonState } from '~/components/VoiceButton';
import { errorMessage } from '~/services/api-client';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { getPreKeyBundle } from '~/services/devices';
import { sha256Base64, utf8ToBytes } from '~/services/encoding';
import { completeUpload, getUploadUrl, uploadCiphertext } from '~/services/media';
import { uuid } from '~/services/uuid';
import {
  deliveryLabel,
  enqueue,
  flushOutbox,
  getOutboxEntry,
  type FlushResult,
  type OutboxRow,
  type OutboxState,
} from '~/services/outbox';

/* ------------------------------------------------------------------ *
 * Recording configuration
 * ------------------------------------------------------------------ */

export const SAMPLE_INTERVAL_MS = 100;
/** WaveformSchema allows at most 160 samples; each one is 0..1. */
export const MAX_LEVELS = 120;

export const RECORDING_OPTIONS: RecordingOptions = {
  ...Audio.RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

/** Duration bounds per variant, enforced by `useVoiceRecorder`. */
export const PING_MIN_MS = 2_000;
export const PING_MAX_MS = 10_000;
export const VOICEMAIL_MIN_MS = 1_000;
export const VOICEMAIL_MAX_MS = 60_000;
export const WAVE_MIN_MS = 1_000;
export const WAVE_MAX_MS = 30_000;
export const CAPSULE_MIN_MS = 1_000;
export const CAPSULE_MAX_MS = 60_000;
/** A Wave disappears by default; the API rejects an expiry in the past. */
export const WAVE_DEFAULT_EXPIRY_MS = 24 * 60 * 60 * 1000;
/** Optional one-hour self-destruct for a Ping. */
export const PING_DEFAULT_EXPIRY_MS = 60 * 60 * 1000;
/** CreateWaveRequestSchema caps recipientIds at 200. */
export const MAX_WAVE_RECIPIENTS = 200;

/** Maps a dBFS metering value onto the 0..1 waveform range. */
export function levelFromMetering(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value)) return 0.08;
  if (value > 0) return Math.min(1, value);
  return Math.min(1, Math.max(0, (value + 60) / 60));
}

/* ------------------------------------------------------------------ *
 * Encrypted audio
 * ------------------------------------------------------------------ */

export interface EncryptedAudio {
  /** AEAD envelope. The only object that is ever uploaded, queued or sent. */
  envelope: EncryptedEnvelope;
  durationMs: number;
  waveform: Waveform;
}

/** The exact bytes the outbox uploads: the serialized envelope, never audio. */
export function envelopeToBytes(envelope: EncryptedEnvelope): Uint8Array {
  return utf8ToBytes(JSON.stringify(envelope));
}

/**
 * Encrypts captured audio for one or more users by resolving each of their
 * prekey bundles first. Fails loudly — never silently drops a recipient, which
 * would produce an envelope nobody could open.
 */
export async function encryptVoiceFor(
  plaintext: Uint8Array,
  recipientUserIds: readonly string[],
): Promise<EncryptedEnvelope> {
  const unique = [...new Set(recipientUserIds.filter((id) => typeof id === 'string' && id.length > 0))];
  if (unique.length === 0) throw new Error('No recipient is selected, so nothing can be encrypted.');
  if (unique.length > MAX_WAVE_RECIPIENTS) {
    throw new Error(`A Wave can carry at most ${MAX_WAVE_RECIPIENTS} recipients.`);
  }
  const devices: DeviceBundle[] = [];
  const missing: string[] = [];
  for (const userId of unique) {
    const bundle = await getPreKeyBundle(userId);
    if (!bundle.devices.length) {
      missing.push(userId);
      continue;
    }
    devices.push(...bundle.devices);
  }
  if (missing.length > 0) {
    throw new Error(
      `${missing.length === 1 ? 'A recipient has' : `${missing.length} recipients have`} no registered device, so the recording cannot be encrypted for them.`,
    );
  }
  return getCryptoAdapter().encryptVoice(plaintext, devices);
}

/**
 * Stops the recorder, reads the captured file, deletes it, and encrypts the
 * bytes for the given recipients. This is the only place plaintext audio is
 * held, and it never leaves this function.
 */
export async function captureEncryptedAudio(
  recorder: AudioRecorder,
  recipientUserIds: readonly string[],
  waveform: Waveform,
): Promise<EncryptedAudio> {
  const uri = recorder.uri;
  const elapsed = recorder.getStatus().durationMillis;
  if (!uri || elapsed < 1) {
    await recorder.stop().catch(() => undefined);
    throw new Error('The recording was too short to send.');
  }
  await recorder.stop();
  const bytes = await new File(uri).bytes();
  try {
    new File(uri).delete();
  } catch {
    // The cache file is disposable; deleting it is best effort.
  }
  const envelope = await encryptVoiceFor(bytes, recipientUserIds);
  return { envelope, durationMs: Math.round(elapsed), waveform };
}

/* ------------------------------------------------------------------ *
 * Sending
 * ------------------------------------------------------------------ */

/** Variants that ride the offline-safe outbox queue. */
export type QueuedVoiceKind = Extract<MessageKind, 'drop' | 'ping' | 'voicemail' | 'room_drop'>;

export interface VoiceMessageTarget {
  kind: QueuedVoiceKind;
  recipientId?: string;
  roomId?: string;
  replyToId?: string;
  /** ISO timestamp; when set the server expires the message. */
  expiresAt?: string;
  playOnce?: boolean;
}

export interface VoiceSendOutcome {
  /** The local queue row, so the UI can show attempts and the last error. */
  row: OutboxRow;
  /** The row's state after a flush attempt. */
  state: OutboxState;
  /** `Queued · waiting for network`, `Sent`, or the failure reason. */
  label: string;
  /** True when only a local queue entry exists — nothing was delivered. */
  queued: boolean;
  flush: FlushResult;
}

/**
 * Queues an encrypted recording and flushes the outbox. The reported state is
 * read back from the row itself, so a queued item is never reported as sent.
 */
export async function sendVoiceMessage(
  recording: EncryptedAudio,
  target: VoiceMessageTarget,
): Promise<VoiceSendOutcome> {
  const row = await enqueue({
    kind: target.kind,
    recipientId: target.recipientId,
    roomId: target.roomId,
    replyToId: target.replyToId,
    objectId: uuid(),
    durationMs: recording.durationMs,
    waveform: recording.waveform,
    expiresAt: target.expiresAt,
    playOnce: target.playOnce,
    envelope: recording.envelope,
  });
  const flush = await flushOutbox();
  const after = (await getOutboxEntry(row.id)) ?? row;
  return {
    row: after,
    state: after.state,
    label: deliveryLabel(after),
    queued: after.state !== 'sent',
    flush,
  };
}

/**
 * Uploads encrypted audio for the variants that are created immediately by
 * their own endpoint (Wave, Capsule). Same checksum + presigned PUT + complete
 * sequence the outbox uses, so the server always sees ciphertext and a verified
 * object. Requires the network; there is no queue for these yet.
 */
export async function uploadEncryptedAudio(
  envelope: EncryptedEnvelope,
  filenameHint: string,
): Promise<string> {
  const bytes = envelopeToBytes(envelope);
  const checksum = await sha256Base64(bytes);
  const upload = await getUploadUrl({
    contentType: 'application/octet-stream',
    sizeBytes: bytes.length,
    checksumSha256: checksum,
    filenameHint: filenameHint.slice(0, 128),
  });
  await uploadCiphertext(bytes, upload);
  const completed = await completeUpload({ objectId: upload.objectId, checksumSha256: checksum });
  return completed.objectId;
}

/* ------------------------------------------------------------------ *
 * The recorder hook
 * ------------------------------------------------------------------ */

export interface VoiceRecorderOptions {
  /** Recipient user ids, resolved at the instant the recording is sent. */
  recipientIds: () => readonly string[];
  flag: FeatureFlag;
  /** Human feature name used in the "not available yet" copy. */
  featureName: string;
  minMs: number;
  maxMs: number;
  /** Accessibility label for the record control. */
  label: string;
  /** Called with the encrypted audio; the screen decides how it is sent. */
  onCaptured: (recording: EncryptedAudio) => void | Promise<void>;
}

export interface VoiceRecorderControls {
  state: VoiceButtonState;
  durationMs: number;
  levels: readonly number[];
  notice: string | null;
  micBlocked: boolean;
  sending: boolean;
  clearNotice: () => void;
  start: () => Promise<void>;
  cancel: () => void;
  /** Stops the recorder and hands the encrypted audio to `onCaptured`. */
  send: () => Promise<void>;
  /** Keeps recording after release, for hands-free capture. */
  lock: () => void;
}

/**
 * Microphone lifecycle for every voice variant: permission, metering, the
 * min/max duration contract, unlock-on-unmount, and one encryption path.
 *
 * Releasing before `minMs` cancels the take with an explanation; reaching
 * `maxMs` stops and sends automatically.
 */
export function useVoiceRecorder(options: VoiceRecorderOptions): VoiceRecorderControls {
  const recorder = Audio.useAudioRecorder(RECORDING_OPTIONS);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [state, setState] = useState<VoiceButtonState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);

  const samples = useRef<number[]>([]);
  const sampleTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const sending = useRef(false);
  const startingRef = useRef(false);
  const alive = useRef(true);
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  useEffect(
    () => () => {
      alive.current = false;
      if (sampleTimer.current) clearInterval(sampleTimer.current);
      sampleTimer.current = null;
      if (recorderRef.current.isRecording) void recorderRef.current.stop().catch(() => undefined);
    },
    [],
  );

  const stopSampling = useCallback((): void => {
    if (sampleTimer.current) clearInterval(sampleTimer.current);
    sampleTimer.current = null;
  }, []);

  const releaseAudioSession = useCallback((): void => {
    void Audio.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, []);

  const cancel = useCallback((): void => {
    stopSampling();
    if (recorderRef.current.isRecording) void recorderRef.current.stop().catch(() => undefined);
    setState('idle');
    setDurationMs(0);
    setLevels([]);
    samples.current = [];
    releaseAudioSession();
  }, [releaseAudioSession, stopSampling]);

  // Android pauses MediaRecorder when the app backgrounds; expo-audio then
  // tries to resume() it on foreground and throws IllegalStateException,
  // crashing the dev client. Cancel the take on background instead.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && recorderRef.current.isRecording) {
        cancel();
        setNotice('Recording cancelled — the app was backgrounded. Nothing was sent.');
      }
    });
    return () => subscription.remove();
  }, [cancel]);

  const send = useCallback((): Promise<void> => {
    if (sending.current) return Promise.resolve();
    const current = optionsRef.current;
    const elapsed = (() => {
      try {
        return recorderRef.current.getStatus().durationMillis || durationMs;
      } catch {
        return durationMs;
      }
    })();
    if (elapsed < current.minMs) {
      cancel();
      setNotice(
        `${current.label} needs at least ${Math.ceil(current.minMs / 1000)} seconds — this take was cancelled, nothing was sent.`,
      );
      return Promise.resolve();
    }
    sending.current = true;
    setState('sending');
    return (async () => {
      try {
        const waveform = samples.current.length > 0 ? samples.current : levels;
        const recording = await captureEncryptedAudio(
          recorderRef.current,
          current.recipientIds(),
          waveform,
        );
        if (!alive.current) return;
        await current.onCaptured(recording);
      } catch (cause) {
        if (!alive.current) return;
        releaseAudioSession();
        setNotice(`${errorMessage(cause)} — the take was discarded and nothing was sent.`);
      } finally {
        sending.current = false;
        if (alive.current) {
          setDurationMs(0);
          setLevels([]);
          setState('idle');
        }
      }
    })();
  }, [cancel, durationMs, levels, releaseAudioSession]);

  const sendRef = useRef(send);
  sendRef.current = send;

  const start = useCallback((): Promise<void> => {
    const current = optionsRef.current;
    if (state !== 'idle' || sending.current || startingRef.current || recorderRef.current.isRecording) {
      return Promise.resolve();
    }
    if (!isEnabled(current.flag)) {
      setNotice(`${current.featureName} is not available yet. Rollout state for ${current.flag}: ${stateOf(current.flag)}.`);
      return Promise.resolve();
    }
    setNotice(null);
    startingRef.current = true;
    return (async () => {
      try {
        const permission = await Audio.requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setMicBlocked(!permission.canAskAgain);
          setNotice(
            permission.canAskAgain
              ? 'Microphone access is required to record.'
              : 'Microphone access is blocked in system settings. Open HUSHH settings to change it.',
          );
          return;
        }
        samples.current = [];
        setLevels([]);
        setDurationMs(0);
        await recorderRef.current.prepareToRecordAsync();
        await Audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        recorderRef.current.record();
        setState('recording');
        sampleTimer.current = setInterval(() => {
          let status: Audio.RecorderState;
          try {
            status = recorderRef.current.getStatus();
          } catch {
            return;
          }
          const level = levelFromMetering(status.metering);
          samples.current = [...samples.current, level].slice(-MAX_LEVELS);
          setLevels(samples.current);
          setDurationMs(status.durationMillis);
          if (status.durationMillis >= current.maxMs) {
            stopSampling();
            void sendRef.current();
          }
        }, SAMPLE_INTERVAL_MS);
      } catch (cause) {
        setNotice(errorMessage(cause));
      } finally {
        startingRef.current = false;
      }
    })();
  }, [state, stopSampling]);

  const lock = useCallback((): void => {
    if (state === 'recording') setState('locked');
  }, [state]);

  const clearNotice = useCallback((): void => setNotice(null), []);

  return {
    state,
    durationMs,
    levels,
    notice,
    micBlocked,
    sending: state === 'sending',
    clearNotice,
    start,
    cancel,
    send,
    lock,
  };
}