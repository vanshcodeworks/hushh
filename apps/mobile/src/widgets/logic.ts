/**
 * Pure widget logic: no React Native, no expo-widgets, no network.
 *
 * Everything in here is a deterministic function of snapshot data, so it can be
 * unit-tested in plain vitest without mocking the native widget runtime:
 *   - which `hushh://` deep link a widget button `target` maps to (`bridge.ts`
 *     is a thin native wrapper around this),
 *   - how own availability cycles when the Presence widget's button is tapped
 *     while the app process is alive, and
 *   - how the inbox snapshot (latest Drop + unread count) is summarised from a
 *     page of messages.
 *
 * Keep this file free of imports from `react-native` / `expo-widgets`.
 */

export const WIDGET_TARGETS = {
  record: 'record',
  cancel: 'cancel',
  send: 'send',
  play: 'play',
  reply: 'reply',
  /** Presence widget: cycle own availability (handled in-process, no navigation). */
  presenceCycle: 'presence:cycle',
  /** Presence widget: open the profile screen where availability is edited. */
  presenceOpen: 'presence:open',
} as const;

export const WIDGET_DEEP_LINKS = {
  record: (contactId: string) => `hushh://widget/record/${contactId}`,
  play: (messageId: string) => `hushh://widget/play/${messageId}`,
  reply: (messageId: string) => `hushh://widget/reply/${messageId}`,
  call: (contactId: string) => `hushh://call-user/${contactId}`,
  presence: () => 'hushh://presence',
} as const;

/** Inbox without a selected Drop: opens the inbox and picks the latest one. */
export const WIDGET_INBOX_LINK = 'hushh://widget/play';

/** Serialize an unknown target into an id, or return null when it is not usable. */
export function parseWidgetId(raw: string): string | null {
  const id = raw.trim();
  if (id.length === 0) return null;
  // Ids come from our own snapshot data, but never trust them: they end up in a URI path.
  if (/[?#\s]/.test(id)) return null;
  return encodeURIComponent(id);
}

/**
 * Map a widget button `target` to a deep link. Returns null for targets this
 * build does not handle, so an unknown button press is ignored instead of
 * opening a bogus route.
 *
 * `presence:cycle` deliberately maps to null: cycling availability is an
 * in-process `updateMe` call made by the interaction handler in `sync.ts`
 * (only possible while the app process is alive: see the Android limitation
 * documented there), not navigation. `presence:open` is the fallback that
 * opens the profile screen.
 *
 * `record`, `play` and `reply` may arrive bare (a button rendered without a
 * selected contact or message) and open the generic screen; `cancel`/`send`
 * never navigate, they only reset widget-local state.
 */
export function deepLinkForTarget(target: string): string | null {
  if (typeof target !== 'string' || target.length === 0) return null;

  if (target === WIDGET_TARGETS.presenceCycle) return null;
  if (target === WIDGET_TARGETS.presenceOpen || target === 'presence') {
    return WIDGET_DEEP_LINKS.presence();
  }
  if (target.startsWith('call:')) {
    const contactId = parseWidgetId(target.slice('call:'.length));
    return contactId ? WIDGET_DEEP_LINKS.call(contactId) : null;
  }
  if (target.startsWith('drop:')) {
    const contactId = parseWidgetId(target.slice('drop:'.length));
    // A Drop is a recorded message: the same route the plain `record` target uses.
    return contactId ? WIDGET_DEEP_LINKS.record(contactId) : null;
  }
  if (target.startsWith('record:')) {
    const contactId = parseWidgetId(target.slice('record:'.length));
    return contactId ? WIDGET_DEEP_LINKS.record(contactId) : null;
  }
  if (target.startsWith('reply:')) {
    const messageId = parseWidgetId(target.slice('reply:'.length));
    return messageId ? WIDGET_DEEP_LINKS.reply(messageId) : null;
  }
  if (target.startsWith('play:')) {
    const messageId = parseWidgetId(target.slice('play:'.length));
    return messageId ? WIDGET_DEEP_LINKS.play(messageId) : null;
  }
  switch (target) {
    case WIDGET_TARGETS.record:
      return WIDGET_DEEP_LINKS.record('');
    case WIDGET_TARGETS.play:
      return WIDGET_INBOX_LINK;
    case WIDGET_TARGETS.reply:
      return WIDGET_DEEP_LINKS.reply('');
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Availability                                                        */
/* ------------------------------------------------------------------ */

export type WidgetAvailability = 'available' | 'busy' | 'offline' | 'hidden';

/**
 * The availability cycle the Presence widget walks, in tap order:
 * available → busy → hidden → available. `offline` (a state the server or a
 * peer reports; own availability is set from the enum, but be forgiving) and
 * any unknown string start again at `available`, which is also the state the
 * home screen's Listening pill toggles to/from `hidden`.
 */
export function nextAvailability(current: string): WidgetAvailability {
  switch (current) {
    case 'available':
      return 'busy';
    case 'busy':
      return 'hidden';
    case 'hidden':
      return 'available';
    case 'offline':
      return 'available';
    default:
      return 'available';
  }
}

export function isWidgetAvailability(value: string): value is WidgetAvailability {
  return value === 'available' || value === 'busy' || value === 'offline' || value === 'hidden';
}

/**
 * Short label a widget may show for a contact (or for ourselves).
 * `hidden` is a privacy choice by the peer, so the widget must not claim they
 * are "offline": the honest word is "unavailable".
 */
export function availabilityLabelForWidget(raw: string): string {
  switch (raw) {
    case 'available':
      return 'available';
    case 'busy':
      return 'busy';
    case 'offline':
      return 'offline';
    default:
      return 'unavailable';
  }
}

/* ------------------------------------------------------------------ */
/* Inbox summary                                                       */
/* ------------------------------------------------------------------ */

export function kindLabelForWidget(kind: string): string {
  switch (kind) {
    case 'drop':
      return 'Drop';
    case 'ping':
      return 'Ping';
    case 'voicemail':
      return 'Voicemail';
    case 'room_drop':
      return 'Room drop';
    case 'capsule':
      return 'Capsule';
    case 'wave':
      return 'Wave';
    default:
      return 'Voice note';
  }
}

export interface InboxMessageLike {
  id: string;
  senderId: string;
  readAt: string | null;
  createdAt: string;
}

export interface InboxSummary<T extends InboxMessageLike> {
  latest: T | null;
  /**
   * Unread incoming messages *within the scanned page*. Callers fetch a
   * bounded page (see `INBOX_SCAN_LIMIT` in `sync.ts`), so this is a count of
   * what was scanned, presented as such: never a server-wide total.
   */
  unreadCount: number;
}

export function summarizeInbox<T extends InboxMessageLike>(
  messages: readonly T[],
  meId: string | null,
): InboxSummary<T> {
  const incoming = messages
    .filter((message) => (meId === null ? true : message.senderId !== meId))
    .slice()
    .sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1));
  const unreadCount = incoming.filter((message) => message.readAt === null).length;
  return { latest: incoming[0] ?? null, unreadCount };
}
