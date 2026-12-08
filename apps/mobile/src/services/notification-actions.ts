/**
 * Pure routing for notification taps and quick actions.
 *
 * Kept free of `expo-notifications` imports so the mapping is unit-testable:
 * the native response object is reduced by `_layout.tsx` to
 * `{ data, actionIdentifier }` and handed here.
 *
 * Quick actions (registered in `configureNotifications`):
 *   - `reply-with-voice` on a drop/ping notification → the conversation for
 *     that Drop, primed to record a voice reply (`?record=1`).
 *   - `call-back` on a call notification → the call screen for that peer.
 * The default tap (and any unknown action) keeps the previous behaviour.
 */

import { NOTIFICATION_ACTION_IDS } from '@hushh/contracts';

export function parsePushData(data: unknown): { kind: string; opaqueId: string | null } | null {
  if (!data || typeof data !== 'object') return null;
  const { kind, opaqueId } = data as { kind?: unknown; opaqueId?: unknown };
  if (typeof kind !== 'string' || kind.length === 0) return null;
  return {
    kind,
    opaqueId: typeof opaqueId === 'string' && opaqueId.length > 0 ? encodeURIComponent(opaqueId) : null,
  };
}

export function routeForNotification(data: unknown, actionIdentifier?: string | null): string | null {
  const parsed = parsePushData(data);
  if (!parsed) return null;
  const { kind, opaqueId: id } = parsed;

  if (actionIdentifier === NOTIFICATION_ACTION_IDS.replyWithVoice && (kind === 'drop' || kind === 'ping')) {
    // Conversation resolves a Drop id to its peer and ?record=1 primes the
    // recorder — the same convention as the widget reply deep link.
    return id ? `/conversation/${id}?record=1` : '/(main)/drops';
  }
  if (actionIdentifier === NOTIFICATION_ACTION_IDS.callBack && kind === 'call') {
    return id ? `/call/${id}` : '/(main)/home';
  }

  switch (kind) {
    case 'drop':
    case 'ping':
      // `?dropId=` highlights + autoplays that exact bubble in the thread.
      return id ? `/conversation/${id}?dropId=${id}` : '/(main)/drops';
    case 'call':
      return id ? `/call/${id}` : '/(main)/home';
    case 'capsule':
      return '/capsules';
    case 'wave':
      return '/wave';
    default:
      return null;
  }
}

/**
 * Dedupe key for notification responses. The same notification can be
 * delivered as a cold-start last response *and* a live listener event, and a
 * quick-action tap is a distinct response for the same notification id — so
 * the action is part of the identity.
 */
export function notificationResponseKey(identifier: string, actionIdentifier?: string | null): string {
  return `${identifier}::${actionIdentifier ?? ''}`;
}
