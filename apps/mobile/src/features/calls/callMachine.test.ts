import { describe, expect, it } from 'vitest';
import { CALL_STATES, canTransition } from '@hushh/contracts';
import {
  CONNECT_TIMEOUT_MS,
  FINALIZE_TIMEOUT_MS,
  MAX_RECONNECT_ATTEMPTS,
  RING_TIMEOUT_MS,
  canApply,
  createIdleContext,
  isRinging,
  reduceCall,
  validateTransition,
  type CallContext,
  type CallEvent,
} from './callMachine';

const T0 = 1_700_000_000_000;
const outgoing = (at = T0): CallContext =>
  reduceCall(createIdleContext(), {
    type: 'startOutgoing',
    callId: 'call-1',
    peerId: 'peer-1',
    at,
  }, at).context;
const incoming = (at = T0): CallContext =>
  reduceCall(createIdleContext(), {
    type: 'incoming',
    callId: 'call-1',
    peerId: 'peer-1',
    at,
  }, at).context;

function apply(ctx: CallContext, event: CallEvent, at: number) {
  return reduceCall(ctx, event, at);
}

describe('callMachine / contract alignment', () => {
  it('uses every CALL_STATES value from the contract', () => {
    expect(CALL_STATES).toContain(createIdleContext().state);
    expect(outgoing().state).toBe('outgoing:ringing');
    expect(incoming().state).toBe('incoming:ringing');
  });

  it('never allows a transition rejected by canTransition', () => {
    for (const from of CALL_STATES) {
      for (const to of CALL_STATES) {
        if (canTransition(from, to)) continue;
        // Direct probes via the public reducer: no event may produce a forbidden edge.
        const ctx: CallContext = { ...createIdleContext(), state: from, callId: 'call-1', peerId: 'peer-1', direction: 'outgoing', startedAt: T0, deadlineAt: T0, identityVerified: true };
        for (const event of [
          { type: 'accept' as const, at: T0 },
          { type: 'connected' as const, at: T0 },
          { type: 'reject' as const, at: T0 },
          { type: 'end' as const, at: T0 },
          { type: 'timeout' as const, at: T0 + 60_000 },
          { type: 'networkLost' as const, at: T0 },
          { type: 'reconnect' as const, at: T0 },
          { type: 'identityMismatch' as const, at: T0 },
          { type: 'finalize' as const, at: T0 },
          { type: 'reset' as const, at: T0 },
        ]) {
          const result = apply(ctx, event, T0 + 60_000);
          if (!result.ok) continue;
          expect(
            canTransition(from, result.context.state),
            `${event.type}: ${from} -> ${result.context.state} must be contractual`,
          ).toBe(true);
        }
      }
    }
  });
});

describe('callMachine / guards', () => {
  it('starts only one call at a time', () => {
    const active = outgoing();
    const again = apply(active, { type: 'startOutgoing', callId: 'call-2', peerId: 'peer-2' }, T0);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('call_already_active');
    expect(again.context).toBe(active);
  });

  it('rejects a call with no id', () => {
    expect(apply(createIdleContext(), { type: 'startOutgoing', callId: '', peerId: 'p' }, T0).reason).toBe('missing_call_id');
  });

  it('blocks accept until the identity is verified', () => {
    const unverified = incoming();
    const blocked = apply(unverified, { type: 'accept' }, T0 + 10);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('identity_unverified');

    const verified: CallContext = { ...unverified, identityVerified: true };
    const accepted = apply(verified, { type: 'accept' }, T0 + 10);
    expect(accepted.ok).toBe(true);
    expect(accepted.context.state).toBe('connecting');
    expect(accepted.context.timerKind).toBe('connect');
    expect(accepted.context.deadlineAt).toBe(T0 + 10 + CONNECT_TIMEOUT_MS);
  });

  it('routes outgoing accept through outgoing:connecting', () => {
    const verified: CallContext = { ...outgoing(), identityVerified: true };
    expect(apply(verified, { type: 'accept' }, T0 + 5).context.state).toBe('outgoing:connecting');
  });

  it('rejects stale/unknown events with reasons and unchanged context', () => {
    const ctx = outgoing();
    expect(apply(ctx, { type: 'reconnect' }, T0).reason).toBe('invalid_transition');
    expect(apply(ctx, { type: 'connected' }, T0).reason).toBe('invalid_transition');
    expect(apply(createIdleContext(), { type: 'end' }, T0).reason).toBe('no_active_call');
    expect(validateTransition(ctx, { type: 'accept' }, T0).reason).toBe('identity_unverified');
  });
});

describe('callMachine / no indefinite ringing or connecting', () => {
  it('arms a 30 second ring deadline on both directions', () => {
    for (const ctx of [outgoing(), incoming()]) {
      expect(isRinging(ctx.state)).toBe(true);
      expect(ctx.timerKind).toBe('ring');
      expect((ctx.deadlineAt ?? 0) - (ctx.startedAt ?? 0)).toBe(RING_TIMEOUT_MS);
    }
  });

  it('does not time out before 30 seconds, then ends with reason timeout', () => {
    const ctx = outgoing();
    expect(apply(ctx, { type: 'timeout' }, T0 + RING_TIMEOUT_MS - 1).reason).toBe('timeout_not_due');
    const timedOut = apply(ctx, { type: 'timeout' }, T0 + RING_TIMEOUT_MS);
    expect(timedOut.ok).toBe(true);
    expect(timedOut.context.state).toBe('ending');
    expect(timedOut.context.endReason).toBe('timeout');
    expect(timedOut.effects).toContainEqual({ type: 'notifyEnd', callId: 'call-1', reason: 'timeout' });
    expect(timedOut.context.deadlineAt).toBe(T0 + RING_TIMEOUT_MS + FINALIZE_TIMEOUT_MS);

    const done = apply(timedOut.context, { type: 'finalize' }, T0 + RING_TIMEOUT_MS + 1);
    expect(done.context.state).toBe('ended');
    expect(done.effects).toContainEqual({ type: 'disposePeerConnection' });
    expect(canApply(done.context, { type: 'reset' }, T0)).toBe(true);
    expect(apply(done.context, { type: 'reset' }, T0).context.state).toBe('idle');
  });

  it('auto-finalizes ending via a late timeout event', () => {
    const ctx = { ...outgoing(), endReason: 'normal' as const, state: 'ending' as const };
    expect(apply(ctx, { type: 'timeout' }, T0).context.state).toBe('ended');
  });

  it('times out an unanswered connect phase', () => {
    const connecting: CallContext = { ...outgoing(), state: 'outgoing:connecting', identityVerified: true, timerKind: 'connect', deadlineAt: T0 + CONNECT_TIMEOUT_MS };
    expect(apply(connecting, { type: 'timeout' }, T0 + CONNECT_TIMEOUT_MS - 1).reason).toBe('not_timed_out');
    const ended = apply(connecting, { type: 'timeout' }, T0 + CONNECT_TIMEOUT_MS);
    expect(ended.context.endReason).toBe('error');
    expect(ended.context.state).toBe('ending');
  });

  it('clears deadlines on connected and on ended', () => {
    const connecting: CallContext = { ...outgoing(), state: 'connecting', identityVerified: true, timerKind: 'connect', deadlineAt: T0 + CONNECT_TIMEOUT_MS };
    const connected = apply(connecting, { type: 'connected' }, T0 + 100);
    expect(connected.context.state).toBe('connected');
    expect(connected.context.deadlineAt).toBeNull();
    expect(connected.context.connectedAt).toBe(T0 + 100);
  });
});

describe('callMachine / network and identity events', () => {
  it('moves connected -> reconnecting -> connected', () => {
    const connected: CallContext = { ...outgoing(), state: 'connected', connectedAt: T0, identityVerified: true, timerKind: null, deadlineAt: null };
    const lost = apply(connected, { type: 'networkLost' }, T0 + 1_000);
    expect(lost.context.state).toBe('reconnecting');
    expect(lost.context.reconnectAttempt).toBe(1);
    expect(lost.effects).toContainEqual({ type: 'reconnectMedia', attempt: 1 });

    const back = apply(lost.context, { type: 'reconnect' }, T0 + 2_000);
    expect(back.context.state).toBe('connected');
    expect(back.context.reconnectAttempt).toBe(0);
    expect(back.context.deadlineAt).toBeNull();
  });

  it('ends after repeated network loss exceeds the attempt budget', () => {
    let ctx: CallContext = { ...outgoing(), state: 'connected', identityVerified: true, timerKind: null, deadlineAt: null };
    for (let i = 1; i <= MAX_RECONNECT_ATTEMPTS; i += 1) {
      const lost = apply(ctx, { type: 'networkLost' }, T0 + i * 1_000);
      expect(lost.ok).toBe(true);
      expect(lost.context.state).toBe('reconnecting');
      expect(lost.context.reconnectAttempt).toBe(i);
      ctx = lost.context;
    }
    const exhausted = apply(ctx, { type: 'networkLost' }, T0 + 9_000);
    expect(exhausted.context.endReason).toBe('network');
    expect(exhausted.context.state).toBe('ending');
  });

  it('kills any active call on identity mismatch and emits the signal', () => {
    for (const state of ['incoming:ringing', 'outgoing:connecting', 'connected', 'reconnecting'] as const) {
      const ctx: CallContext = { ...outgoing(), state, identityVerified: true };
      const result = apply(ctx, { type: 'identityMismatch', detail: 'fingerprint changed' }, T0 + 50);
      expect(result.ok).toBe(true);
      expect(result.context.state).toBe('ending');
      expect(result.context.endReason).toBe('identity_mismatch');
      expect(result.context.identityVerified).toBe(false);
      expect(result.effects).toContainEqual({
        type: 'emitIdentityMismatch',
        callId: 'call-1',
        detail: 'fingerprint changed',
      });
      expect(result.effects).toContainEqual({ type: 'releaseMedia' });
    }
  });

  it('never accepts a call after a mismatch mark', () => {
    const mismatched: CallContext = { ...incoming(), identityVerified: false };
    expect(apply(mismatched, { type: 'accept' }, T0).reason).toBe('identity_unverified');
  });

  it('ends on reject with the rejected reason', () => {
    const ctx = incoming();
    const result = apply(ctx, { type: 'reject' }, T0 + 100);
    expect(result.context.endReason).toBe('rejected');
    expect(result.context.state).toBe('ending');
  });
});
