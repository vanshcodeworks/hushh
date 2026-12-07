/**
 * Widget bridge — the only place the app talks to expo-widgets.
 *
 * Two directions:
 *
 * 1. App -> widget. `updateQuickVoice` / `updateInbox` / `updateFavourites` push a typed
 *    snapshot through `Widget#updateSnapshot`. On Android this replaces the stored props and
 *    reloads every placed instance of that widget. There is no timeline API on Android, so
 *    the app re-pushes whenever something the widget renders changes.
 *
 * 2. Widget -> app. `onWidgetInteraction` wraps `addUserInteractionListener` and maps the
 *    button `target` the widget was rendered with onto a HUSHH deep link. Android sends the
 *    interaction as a broadcast to the widget provider and only forwards it to JS while the
 *    app process is alive, so a widget button press is a *request* to open the app, not a
 *    guarantee of delivery.
 *
 * WHY THE WIDGET CANNOT DO THE WORK ITSELF
 * ----------------------------------------
 * The widget component runs in an isolated JavaScript runtime inside the widget process. It
 * has no React Native context, no network access, no microphone, no file access outside
 * `widgetsDirectory`, and no key material. It therefore cannot:
 *   - record audio,
 *   - download an encrypted envelope,
 *   - decrypt it with the Android Keystore-wrapped seed,
 *   - drive ExoPlayer, or
 *   - send an outbox row.
 *
 * So a tap is turned into a deep link and the app does the real work:
 *   - `hushh://widget/record/:contactId` -> recording foreground service (mic)
 *   - `hushh://widget/play/:messageId`   -> playback foreground service (decrypt + ExoPlayer)
 *   - `hushh://call/:contactId`          -> call screen / outgoing call
 *
 * DECRYPTION AND PLAYBACK HAPPEN IN THE APP'S NATIVE SERVICE AFTER THE DEEP LINK,
 * NEVER IN THE WIDGET. The widget only renders plaintext display strings (a name, a
 * duration, an availability dot) that the app has already derived from server metadata.
 *
 * Reliability: every expo-widgets call is wrapped in try/catch. Widgets are an optional
 * surface (the user may not have placed one, the native module may be missing in an Expo Go
 * style runtime, the platform may be iOS/web), and a widget failure must never take down the
 * app. `updateSnapshot` returning without throwing is not a promise of a rendered widget —
 * the launcher decides when it redraws.
 */

import { Linking, Platform } from 'react-native';
import type { EventSubscription } from 'expo-modules-core';
import {
  addUserInteractionListener,
  type UserInteractionEvent,
  type Widget,
} from 'expo-widgets';
import FavouriteContactsWidget, { type FavouriteWidgetContact } from '../../widgets/FavouriteContactsWidget';
import QuickVoiceWidget, { type QuickVoiceWidgetProps } from '../../widgets/QuickVoiceWidget';
import VoiceInboxWidget, { type VoiceInboxWidgetProps } from '../../widgets/VoiceInboxWidget';

export const WIDGET_NAMES = {
  quickVoice: 'QuickVoiceWidget',
  voiceInbox: 'VoiceInboxWidget',
  favourites: 'FavouriteContactsWidget',
} as const;

/** Button targets, kept in sync with the `target` props in `apps/mobile/widgets/*.tsx`. */
export const WIDGET_TARGETS = {
  record: 'record',
  cancel: 'cancel',
  send: 'send',
  play: 'play',
  reply: 'reply',
} as const;

export const WIDGET_DEEP_LINKS = {
  record: (contactId: string) => `hushh://widget/record/${contactId}`,
  play: (messageId: string) => `hushh://widget/play/${messageId}`,
  reply: (messageId: string) => `hushh://widget/reply/${messageId}`,
  call: (contactId: string) => `hushh://call/${contactId}`,
} as const;

/** Inbox without a selected Drop: opens the inbox and picks the latest one. */
export const WIDGET_INBOX_LINK = 'hushh://widget/play';

export type WidgetLink = string;

export interface WidgetInteraction {
  /** Widget name registered in `app.config.ts` (for example `QuickVoiceWidget`). */
  source: string;
  /** Button target that was pressed (for example `record` or `call:<contactId>`). */
  target: string;
  timestamp: number;
}

export type WidgetInteractionHandler = (interaction: WidgetInteraction) => void;

/**
 * True once the native widgets module is reachable. Cached because `requireNativeModule`
 * throws once and we do not want to pay for that on every snapshot.
 */
let widgetsAvailable: boolean | null = null;

function nativeWidgetsAvailable(): boolean {
  if (widgetsAvailable !== null) return widgetsAvailable;
  try {
    // `addUserInteractionListener` is the cheapest probe that touches the native module
    // and is safe to call before any widget has been registered. The stub returns a
    // no-op subscription when the native module is absent (Expo Go / web / tests), so a
    // throw is the only real signal that widgets are unusable.
    const probe: EventSubscription | null | undefined = addUserInteractionListener(() => undefined);
    probe?.remove?.();
    widgetsAvailable = true;
  } catch {
    widgetsAvailable = false;
  }
  return widgetsAvailable;
}

/** Serialize an unknown target into an id, or return null when it is not usable. */
function parseId(raw: string): string | null {
  const id = raw.trim();
  if (id.length === 0) return null;
  // Ids come from our own snapshot data, but never trust them: they end up in a URI path.
  if (/[?#\s]/.test(id)) return null;
  return encodeURIComponent(id);
}

/**
 * Map a `target` to a deep link. Returns null for targets this build does not handle, so an
 * unknown button press is ignored instead of opening a bogus route.
 *
 * `record`, `play` and `reply` may arrive bare (a button rendered without a selected
 * contact or message) and open the generic screen; `cancel`/`send` never navigate, they
 * only reset widget-local state.
 */
export function deepLinkForTarget(target: string): WidgetLink | null {
  if (typeof target !== 'string' || target.length === 0) return null;

  if (target.startsWith('call:')) {
    const contactId = parseId(target.slice('call:'.length));
    return contactId ? WIDGET_DEEP_LINKS.call(contactId) : null;
  }
  if (target.startsWith('drop:')) {
    const contactId = parseId(target.slice('drop:'.length));
    // A Drop is a recorded message: the same route the plain `record` target uses.
    return contactId ? WIDGET_DEEP_LINKS.record(contactId) : null;
  }
  if (target.startsWith('reply:')) {
    const messageId = parseId(target.slice('reply:'.length));
    return messageId ? WIDGET_DEEP_LINKS.reply(messageId) : null;
  }
  if (target.startsWith('play:')) {
    const messageId = parseId(target.slice('play:'.length));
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

function updateSnapshotSafely(widget: Widget<object>, props: Record<string, unknown>): void {
  if (!nativeWidgetsAvailable()) return;
  try {
    widget.updateSnapshot(props);
  } catch (error) {
    console.warn('[widgets] updateSnapshot failed', error);
  }
}

/** Quick Voice: selected contact, recording flag and elapsed seconds. */
export function updateQuickVoice(props: QuickVoiceWidgetProps): void {
  updateSnapshotSafely(QuickVoiceWidget as unknown as Widget<object>, {
    contactName: props.contactName,
    contactAvatarPath: props.contactAvatarPath ?? '',
    recording: props.recording === true,
    durationSeconds: Number.isFinite(props.durationSeconds) ? Math.max(0, props.durationSeconds) : 0,
  } as unknown as Record<string, unknown>);
}

/** Voice Inbox: latest Drop metadata. Never ciphertext, never a local file path. */
export function updateInbox(props: VoiceInboxWidgetProps): void {
  updateSnapshotSafely(VoiceInboxWidget as unknown as Widget<object>, {
    senderName: props.senderName,
    senderAvatarPath: props.senderAvatarPath ?? '',
    durationSeconds: Number.isFinite(props.durationSeconds) ? Math.max(0, props.durationSeconds) : 0,
    unread: props.unread === true,
    playing: props.playing === true,
    progress: Number.isFinite(props.progress) ? Math.min(1, Math.max(0, props.progress)) : 0,
  } as unknown as Record<string, unknown>);
}

/** Favourites: bounded list of contacts for call/drop shortcuts. */
export function updateFavourites(contacts: FavouriteWidgetContact[]): void {
  const list = Array.isArray(contacts) ? contacts : [];
  updateSnapshotSafely(FavouriteContactsWidget as unknown as Widget<object>, {
    contacts: list.slice(0, 12).map((contact) => ({
      id: contact.id,
      name: contact.name,
      avatarPath: contact.avatarPath ?? '',
      available: contact.available === true,
    })),
  } as unknown as Record<string, unknown>);
}

/**
 * Open the app through a deep link produced by a widget button press.
 * `openURL` swallows its rejection, so we still guard the call.
 */
export async function openWidgetLink(link: WidgetLink): Promise<boolean> {
  try {
    await Linking.openURL(link);
    return true;
  } catch (error) {
    console.warn('[widgets] could not open deep link', link, error);
    return false;
  }
}

export interface WidgetInteractionSubscription {
  remove: () => void;
}

/**
 * Subscribe to widget button presses. Safe to call on every platform and in tests: when the
 * native module is missing the handler simply never runs.
 */
export function onWidgetInteraction(handler: WidgetInteractionHandler): WidgetInteractionSubscription {
  const fallback: WidgetInteractionSubscription = { remove: () => undefined };
  if (!nativeWidgetsAvailable()) return fallback;

  let subscription: EventSubscription | null = null;
  try {
    subscription = addUserInteractionListener((event: UserInteractionEvent) => {
      if (!event || typeof event.target !== 'string') return;
      const link = deepLinkForTarget(event.target);
      // Targets without a link (cancel/send/reply without an id) are still surfaced to the
      // app so it can mirror state, but they do not navigate.
      const resolved: WidgetInteraction = {
        source: typeof event.source === 'string' ? event.source : '',
        target: event.target,
        timestamp: typeof event.timestamp === 'number' ? event.timestamp : Date.now(),
      };
      try {
        handler(resolved);
      } catch (error) {
        console.warn('[widgets] interaction handler threw', error);
      }
      if (link) void openWidgetLink(link);
    }) as EventSubscription | null;
  } catch (error) {
    console.warn('[widgets] addUserInteractionListener failed', error);
    subscription = null;
  }

  return {
    remove: () => {
      try {
        subscription?.remove?.();
      } catch (error) {
        console.warn('[widgets] could not remove widget listener', error);
      }
    },
  };
}

/** True on Android, where widget support is implemented. */
export function widgetsSupported(): boolean {
  return Platform.OS === 'android' && nativeWidgetsAvailable();
}

export {
  FavouriteContactsWidget,
  QuickVoiceWidget,
  VoiceInboxWidget,
  type FavouriteWidgetContact,
  type QuickVoiceWidgetProps,
  type VoiceInboxWidgetProps,
};