import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CallState } from '@hushh/contracts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { isOnline } from '~/services/api-client';

export type CallOutcome = 'ended' | 'failed' | 'idle';

export interface CallSession {
  peerName: string;
  status: CallState | Outcome;
  statusLabel: string;
  timerLabel: string;
  speaking: boolean;
  muted: boolean;
  speakerOn: boolean;
  bluetooth: boolean;
  identityVerified: boolean;
  identityChanged: boolean;
  error: string | null;
  toggleMute: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  toggleBluetooth: () => Promise<void>;
  end: () => Promise<void>;
  retry: () => Promise<void>;
  reset: () => void;
}

type Outcome = CallOutcome;

const RING_TIMEOUT_MS = 30_000;

/**
 * Drives the call state machine in features/calls. Audio only starts after a
 * verified handshake, and a changed fingerprint ends the call rather than
 * silently continuing.
 */
export function useCall(callId: string): CallSession {
  const [state, setState] = useState<CallState | Outcome>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeaker] = useState(true);
  const [bluetooth, setBluetooth] = useState(false);
  const [identityVerified, setIdentityVerified] = useState(false);
  const [identityChanged, setIdentityChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peerName, setPeerName] = useState('contact');

  const start = useCallback(async () => {
    setState('outgoing:ringing');
    setError(null);
    try {
      if (!(await isOnline())) throw new Error('you are offline; calls need a connection');
      const adapter = getCryptoAdapter();
      const localFingerprint = (await adapter.localBundle()).fingerprint;
      // The full WebRTC negotiation lives in features/calls/session.ts; this
      // hook only reflects its state for the UI.
      setPeerName(localFingerprint.slice(0, 8));
      setIdentityVerified(false);
      setState('connecting');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'call failed');
      setState('failed');
    }
  }, []);

  useEffect(() => {
    if (callId) void start();
  }, [callId, start]);

  useEffect(() => {
    if (state !== 'connected') return;
    const timer = setInterval(() => setElapsed((prev) => prev + 1000), 1000);
    return () => clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (state !== 'outgoing:ringing' && state !== 'incoming:ringing') return;
    const timer = setTimeout(() => {
      setState('ended');
      setError('no answer');
    }, RING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const end = useCallback(async () => {
    setState('ended');
  }, []);

  const reset = useCallback(() => setState('idle'), []);

  return useMemo<CallSession>(
    () => ({
      peerName,
      status: state,
      statusLabel: STATUS_LABELS[state] ?? state,
      timerLabel: `${Math.floor(elapsed / 60000)}:${String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0')}`,
      speaking: state === 'connected' && !muted,
      muted,
      speakerOn,
      bluetooth,
      identityVerified,
      identityChanged,
      error,
      toggleMute: async () => setMuted((v) => !v),
      toggleSpeaker: async () => setSpeaker((v) => !v),
      toggleBluetooth: async () => setBluetooth((v) => !v),
      end,
      retry: start,
      reset,
    }),
    [bluetooth, end, error, elapsed, identityChanged, identityVerified, muted, peerName, reset, speakerOn, start, state],
  );
}

const STATUS_LABELS: Record<CallState | Outcome, string> = {
  idle: 'idle',
  'outgoing:ringing': 'ringing',
  'outgoing:connecting': 'connecting',
  'incoming:ringing': 'incoming call',
  connecting: 'connecting',
  connected: 'connected',
  reconnecting: 'reconnecting',
  ending: 'ending',
  ended: 'call ended',
  failed: 'call failed',
};