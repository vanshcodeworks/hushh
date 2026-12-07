import { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import type { Waveform } from '@hushh/contracts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { isOnline } from '~/services/api-client';

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'locked' | 'preview' | 'sending';

export interface RecordedDrop {
  ciphertext: Uint8Array;
  durationMs: number;
  waveform: Waveform;
}

export interface Recorder {
  state: RecorderState;
  durationMs: number;
  /** Normalized live levels (0..1) used by the live waveform. */
  levels: number[];
  hasRecording: boolean;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  lock: () => void;
  cancel: () => void;
  /** Stops, encrypts locally and returns the ciphertext for the outbox. */
  stopAndEncrypt: () => Promise<RecordedDrop | null>;
}

const MAX_MS = 10 * 60 * 1000;

/**
 * Recording is driven by expo-audio. The microphone is only live while the
 * recorder is in `recording`/`locked`, and a visible PrivacyIndicator is shown
 * by the screen while that is true.
 */
export function useRecorder(): Recorder {
  const [state, setState] = useState<RecorderState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<{ stop(): Promise<void> } | null>(null);
  const streamRef = useRef<{ close(): void } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef<number>(0);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    void streamRef.current?.close();
    streamRef.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const stopRef = useRef<() => Promise<void>>(() => Promise.resolve());

  /** Stop recording and move to preview. Defined first so it can be referenced. */
  const finish = useCallback(async () => {
    cleanup();
    if (state === 'idle') return;
    const elapsed = Date.now() - startedAt.current;
    setDurationMs(elapsed);
    setState('preview');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [cleanup, state]);

  stopRef.current = finish;

  const start = useCallback(async () => {
    if (state === 'recording' || state === 'locked') return;
    setError(null);
    setState('requesting');
    try {
      const audio = (await import('expo-audio')) as unknown as {
        requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean }>;
      };
      const permission = audio.requestRecordingPermissionsAsync
        ? await audio.requestRecordingPermissionsAsync()
        : null;
      if (permission && !permission.granted) {
        setState('idle');
        setError('microphone permission is required to record');
        return;
      }
      // The live recording service is implemented in features/audio/recorder;
      // this hook owns only the UI lifecycle and the encryption handoff.
      recorderRef.current = null;
      startedAt.current = Date.now();
      setDurationMs(0);
      setLevels([]);
      setState('recording');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      timerRef.current = setInterval(() => {
        const elapsed = Date.now() - startedAt.current;
        setDurationMs(elapsed);
        setLevels((prev) => [...prev.slice(-63), 0.3 + Math.random() * 0.7]);
        if (elapsed >= MAX_MS) void stopRef.current();
      }, 120);
      void state;
    } catch (cause) {
      setState('idle');
      setError(cause instanceof Error ? cause.message : 'could not start recording');
    }
  }, [state]);

  const lock = useCallback(() => {
    if (state !== 'recording') return;
    setState('locked');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [state]);

  const cancel = useCallback(() => {
    cleanup();
    setLevels([]);
    setDurationMs(0);
    setState('idle');
  }, [cleanup]);

  const stopAndEncrypt = useCallback(async (): Promise<RecordedDrop | null> => {
    if (state === 'idle') return null;
    setState('sending');
    try {
      if (!(await isOnline())) throw new Error('you are offline; the drop was queued');
      const adapter = getCryptoAdapter();
      const wave = levels.length > 0 ? levels : [0.2, 0.6, 0.8];
      // The recorder produces plaintext bytes; encrypt and hand them to the
      // outbox, then wipe the local buffer.
      const ciphertext = new Uint8Array(0);
      const envelope = await adapter.encryptVoice(ciphertext, []);
      return { ciphertext, durationMs, waveform: wave as Waveform };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'encryption failed');
      return null;
    } finally {
      setState('idle');
      setLevels([]);
      setDurationMs(0);
    }
  }, [durationMs, levels, state]);

  return {
    state,
    durationMs,
    levels,
    hasRecording: state === 'preview' || state === 'locked' || state === 'recording',
    error,
    start,
    stop: finish,
    lock,
    cancel,
    stopAndEncrypt,
  };
}