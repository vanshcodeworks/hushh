/**
 * Pure client-side call state machine.
 *
 * The lifecycle mirrors `CALL_STATES` / `canTransition` from @hushh/contracts.
 * It is deliberately free of timers, WebRTC, sockets and React: callers receive
 * `CallEffect`s and drive them. Every phase that can hang has an explicit
 * deadline, and every terminal path ends in `ended` (never an endless ring).
 */
import { CALL_STATES, canTransition } from '@hushh/contracts';
import type { CallState, EndReason } from '@hushh/contracts';

export { CALL_STATES, canTransition } from '@hushh/contracts';
export type { CallState, EndReason } from '@hushh/contracts';

export const RING_TIMEOUT_MS = 30_000;
export const CONNECT_TIMEOUT_MS = 15_000;
export const RECONNECT_TIMEOUT_MS = 8_000;
export const FINALIZE_TIMEOUT_MS = 2_000;
export const MAX_RECONNECT_ATTEMPTS = 3;

export type CallTimerKind = 'ring' | 'connect' | 'reconnect' | 'finalize';
export type CallDirection = 'incoming' | 'outgoing';

export interface CallContext {
  state: CallState;
  callId: string | null;
  peerId: string | null;
  peerName: string | null;
  direction: CallDirection | null;
  /** False until the peer's DTLS fingerprint is matched to a verified contact identity. */
  identityVerified: boolean;
  peerFingerprint: string | null;
  startedAt: number | null;
  connectedAt: number | null;
  endedAt: number | null;
  endReason: EndReason | null;
  timerKind: CallTimerKind | null;
  /** Absolute epoch-ms deadline for the current phase; `null` means no deadline. */
  deadlineAt: number | null;
  reconnectAttempt: number;
  lastRejectReason: CallRejectReason | null;
}

export type CallEvent =
  | {
      type: 'startOutgoing';
      callId: string;
      peerId: string;
      peerName?: string;
      peerFingerprint?: string;
      identityVerified?: boolean;
      at?: number;
    }
  | {
      type: 'incoming';
      callId: string;
      peerId: string;
      peerName?: string;
      peerFingerprint?: string;
      identityVerified?: boolean;
      at?: number;
    }
  | { type: 'accept'; at?: number }
  | { type: 'connected'; at?: number }
  | { type: 'reject'; reason?: EndReason; at?: number }
  | { type: 'end'; reason?: EndReason; at?: number }
  | { type: 'timeout'; at?: number }
  | { type: 'networkLost'; at?: number }
  | { type: 'reconnect'; at?: number }
  | { type: 'identityMismatch'; detail?: string; at?: number }
  /** Moves `ending` -> `ended`; emitted by the host after cleanup. */
  | { type: 'finalize'; at?: number }
  /** Moves `ended` -> `idle` so a new call can start. */
  | { type: 'reset'; at?: number };

export type CallRejectReason =
  | 'invalid_event'
  | 'invalid_transition'
  | 'call_already_active'
  | 'no_active_call'
  | 'missing_call_id'
  | 'mismatched_call_id'
  | 'identity_unverified'
  | 'timeout_not_due'
  | 'not_timed_out'
  | 'reconnect_exhausted'
  | 'already_terminal';

export type CallEffect =
  | { type: 'setTimer'; kind: CallTimerKind; deadlineAt: number; durationMs: number }
  | { type: 'clearTimer'; kind?: CallTimerKind }
  | { type: 'releaseMedia' }
  | { type: 'disposePeerConnection' }
  | { type: 'reconnectMedia'; attempt: number }
  | { type: 'notifyEnd'; callId: string | null; reason: EndReason }
  | { type: 'emitIdentityMismatch'; callId: string | null; detail: string | null };

export interface CallTransition {
  ok: boolean;
  context: CallContext;
  effects: CallEffect[];
  reason: CallRejectReason | null;
}

export function createIdleContext(): CallContext {
  return {
    state: 'idle',
    callId: null,
    peerId: null,
    peerName: null,
    direction: null,
    identityVerified: false,
    peerFingerprint: null,
    startedAt: null,
    connectedAt: null,
    endedAt: null,
    endReason: null,
    timerKind: null,
    deadlineAt: null,
    reconnectAttempt: 0,
    lastRejectReason: null,
  };
}

export function isTerminal(state: CallState): boolean {
  return state === 'ended';
}

export function isRinging(state: CallState): boolean {
  return state === 'outgoing:ringing' || state === 'incoming:ringing';
}

export function isConnecting(state: CallState): boolean {
  return state === 'outgoing:connecting' || state === 'connecting';
}

export function describeRejectReason(reason: CallRejectReason): string {
  switch (reason) {
    case 'invalid_event':
      return 'The event is malformed for the current call.';
    case 'invalid_transition':
      return 'That transition is not allowed by CALL_TRANSITIONS.';
    case 'call_already_active':
      return 'A call is already active; end or reset it first.';
    case 'no_active_call':
      return 'There is no active call.';
    case 'missing_call_id':
      return 'A call id is required.';
    case 'mismatched_call_id':
      return 'The event belongs to a different call.';
    case 'identity_unverified':
      return 'The peer identity is not verified; the call cannot be accepted.';
    case 'timeout_not_due':
      return 'The 30 second ring timeout has not elapsed.';
    case 'not_timed_out':
      return 'The current phase has not reached its deadline.';
    case 'reconnect_exhausted':
      return 'Reconnect attempts are exhausted.';
    case 'already_terminal':
      return 'The call is already terminal; dispatch reset to start another.';
  }
}

/** Pure validation helper: no state is mutated and no effects are produced. */
export function validateTransition(ctx: CallContext, event: CallEvent, now = Date.now()): CallTransition {
  return reduceCall(ctx, event, now);
}

/**
 * Reduce one event. Invalid events return the *same* context object reference,
 * an empty effect list and a machine-readable reason.
 */
export function reduceCall(ctx: CallContext, event: CallEvent, now = Date.now()): CallTransition {
  const at = typeof event.at === 'number' && Number.isFinite(event.at) ? event.at : now;
  const reject = (reason: CallRejectReason): CallTransition => ({
    ok: false,
    context: ctx,
    effects: [],
    reason,
  });
  const step = (
    state: CallState,
    patch: Partial<CallContext>,
    effects: CallEffect[],
  ): CallTransition => ({
    ok: true,
    context: { ...ctx, ...patch, state, lastRejectReason: null },
    effects,
    reason: null,
  });

  switch (event.type) {
    case 'startOutgoing': {
      if (ctx.state !== 'idle') {
        return ctx.state === 'ended' ? reject('already_terminal') : reject('call_already_active');
      }
      if (!event.callId || !event.peerId) return reject('missing_call_id');
      if (!canTransition(ctx.state, 'outgoing:ringing')) return reject('invalid_transition');
      return step(
        'outgoing:ringing',
        {
          callId: event.callId,
          peerId: event.peerId,
          peerName: event.peerName ?? null,
          direction: 'outgoing',
          identityVerified: event.identityVerified ?? false,
          peerFingerprint: event.peerFingerprint ?? null,
          startedAt: at,
          connectedAt: null,
          endedAt: null,
          endReason: null,
          reconnectAttempt: 0,
          timerKind: 'ring',
          deadlineAt: at + RING_TIMEOUT_MS,
        },
        [{ type: 'setTimer', kind: 'ring', deadlineAt: at + RING_TIMEOUT_MS, durationMs: RING_TIMEOUT_MS }],
      );
    }

    case 'incoming': {
      if (ctx.state !== 'idle') {
        return ctx.state === 'ended' ? reject('already_terminal') : reject('call_already_active');
      }
      if (!event.callId || !event.peerId) return reject('missing_call_id');
      if (!canTransition(ctx.state, 'incoming:ringing')) return reject('invalid_transition');
      return step(
        'incoming:ringing',
        {
          callId: event.callId,
          peerId: event.peerId,
          peerName: event.peerName ?? null,
          direction: 'incoming',
          identityVerified: event.identityVerified ?? false,
          peerFingerprint: event.peerFingerprint ?? null,
          startedAt: at,
          connectedAt: null,
          endedAt: null,
          endReason: null,
          reconnectAttempt: 0,
          timerKind: 'ring',
          deadlineAt: at + RING_TIMEOUT_MS,
        },
        [{ type: 'setTimer', kind: 'ring', deadlineAt: at + RING_TIMEOUT_MS, durationMs: RING_TIMEOUT_MS }],
      );
    }

    case 'accept': {
      if (ctx.state === 'idle' || ctx.state === 'ended') return reject('no_active_call');
      if (!ctx.identityVerified) return reject('identity_unverified');
      const target: CallState = ctx.state === 'outgoing:ringing' ? 'outgoing:connecting' : 'connecting';
      if (ctx.state !== 'outgoing:ringing' && ctx.state !== 'incoming:ringing') {
        return reject('invalid_transition');
      }
      if (!canTransition(ctx.state, target)) return reject('invalid_transition');
      return step(
        target,
        { timerKind: 'connect', deadlineAt: at + CONNECT_TIMEOUT_MS },
        [
          { type: 'clearTimer', kind: 'ring' },
          { type: 'setTimer', kind: 'connect', deadlineAt: at + CONNECT_TIMEOUT_MS, durationMs: CONNECT_TIMEOUT_MS },
        ],
      );
    }

    case 'connected': {
      if (ctx.state !== 'outgoing:connecting' && ctx.state !== 'connecting' && ctx.state !== 'reconnecting') {
        return reject('invalid_transition');
      }
      if (!canTransition(ctx.state, 'connected')) return reject('invalid_transition');
      return step(
        'connected',
        {
          connectedAt: ctx.connectedAt ?? at,
          timerKind: null,
          deadlineAt: null,
          reconnectAttempt: 0,
        },
        [{ type: 'clearTimer' }],
      );
    }

    case 'reject': {
      if (isTerminal(ctx.state)) return reject('already_terminal');
      if (!canTransition(ctx.state, 'ending')) return reject('invalid_transition');
      return endStep(ctx, step, 'ending', event.reason ?? 'rejected', at, null);
    }

    case 'end': {
      if (ctx.state === 'ending') {
        return finish(ctx, step, at, event.reason ?? ctx.endReason ?? 'normal');
      }
      // Nothing to end when no call has ever been started (or it already ended).
      if (ctx.state === 'idle' || isTerminal(ctx.state)) return reject('no_active_call');
      if (!canTransition(ctx.state, 'ending')) return reject('invalid_transition');
      return endStep(ctx, step, 'ending', event.reason ?? 'normal', at, null);
    }

    case 'timeout': {
      if (ctx.state === 'ending') {
        return finish(ctx, step, at, ctx.endReason ?? 'error');
      }
      if (isTerminal(ctx.state) || ctx.state === 'idle') return reject('already_terminal');
      if (isRinging(ctx.state)) {
        // Hard rule: a ring may never outlive 30 seconds.
        if (ctx.startedAt === null || at - ctx.startedAt < RING_TIMEOUT_MS) return reject('timeout_not_due');
        return endStep(ctx, step, 'ending', 'timeout', at, null);
      }
      if (isConnecting(ctx.state) || ctx.state === 'reconnecting') {
        if (ctx.deadlineAt === null || at < ctx.deadlineAt) return reject('not_timed_out');
        return endStep(ctx, step, 'ending', ctx.state === 'reconnecting' ? 'network' : 'error', at, null);
      }
      return reject('invalid_transition');
    }

    case 'networkLost': {
      if (ctx.state === 'connected') {
        if (!canTransition(ctx.state, 'reconnecting')) return reject('invalid_transition');
        const deadlineAt = at + RECONNECT_TIMEOUT_MS;
        return step(
          'reconnecting',
          { timerKind: 'reconnect', deadlineAt, reconnectAttempt: 1 },
          [
            { type: 'clearTimer' },
            { type: 'setTimer', kind: 'reconnect', deadlineAt, durationMs: RECONNECT_TIMEOUT_MS },
            { type: 'reconnectMedia', attempt: 1 },
          ],
        );
      }
      if (ctx.state === 'reconnecting') {
        const attempt = ctx.reconnectAttempt + 1;
        if (attempt > MAX_RECONNECT_ATTEMPTS) {
          return endStep(ctx, step, 'ending', 'network', at, null);
        }
        const deadlineAt = at + RECONNECT_TIMEOUT_MS;
        return step(
          'reconnecting',
          { timerKind: 'reconnect', deadlineAt, reconnectAttempt: attempt },
          [
            { type: 'clearTimer', kind: 'reconnect' },
            { type: 'setTimer', kind: 'reconnect', deadlineAt, durationMs: RECONNECT_TIMEOUT_MS },
            { type: 'reconnectMedia', attempt },
          ],
        );
      }
      if (isTerminal(ctx.state) || ctx.state === 'idle') return reject('already_terminal');
      if (!canTransition(ctx.state, 'ending')) return reject('invalid_transition');
      return endStep(ctx, step, 'ending', 'network', at, null);
    }

    case 'reconnect': {
      if (ctx.state !== 'reconnecting') return reject('invalid_transition');
      if (!canTransition(ctx.state, 'connected')) return reject('invalid_transition');
      return step(
        'connected',
        { timerKind: null, deadlineAt: null, reconnectAttempt: 0 },
        [{ type: 'clearTimer', kind: 'reconnect' }],
      );
    }

    case 'identityMismatch': {
      if (ctx.state === 'idle' || isTerminal(ctx.state)) return reject('already_terminal');
      if (!canTransition(ctx.state, 'ending')) return reject('invalid_transition');
      return endStep(ctx, step, 'ending', 'identity_mismatch', at, event.detail ?? null);
    }

    case 'finalize': {
      if (ctx.state !== 'ending') {
        return isTerminal(ctx.state) ? reject('already_terminal') : reject('invalid_transition');
      }
      return finish(ctx, step, at, ctx.endReason ?? 'normal');
    }

    case 'reset': {
      if (ctx.state !== 'ended') return reject('invalid_transition');
      return step('idle', createIdleContext(), [{ type: 'clearTimer' }]);
    }

    default:
      return reject('invalid_event');
  }
}

type Step = (
  state: CallState,
  patch: Partial<CallContext>,
  effects: CallEffect[],
) => CallTransition;

function endStep(
  ctx: CallContext,
  step: Step,
  state: CallState,
  reason: EndReason,
  at: number,
  detail: string | null,
): CallTransition {
  const deadlineAt = at + FINALIZE_TIMEOUT_MS;
  const effects: CallEffect[] = [
    { type: 'clearTimer' },
    { type: 'releaseMedia' },
    { type: 'setTimer', kind: 'finalize', deadlineAt, durationMs: FINALIZE_TIMEOUT_MS },
  ];
  if (reason === 'identity_mismatch') {
    effects.unshift({ type: 'emitIdentityMismatch', callId: ctx.callId, detail });
  }
  effects.push({ type: 'notifyEnd', callId: ctx.callId, reason });
  const transition = step(
    state,
    {
      endReason: reason,
      endedAt: at,
      identityVerified: reason === 'identity_mismatch' ? false : ctx.identityVerified,
      timerKind: 'finalize',
      deadlineAt,
    },
    effects,
  );
  return transition;
}

function finish(ctx: CallContext, step: Step, at: number, reason: EndReason): CallTransition {
  return step(
    'ended',
    {
      endReason: reason,
      endedAt: ctx.endedAt ?? at,
      timerKind: null,
      deadlineAt: null,
    },
    [
      { type: 'clearTimer' },
      { type: 'disposePeerConnection' },
      { type: 'releaseMedia' },
    ],
  );
}

/** Convenience: does the machine accept this event right now? */
export function canApply(ctx: CallContext, event: CallEvent, now = Date.now()): boolean {
  return validateTransition(ctx, event, now).ok;
}
