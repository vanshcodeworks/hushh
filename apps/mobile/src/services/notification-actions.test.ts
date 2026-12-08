import { describe, expect, it } from 'vitest';
import { notificationResponseKey, routeForNotification } from './notification-actions';

const DEFAULT = 'expo.modules.notifications.actions.DEFAULT';

describe('routeForNotification (default tap, unchanged behaviour)', () => {
  it('routes drop/ping to the conversation (highlighting that Drop), call to the call screen', () => {
    expect(routeForNotification({ kind: 'drop', opaqueId: 'd1' }, DEFAULT)).toBe('/conversation/d1?dropId=d1');
    expect(routeForNotification({ kind: 'ping', opaqueId: 'p1' }, DEFAULT)).toBe('/conversation/p1?dropId=p1');
    expect(routeForNotification({ kind: 'call', opaqueId: 'c1' }, DEFAULT)).toBe('/call/c1');
  });

  it('routes capsule/wave and falls back without an id', () => {
    expect(routeForNotification({ kind: 'capsule', opaqueId: 'x' })).toBe('/capsules');
    expect(routeForNotification({ kind: 'wave', opaqueId: 'x' })).toBe('/wave');
    expect(routeForNotification({ kind: 'drop' })).toBe('/(main)/drops');
    expect(routeForNotification({ kind: 'call' })).toBe('/(main)/home');
  });

  it('returns null for malformed payloads', () => {
    expect(routeForNotification(null)).toBeNull();
    expect(routeForNotification('drop')).toBeNull();
    expect(routeForNotification({ opaqueId: 'x' })).toBeNull();
    expect(routeForNotification({ kind: 'unknown', opaqueId: 'x' })).toBeNull();
  });
});

describe('routeForNotification (quick actions)', () => {
  it('"Reply with voice" primes the recorder for that Drop conversation', () => {
    expect(routeForNotification({ kind: 'drop', opaqueId: 'd1' }, 'reply-with-voice')).toBe(
      '/conversation/d1?record=1',
    );
    expect(routeForNotification({ kind: 'ping', opaqueId: 'p1' }, 'reply-with-voice')).toBe(
      '/conversation/p1?record=1',
    );
  });

  it('"Call back" opens the call screen', () => {
    expect(routeForNotification({ kind: 'call', opaqueId: 'c1' }, 'call-back')).toBe('/call/c1');
  });

  it('falls back to default routing for mismatched/unknown actions', () => {
    expect(routeForNotification({ kind: 'call', opaqueId: 'c1' }, 'reply-with-voice')).toBe('/call/c1');
    expect(routeForNotification({ kind: 'drop', opaqueId: 'd1' }, 'call-back')).toBe('/conversation/d1?dropId=d1');
    expect(routeForNotification({ kind: 'drop', opaqueId: 'd1' }, 'something-else')).toBe('/conversation/d1?dropId=d1');
  });
});

describe('notificationResponseKey', () => {
  it('distinguishes an action tap from the default tap on the same notification', () => {
    expect(notificationResponseKey('n1', DEFAULT)).not.toBe(notificationResponseKey('n1', 'reply-with-voice'));
    expect(notificationResponseKey('n1')).toBe('n1::');
  });
});
