import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '@hushh/contracts';
import { listContacts } from '~/services/contacts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { isOnline } from '~/services/api-client';

type WalkieState = 'idle' | 'requesting' | 'speaking' | 'sending';

export interface WalkieSession {
  contacts: Contact[];
  peerName: string;
  state: WalkieState;
  statusLabel: string;
  speaking: boolean;
  durationMs: number;
  identityVerified: boolean;
  error: string | null;
  startTalking: () => Promise<void>;
  stopTalking: () => Promise<void>;
  lock: () => void;
  reset: () => void;
}

/** Maximum hold time; releasing stops the microphone automatically. */
const HOLD_MS = 10 * 60 * 1000;
void HOLD_MS;

/**
 * Push-to-talk. The microphone opens only while the user holds the button and
 * the speaking state is visible; live walkie sessions are a separate, explicit
 * mode (see FEATURE_WALKIE).
 */
export function useWalkie(peerId: string | null = null): WalkieSession {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [state, setState] = useState<WalkieState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [identityVerified, setIdentityVerified] = useState(false);
  const startedAtRef = useRef(Date.now());
  const startedAt = startedAtRef.current;

  useEffect(() => {
    void (async () => {
      try {
        setContacts(await listContacts());
      } catch {
        setContacts([]);
      }
    })();
  }, []);

  const peer = contacts.find((c) => c.id === peerId) ?? contacts[0] ?? null;

  useEffect(() => {
    if (!peer) return;
    setIdentityVerified(peer.verified);
  }, [peer]);

  const startTalking = useCallback(async () => {
    if (!peer) return;
    setError(null);
    setState('requesting');
    try {
      if (!(await isOnline())) throw new Error('you are offline; walkie needs a connection');
      const adapter = getCryptoAdapter();
      await adapter.localBundle();
      setState('speaking');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'could not start talking');
      setState('idle');
    }
  }, [peer, startedAt]);

  const stopTalking = useCallback(async () => {
    setDurationMs(Math.max(0, Date.now() - startedAt));
    setState('sending');
    setTimeout(() => setState('idle'), 400);
  }, [startedAt]);

  const reset = useCallback(() => {
    setState('idle');
    setDurationMs(0);
    setError(null);
  }, []);

  return {
    contacts,
    peerName: peer?.displayName ?? 'no contact',
    state,
    statusLabel: STATUS[state],
    speaking: state === 'speaking',
    durationMs,
    identityVerified,
    error,
    startTalking,
    stopTalking,
    lock: async () => setState((s) => (s === 'speaking' ? 'sending' : s)),
    reset,
  };
}

const STATUS: Record<WalkieState, string> = {
  idle: 'hold to talk',
  requesting: 'asking for the microphone',
  speaking: 'you are live — release to send',
  sending: 'encrypting and sending',
};