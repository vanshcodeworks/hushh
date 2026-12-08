import { describe, expect, it } from 'vitest';
import {
  availabilityLabelForWidget,
  deepLinkForTarget,
  isWidgetAvailability,
  kindLabelForWidget,
  nextAvailability,
  summarizeInbox,
} from './logic';

describe('widget deepLinkForTarget', () => {
  it('maps per-contact targets to the existing hushh:// routes', () => {
    expect(deepLinkForTarget('call:contact-1')).toBe('hushh://call-user/contact-1');
    expect(deepLinkForTarget('drop:contact-1')).toBe('hushh://widget/record/contact-1');
    expect(deepLinkForTarget('record:contact-1')).toBe('hushh://widget/record/contact-1');
    expect(deepLinkForTarget('play:msg-1')).toBe('hushh://widget/play/msg-1');
    expect(deepLinkForTarget('reply:msg-1')).toBe('hushh://widget/reply/msg-1');
  });

  it('maps bare targets to the generic screens as before', () => {
    expect(deepLinkForTarget('record')).toBe('hushh://widget/record/');
    expect(deepLinkForTarget('play')).toBe('hushh://widget/play');
    expect(deepLinkForTarget('reply')).toBe('hushh://widget/reply/');
  });

  it('does not navigate for cancel/send or unknown targets', () => {
    expect(deepLinkForTarget('cancel')).toBeNull();
    expect(deepLinkForTarget('send')).toBeNull();
    expect(deepLinkForTarget('')).toBeNull();
    expect(deepLinkForTarget('bogus:x')).toBeNull();
  });

  it('rejects ids that would break out of the URI path', () => {
    expect(deepLinkForTarget('play:a b')).toBeNull();
    expect(deepLinkForTarget('play:a?x=1')).toBeNull();
    expect(deepLinkForTarget('call:a#frag')).toBeNull();
    expect(deepLinkForTarget('call:')).toBeNull();
  });

  it('presence: cycle stays in-process, open goes to the profile deep link', () => {
    // Cycling is an updateMe call in sync.ts, not navigation.
    expect(deepLinkForTarget('presence:cycle')).toBeNull();
    expect(deepLinkForTarget('presence:open')).toBe('hushh://presence');
    expect(deepLinkForTarget('presence')).toBe('hushh://presence');
  });
});

describe('nextAvailability', () => {
  it('walks available → busy → hidden → available', () => {
    expect(nextAvailability('available')).toBe('busy');
    expect(nextAvailability('busy')).toBe('hidden');
    expect(nextAvailability('hidden')).toBe('available');
  });

  it('recovers to available from offline and unknown values', () => {
    expect(nextAvailability('offline')).toBe('available');
    expect(nextAvailability('whatever-the-server-sent')).toBe('available');
    expect(nextAvailability('')).toBe('available');
  });

  it('only accepts the contract availability values', () => {
    expect(isWidgetAvailability('available')).toBe(true);
    expect(isWidgetAvailability('busy')).toBe(true);
    expect(isWidgetAvailability('offline')).toBe(true);
    expect(isWidgetAvailability('hidden')).toBe(true);
    expect(isWidgetAvailability('away')).toBe(false);
  });
});

describe('availabilityLabelForWidget', () => {
  it('distinguishes busy and never calls a hidden peer offline', () => {
    expect(availabilityLabelForWidget('available')).toBe('available');
    expect(availabilityLabelForWidget('busy')).toBe('busy');
    expect(availabilityLabelForWidget('offline')).toBe('offline');
    expect(availabilityLabelForWidget('hidden')).toBe('unavailable');
    expect(availabilityLabelForWidget('???')).toBe('unavailable');
  });
});

describe('kindLabelForWidget', () => {
  it('labels the kinds a widget can show', () => {
    expect(kindLabelForWidget('drop')).toBe('Drop');
    expect(kindLabelForWidget('ping')).toBe('Ping');
    expect(kindLabelForWidget('room_drop')).toBe('Room drop');
    expect(kindLabelForWidget('something-else')).toBe('Voice note');
  });
});

describe('summarizeInbox', () => {
  const msg = (id: string, senderId: string, readAt: string | null, createdAt: string) => ({
    id,
    senderId,
    readAt,
    createdAt,
  });

  it('picks the newest incoming message and counts unread incoming ones', () => {
    const messages = [
      msg('old', 'peer', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
      msg('mine', 'me', null, '2026-03-01T00:00:00.000Z'),
      msg('new', 'peer', null, '2026-02-01T00:00:00.000Z'),
      msg('newer-unread', 'peer', null, '2026-02-15T00:00:00.000Z'),
    ];
    const summary = summarizeInbox(messages, 'me');
    expect(summary.latest?.id).toBe('newer-unread');
    // My own outgoing message is neither latest-incoming nor unread.
    expect(summary.unreadCount).toBe(2);
  });

  it('returns no latest and zero unread for an empty inbox', () => {
    expect(summarizeInbox([], 'me')).toEqual({ latest: null, unreadCount: 0 });
  });

  it('does not mutate the[].sort input order of the caller array', () => {
    const messages = [
      msg('b', 'peer', null, '2026-02-01T00:00:00.000Z'),
      msg('a', 'peer', null, '2026-01-01T00:00:00.000Z'),
    ];
    summarizeInbox(messages, 'me');
    expect(messages.map((m) => m.id)).toEqual(['b', 'a']);
  });
});
