/**
 * `useDropPlayback(message)` — play one encrypted voice Drop.
 *
 * This hook owns the whole playback lifecycle for a single message: it decrypts
 * through `~/features/audio/playback`, stages the plaintext in the cache directory,
 * plays it with expo-audio and is responsible for deleting that file again.
 *
 * States (see `DropPlaybackPhase`):
 *   idle        nothing staged yet
 *   loading     downloading / verifying / decrypting / writing the temp file
 *   playing     audio is audible
 *   paused      audio is staged and stopped mid-Drop
 *   expired     `expiresAt` has passed — no download is attempted
 *   unavailable the envelope has no wrapped key for this device (also the honest
 *               answer for Drops we sent, which are wrapped for the recipient only)
 *   consumed    a play-once Drop was played to the end and deleted
 *   error       anything else, with `retry()` available
 *
 * Guarantees:
 * - The plaintext file is deleted when playback finishes, when the hook unmounts,
 *   when the app goes to the background, and on any error. Each path goes through
 *   `release()`, which is idempotent and clears its refs before deleting.
 * - No audio is ever invented: if decryption fails the hook stays in `error` and
 *   shows the real reason.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Audio from 'expo-audio';
import type { AudioPlayer, AudioStatus } from 'expo-audio';
import type { Message } from '@hushh/contracts';
import {
  DropPlaybackError,
  claimAudioFocus,
  deletePlaintextFile,
  isExpired,
  prepareDropPlayback,
  purgeStalePlaintextFiles,
  releaseAudioFocus,
  type DropPlaybackFailure,
} from '~/features/audio/playback';
import { deleteMessage, sendReceipt } from '~/services/messages';
import { realtime } from '~/services/realtime';

export type DropPlaybackPhase =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'expired'
  | 'unavailable'
  | 'consumed'
  | 'error';

/** Playback rates the product supports; `PlaybackControls` cycles this order. */
export const PLAYBACK_RATES = [1, 1.25, 1.5, 2] as const;

/** Status updates at 100 ms keep the waveform progress bar smooth. */
const UPDATE_INTERVAL_MS = 100;

interface StatusSubscription {
  remove(): void;
}

export interface DropPlayback {
  phase: DropPlaybackPhase;
  playing: boolean;
  loading: boolean;
  /** Position within the current playback, milliseconds. */
  positionMs: number;
  /** Real duration once the player knows it, otherwise the server's value. */
  durationMs: number;
  /** `positionMs / durationMs`, 0..1. Drives `Waveform` / `PlaybackControls`. */
  progress: number;
  rate: number;
  error: string | null;
  /** True for a play-once Drop that has already been played here. */
  consumed: boolean;
  expired: boolean;
  /** Start, pause, resume or (after a failure) retry. */
  toggle: () => void;
  seek: (progress: number) => void;
  cycleRate: () => void;
  retry: () => void;
}

export interface UseDropPlaybackOptions {
  /** Verified contact fingerprint: disambiguates the sender device. */
  preferredFingerprint?: string;
  /** Send a `played` receipt when playback reaches the end. Default `true`. */
  sendPlayedReceipt?: boolean;
}

/**
 * Play one Drop. Pass `null` and the hook stays idle rather than pretending a
 * player exists.
 */
export function useDropPlayback(
  message: Message | null | undefined,
  options: UseDropPlaybackOptions = {},
): DropPlayback {
  const { preferredFingerprint, sendPlayedReceipt = true } = options;

  const [phase, setPhase] = useState<DropPlaybackPhase>('idle');
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(message?.durationMs ?? 0);
  const [rate, setRate] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);
  const [consumed, setConsumed] = useState(false);

  const playerRef = useRef<AudioPlayer | null>(null);
  const statusRef = useRef<StatusSubscription | null>(null);
  const uriRef = useRef<string | null>(null);
  const finishedRef = useRef(false);
  const phaseRef = useRef<DropPlaybackPhase>('idle');
  const runRef = useRef(0);

  /** Latest message without re-keying every effect on a new object identity. */
  const messageRef = useRef(message);
  messageRef.current = message;
  const messageId = message?.id ?? null;

  phaseRef.current = phase;

  const setPhaseSafely = useCallback((next: DropPlaybackPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  /**
   * In-app audio focus: while this Drop plays, a second one tapping play asks
   * this one to pause instead of overlapping voices.
   */
  const focusRef = useRef<{ yield(): void } | null>(null);
  if (!focusRef.current) {
    focusRef.current = {
      yield: () => {
        if (phaseRef.current !== 'playing') return;
        playerRef.current?.pause();
        setPhaseSafely('paused');
      },
    };
  }
  const focus = focusRef.current;

  /**
   * Stop the player, drop every reference and delete the plaintext file.
   * Idempotent: refs are cleared before any delete, so a superseded session can
   * never remove the file a newer session is playing.
   */
  const release = useCallback(async () => {
    const player = playerRef.current;
    playerRef.current = null;
    statusRef.current?.remove();
    statusRef.current = null;
    const uri = uriRef.current;
    uriRef.current = null;
    finishedRef.current = false;
    runRef.current += 1;
    releaseAudioFocus(focus);
    if (player) {
      try {
        player.pause();
      } catch {
        // A player that cannot be paused is still removed below.
      }
      try {
        player.remove();
      } catch {
        // Already gone; nothing to release.
      }
    }
    if (uri) await deletePlaintextFile(uri);
  }, [focus]);

  /** Delete a play-once Drop on the server, exactly once. */
  const consume = useCallback(async (id: string) => {
    setConsumed(true);
    try {
      await deleteMessage(id);
    } catch {
      // The local mark stands either way: this Drop must not play twice here.
    }
  }, []);

  const onStatus = useCallback(
    (status: AudioStatus) => {
      if (!playerRef.current) return;
      const fallbackMs = messageRef.current?.durationMs ?? 0;
      setDurationMs(status.duration > 0 ? status.duration * 1000 : fallbackMs);
      setPositionMs(Math.max(0, Math.round(status.currentTime * 1000)));

      if (status.error) {
        void (async () => {
          const detail = status.error ?? 'playback failed';
          await release();
          setError(detail);
          setPhaseSafely('error');
        })();
        return;
      }

      // A Drop is "played" when the player says it finished, or when the position
      // has reached the end and nothing is playing any more. Both are guarded so
      // the file is deleted and (for play-once) the Drop is consumed exactly once.
      const reachedEnd = status.duration > 0 && status.currentTime >= status.duration - 0.05;
      if ((status.didJustFinish || reachedEnd) && !finishedRef.current) {
        finishedRef.current = true;
        const current = messageRef.current;
        if (!current) return;
        const playOnce = current.playOnce === true;
        void (async () => {
          await release();
          setPositionMs(0);
          // The receipt goes first: a play-once Drop is deleted right after and
          // the server would reject the receipt for a deleted Drop.
          if (sendPlayedReceipt) {
            try {
              await sendReceipt(current.id, { type: 'played', at: new Date().toISOString() });
            } catch {
              // A failed receipt must not break playback or the local state.
            }
          }
          if (playOnce) {
            await consume(current.id);
            setPhaseSafely('consumed');
          } else {
            setPhaseSafely('idle');
          }
        })();
        return;
      }

      // `isBuffering` is true while the player is still filling; that is not a
      // user pause and must not flip the state.
      if (status.playing) {
        if (phaseRef.current !== 'playing' && phaseRef.current !== 'loading') setPhaseSafely('playing');
      } else if (phaseRef.current === 'playing' && !status.isBuffering) {
        setPhaseSafely('paused');
      }
    },
    [consume, release, sendPlayedReceipt, setPhaseSafely],
  );

  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  /** Prepare, stage, create the player and start playing. */
  const prepareAndPlay = useCallback(async () => {
    const current = messageRef.current;
    if (!current) return;
    const run = ++runRef.current;
    setError(null);
    setPositionMs(0);
    setDurationMs(current.durationMs);
    setPhaseSafely('loading');

    let stagedUri: string | null = null;
    try {
      if (isExpired(current)) {
        throw new DropPlaybackError('expired', current.id, 'this Drop has expired and can no longer be played');
      }
      const prepared = await prepareDropPlayback(current, { preferredFingerprint });
      stagedUri = prepared.uri;
      if (run !== runRef.current) {
        // A newer request superseded this one; drop the staged file immediately.
        await deletePlaintextFile(prepared.uri);
        return;
      }

      // Voice playback must not be silenced by the ringer switch, but it must not
      // keep the microphone open and must not outlive the foreground.
      try {
        await Audio.setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
          interruptionMode: 'doNotMix',
        });
      } catch {
        // A device that refuses the audio mode can still play; focus is best effort.
      }

      const player = createPlayer(prepared.uri);
      playerRef.current = player;
      uriRef.current = prepared.uri;
      statusRef.current = player.addListener('playbackStatusUpdate', (status) => onStatusRef.current(status));
      if (rate !== 1) player.setPlaybackRate(rate);
      claimAudioFocus(focus);
      player.play();
      if (run === runRef.current) setPhaseSafely('playing');
    } catch (cause) {
      if (stagedUri) await deletePlaintextFile(stagedUri);
      await release();
      const reason: DropPlaybackFailure | null = cause instanceof DropPlaybackError ? cause.reason : null;
      setError(cause instanceof Error ? cause.message : 'this Drop could not be played');
      setPhaseSafely(reason === 'expired' ? 'expired' : reason === 'unavailable' ? 'unavailable' : 'error');
    }
  }, [focus, preferredFingerprint, rate, release, setPhaseSafely]);

  const toggle = useCallback(() => {
    const current = phaseRef.current;
    // Nothing to toggle while a session is starting, or once the Drop cannot be
    // played at all on this device.
    if (current === 'loading' || current === 'expired' || current === 'unavailable' || current === 'consumed') return;
    if (current === 'playing') {
      playerRef.current?.pause();
      setPhaseSafely('paused');
      return;
    }
    if (current === 'paused') {
      playerRef.current?.play();
      setPhaseSafely('playing');
      return;
    }
    void prepareAndPlay();
  }, [prepareAndPlay, setPhaseSafely]);

  const seek = useCallback(
    (progress: number) => {
      const player = playerRef.current;
      if (!player) return;
      const clamped = Math.max(0, Math.min(1, progress));
      const totalMs = durationMs > 0 ? durationMs : (messageRef.current?.durationMs ?? 0);
      const seconds = Math.max(0, (clamped * totalMs) / 1000);
      void player.seekTo(seconds).catch(() => undefined);
      setPositionMs(Math.round(clamped * Math.max(0, totalMs)));
    },
    [durationMs],
  );

  const cycleRate = useCallback(() => {
    setRate((current) => {
      const index = PLAYBACK_RATES.indexOf(current as (typeof PLAYBACK_RATES)[number]);
      const next = PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length] ?? 1;
      playerRef.current?.setPlaybackRate(next);
      return next;
    });
  }, []);

  const retry = useCallback(() => {
    void prepareAndPlay();
  }, [prepareAndPlay]);

  /* Stale plaintext from a killed process is swept once per app launch. */
  useEffect(() => {
    void purgeStalePlaintextFiles().catch(() => undefined);
    return undefined; // a promise-returning cleanup is not a valid destructor
  }, []);

  /* A message swap starts a new session: the old file is not the new Drop. */
  useEffect(() => {
    void (async () => {
      await release();
      setPositionMs(0);
      setError(null);
      setConsumed(false);
      const next = messageRef.current;
      setDurationMs(next?.durationMs ?? 0);
      setPhaseSafely(next && isExpired(next) ? 'expired' : 'idle');
    })();
  }, [messageId, release, setPhaseSafely]);

  /* Leaving the screen: delete the plaintext and release the player. */
  useEffect(() => {
    return () => {
      // `release` is async; void it so the destructor stays synchronous.
      void release();
    };
  }, [release]);

  /* Audio focus: backgrounding stops playback and deletes the plaintext. */
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') return;
      if (phaseRef.current !== 'playing' && phaseRef.current !== 'paused' && phaseRef.current !== 'loading') return;
      void (async () => {
        await release();
        setPositionMs(0);
        setPhaseSafely('idle');
      })();
    });
    return () => subscription.remove();
  }, [release, setPhaseSafely]);

  /* A call takes the audio focus: pause, keep the file so it can be resumed. */
  useEffect(() => {
    return realtime.subscribe((event) => {
      if (event.type !== 'call.incoming' && event.type !== 'call.accepted') return;
      if (phaseRef.current !== 'playing') return;
      playerRef.current?.pause();
      setPhaseSafely('paused');
    });
  }, [setPhaseSafely]);

  return useMemo<DropPlayback>(
    () => ({
      phase,
      playing: phase === 'playing',
      loading: phase === 'loading',
      positionMs,
      durationMs,
      progress: durationMs > 0 ? Math.max(0, Math.min(1, positionMs / durationMs)) : 0,
      rate,
      error,
      consumed,
      expired: phase === 'expired' || isExpired(message ?? { expiresAt: null }),
      toggle,
      seek,
      cycleRate,
      retry,
    }),
    [consumed, cycleRate, durationMs, error, message, phase, positionMs, rate, retry, seek, toggle],
  );
}

/** Create a player for one local file. Never called before the file exists. */
function createPlayer(uri: string): AudioPlayer {
  return Audio.createAudioPlayer({ uri }, { updateInterval: UPDATE_INTERVAL_MS });
}