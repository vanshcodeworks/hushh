/**
 * Widget snapshot sync — the module that finally fills the widgets with data.
 *
 * `src/widgets/bridge.ts` was the only app↔widget boundary, but nothing ever called
 * `updateInbox` / `updateFavourites` / `updateQuickVoice`, so every widget rendered its
 * empty placeholder forever. This module is the missing half: it reads the data the app
 * already has (server metadata) and pushes it through the bridge.
 *
 * WHAT IT PUSHES
 * --------------
 * | Widget | Source of truth | Notes |
 * |---|---|---|
 * | `VoiceInboxWidget` | newest **incoming** Drop/Ping + its sender | `messageId` drives the `play:`/`reply:` targets; `unreadCount` counts unread incoming messages **within the scanned page** (`INBOX_SCAN_LIMIT`), presented as such. `playing` / `progress` are always `false` / `0` (see "Honest placeholders" below). |
 * | `FavouriteContactsWidget` | contacts with `isFavourite` and not `isBlocked` | `available` comes from `contact.availability === 'available'`; `availabilityLabel` distinguishes busy/hidden. |
 * | `QuickVoiceWidget` | the selected quick-voice contact | Selection is persisted in the secure store; `setQuickVoiceContactId` sets it. `contactId` drives the `record:` target. |
 * | `PresenceWidget` | own profile (`getMe`) | Availability shown as-is; the `presence:cycle` button calls `updateMe` from the interaction handler below — only while the app process is alive (Android broadcast limitation, see `bridge.ts`). |
 *
 * WHAT IT NEVER PUSHES
 * -------------------
 * No envelope, no ciphertext, no local audio path, no seed, no token. The widget runtime
 * is isolated and cannot decrypt anything; it renders the plaintext display strings the
 * app derived from server metadata. See `docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md`
 * > "Why the widget cannot decrypt".
 *
 * WHEN IT RUNS
 * ------------
 * `startWidgetSync()` (called once from `app/_layout.tsx`) wires:
 *   - realtime events (`drop.*`, `contact.*`, `presence.updated`, `identity.changed`),
 *   - every app-foreground transition,
 *   - one push shortly after the app becomes authed (so a cold start is not blank),
 * and the caller passes the result of `flushOutbox()` into `requestWidgetPush`, which
 * covers the "after sending" case. Everything is coalesced and de-duplicated, so a burst
 * of events costs one API round trip, not one per event.
 *
 * HONEST PLACEHOLDERS
 * -------------------
 * `recording`, `playing` and `progress` are never fabricated. There is no bridge from
 * `RecordingService` / `PlaybackService` back to JS yet, so the widget cannot know that a
 * recording or a playback is in progress; it reports "not recording" / "not playing"
 * instead of claiming state it does not have. Wiring those back is a TODO, not a lie:
 * `updateQuickVoice({ recording: true })` only becomes truthful once the service can
 * report its own state.
 *
 * FAILURE MODEL
 * -------------
 * Nothing here may throw. Every bridge call, every file operation and every request is
 * guarded; a missing widget module, a missing `widgetsDirectory`, an offline device or a
 * dead API leaves the *previous* snapshot in place. A failed load is never overwritten
 * with an empty snapshot, because the widget would then present "no Drops" as a fact.
 * `pushEmptyWidgets()` is the only path that intentionally clears the widgets, and it
 * runs when the session is gone (auth lost / revoked device).
 */

import { AppState, type AppStateStatus, Platform } from 'react-native';
import type { Contact, RealtimeEvent } from '@hushh/contracts';
import * as SecureStore from 'expo-secure-store';
import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { getMe, updateMe } from '~/services/auth';
import { isOnline } from '~/services/api-client';
import { listContacts } from '~/services/contacts';
import { listMessages } from '~/services/messages';
import { realtime } from '~/services/realtime';
import { getAccessToken } from '~/services/token-store';
import {
  onWidgetInteraction,
  updateFavourites,
  updateInbox,
  updatePresence,
  updateQuickVoice,
  type FavouriteWidgetContact,
} from './bridge';
import { WIDGET_TARGETS, availabilityLabelForWidget, kindLabelForWidget, nextAvailability, summarizeInbox } from './logic';

/* ------------------------------------------------------------------ *
 * Constants
 * ------------------------------------------------------------------ */

/** Secure-store key holding the Quick Voice contact selection (a preference, not a secret). */
const QUICK_VOICE_SELECTION_KEY = 'hushh.widget.quickVoiceContactId';

/** Bookkeeping file inside `widgetsDirectory`: which URL each cached avatar came from. */
const AVATAR_SOURCES_FILE = 'avatar-sources.json';

/**
 * Front door when a contact is not in the contact list (a dropped contact, or a peer
 * the server knows and we do not). The widget shows it instead of a name we do not have.
 */
const UNKNOWN_SENDER_LABEL = 'Unknown sender';

/** Coalescing window for realtime bursts. One push per burst, not one per event. */
const PUSH_DEBOUNCE_MS = 600;

/** Delay before the first push after `startWidgetSync()`, so providers are mounted. */
const INITIAL_PUSH_MS = 400;

/** How many Drops to fetch to find the newest incoming one. */
const INBOX_SCAN_LIMIT = 25;

/* ------------------------------------------------------------------ *
 * Widget availability
 * ------------------------------------------------------------------ */

/**
 * `widgetsDirectory` is created by the `expo-widgets` native module
 * (`File(persistentFilesDirectory, "ExpoWidgets")`). It is an empty string on
 * web / Expo Go, and the public type promises `string`, so treat anything that is not a
 * non-empty string as "no shared directory".
 */
function resolveWidgetsDirectory(): string | null {
  try {
    if (Platform.OS !== 'android') return null;
    const raw = typeof widgetsDirectory === 'string' ? widgetsDirectory.trim() : '';
    if (raw.length === 0) return null;
    const directory = new Directory(raw);
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
    // `uri` is the normalized form (file://…); the widget host reads that same path.
    return directory.uri && directory.uri.length > 0 ? directory.uri : null;
  } catch {
    return null;
  }
}

/** Ids reach a filesystem path here, so strip anything that is not a boring token. */
function safeFileToken(value: string): string {
  if (typeof value !== 'string') return '';
  const token = value.trim().replace(/[^A-Za-z0-9._-]/g, '_');
  if (token.length === 0 || token.length > 128) return '';
  return token;
}

/* ------------------------------------------------------------------ *
 * Avatar cache (widgets can only read files inside `widgetsDirectory`)
 * ------------------------------------------------------------------ */

interface AvatarSources {
  [token: string]: { url: string };
}

async function readAvatarSources(directory: string): Promise<AvatarSources> {
  try {
    const file = new File(directory, AVATAR_SOURCES_FILE);
    if (!file.exists) return {};
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sources: AvatarSources = {};
    for (const [token, value] of Object.entries(parsed as Record<string, unknown>)) {
      const url = (value as { url?: unknown } | null)?.url;
      if (typeof url === 'string' && url.length > 0) sources[token] = { url };
    }
    return sources;
  } catch {
    // A corrupt or unreadable cache is a cache miss, not an error.
    return {};
  }
}

async function writeAvatarSources(directory: string, sources: AvatarSources): Promise<void> {
  try {
    await new File(directory, AVATAR_SOURCES_FILE).write(JSON.stringify(sources));
  } catch {
    // Cache bookkeeping only: a failed write means the next push re-downloads.
  }
}

/**
 * Return a path inside `widgetsDirectory` for `contactId`'s avatar, or `''` when there is
 * no shared directory, no avatar URL, or the download failed (the widgets render a
 * monogram for an empty path).
 *
 * The file is `avatar-<contactId>.png`. `avatar-sources.json` remembers the URL each file
 * came from, so an avatar that changed on the server is re-downloaded instead of being
 * served stale forever. A failed download is deleted, so a truncated PNG never sits in
 * the shared directory pretending to be an avatar.
 */
async function cachedAvatarPath(contactId: string, avatarUrl: string | null): Promise<string> {
  const directory = resolveWidgetsDirectory();
  if (!directory) return '';
  const token = safeFileToken(contactId);
  if (token.length === 0) return '';

  const target = new File(directory, `avatar-${token}.png`);
  try {
    const sources = await readAvatarSources(directory);
    const url = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';

    if (url.length === 0) {
      // No avatar on the server: drop the cached copy so the widget falls back to a
      // monogram rather than showing a picture the user deleted.
      if (target.exists) {
        try {
          target.delete();
        } catch {
          /* best effort */
        }
      }
      if (sources[token]) {
        delete sources[token];
        await writeAvatarSources(directory, sources);
      }
      return '';
    }

    const cached = sources[token]?.url;
    if (cached === url && target.exists) return target.uri;

    try {
      await File.downloadFileAsync(url, target, { idempotent: true });
    } catch {
      // Offline, 404, or a body that is not an image: remove the partial file.
      try {
        if (target.exists) target.delete();
      } catch {
        /* best effort */
      }
      return '';
    }
    if (!target.exists) return '';

    sources[token] = { url };
    await writeAvatarSources(directory, sources);
    return target.uri;
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ *
 * Quick Voice selection
 * ------------------------------------------------------------------ */

/**
 * Persisted selection. `undefined` = not read from the secure store yet; `null` = read and
 * empty. Kept in memory so a push never waits on a keystore round trip twice.
 */
let quickVoiceSelection: string | null | undefined;

async function loadQuickVoiceSelection(): Promise<string | null> {
  if (quickVoiceSelection !== undefined) return quickVoiceSelection;
  try {
    const stored = await SecureStore.getItemAsync(QUICK_VOICE_SELECTION_KEY);
    quickVoiceSelection = stored && stored.length > 0 ? stored : null;
  } catch {
    quickVoiceSelection = null;
  }
  return quickVoiceSelection;
}

/**
 * Set the contact the Quick Voice widget records to. No screen calls this yet — the
 * selection is still a resolved default (see `resolveQuickVoiceContact`), and this is the
 * setter a conversation screen should call once a user picks a quick-voice target.
 */
export async function setQuickVoiceContactId(contactId: string | null): Promise<void> {
  const next = typeof contactId === 'string' && contactId.trim().length > 0 ? contactId.trim() : null;
  quickVoiceSelection = next;
  try {
    if (next) await SecureStore.setItemAsync(QUICK_VOICE_SELECTION_KEY, next);
    else await SecureStore.deleteItemAsync(QUICK_VOICE_SELECTION_KEY);
  } catch {
    // The in-memory value still applies for this process; persistence is best effort.
  }
  requestWidgetPush(0);
}

/** Favourite and not blocked: the list both the favourites widget and Quick Voice use. */
function favouritesOf(contacts: readonly Contact[]): Contact[] {
  return contacts.filter((contact) => contact.isFavourite && !contact.isBlocked);
}

/**
 * Pick the Quick Voice contact: an explicit choice wins, then the most recently contacted
 * favourite, then any favourite. `null` renders "Pick a contact" in the widget, which is
 * the honest state when the user has no contacts at all.
 */
function resolveQuickVoiceContact(
  contacts: readonly Contact[] | null,
  favourites: readonly Contact[],
): Contact | null {
  const selected = quickVoiceSelection;
  if (selected) {
    const chosen = (contacts ?? []).find((contact) => contact.id === selected) ?? null;
    if (chosen && !chosen.isBlocked) return chosen;
  }
  const pool = favourites.length > 0 ? favourites : (contacts ?? []).filter((c) => !c.isBlocked);
  const sorted = [...pool].sort((left, right) => {
    const leftAt = left.lastContactAt ?? '';
    const rightAt = right.lastContactAt ?? '';
    if (leftAt === rightAt) return left.displayName.localeCompare(right.displayName);
    return leftAt < rightAt ? 1 : -1;
  });
  return sorted[0] ?? null;
}

/* ------------------------------------------------------------------ *
 * Bridge calls
 * ------------------------------------------------------------------ */

/**
 * One bridge call, isolated. `updateSnapshot` already swallows its own failures, but a
 * throwing call here must never take down the caller (a realtime listener, an effect
 * cleanup, an AppState listener).
 */
function safeUpdate(update: () => void, widget: string): void {
  try {
    update();
  } catch (error) {
    console.warn(`[widgets] ${widget} snapshot failed`, error);
  }
}

/* ------------------------------------------------------------------ *
 * Snapshots
 * ------------------------------------------------------------------ */

/**
 * Push an empty state. Only for a session that no longer exists: a revoked device must
 * not keep rendering the previous account's contacts on the home screen.
 */
export async function pushEmptyWidgets(): Promise<void> {
  if (Platform.OS !== 'android') return;
  safeUpdate(
    () =>
      updateQuickVoice({
        contactId: '',
        contactName: '',
        contactAvatarPath: '',
        availabilityLabel: '',
        recording: false,
        durationSeconds: 0,
      }),
    'QuickVoiceWidget',
  );
  safeUpdate(
    () =>
      updateInbox({
        messageId: '',
        senderName: '',
        senderAvatarPath: '',
        kindLabel: 'Drop',
        unreadCount: 0,
        durationSeconds: 0,
        unread: false,
        playing: false,
        progress: 0,
      }),
    'VoiceInboxWidget',
  );
  safeUpdate(() => updateFavourites([]), 'FavouriteContactsWidget');
  safeUpdate(
    () => updatePresence({ displayName: '', status: '', availability: 'hidden', avatarPath: '' }),
    'PresenceWidget',
  );
}

/**
 * Read the data the widgets render and push it. Never rejects.
 *
 * Each widget is fed independently: if `/drops` fails but `/contacts` succeeded, the
 * favourites list is still refreshed and the inbox keeps its previous snapshot rather
 * than being told there is nothing.
 */
export async function pushWidgetSnapshots(): Promise<void> {
  try {
    if (Platform.OS !== 'android') return;

    if (!getAccessToken()) {
      // No session: the widget must not show the last account's data.
      await pushEmptyWidgets();
      return;
    }

    // Offline: skip. Pushing now would either fail or push stale rows, and a widget that
    // claims "no Drops" while the user is simply offline is a lie.
    if (!(await isOnline())) return;

    const [me, contacts, page] = await Promise.all([
      getMe().catch(() => null),
      listContacts().catch(() => null),
      listMessages({ limit: INBOX_SCAN_LIMIT }).catch(() => null),
    ]);

    const meId = me?.id ?? null;

    /* --- Presence (own availability) -------------------------------------- */
    if (me) {
      const ownAvatarPath = await cachedAvatarPath(me.id, me.avatarUrl);
      safeUpdate(
        () =>
          updatePresence({
            displayName: me.displayName,
            status: me.status ?? '',
            availability: me.availability,
            avatarPath: ownAvatarPath,
          }),
        'PresenceWidget',
      );
    }

    /* --- Favourites ------------------------------------------------------- */
    if (contacts) {
      const favourites = favouritesOf(contacts);
      const rows: FavouriteWidgetContact[] = [];
      for (const contact of favourites) {
        rows.push({
          id: contact.id,
          name: contact.displayName,
          avatarPath: await cachedAvatarPath(contact.id, contact.avatarUrl),
          available: contact.availability === 'available',
          availabilityLabel: availabilityLabelForWidget(contact.availability),
        });
      }
      safeUpdate(() => updateFavourites(rows), 'FavouriteContactsWidget');

      /* --- Quick Voice ---------------------------------------------------- */
      const quickVoice = resolveQuickVoiceContact(contacts, favourites);
      // The file copy is awaited *before* the bridge call: `safeUpdate` takes a synchronous
      // updater, and a promise passed as a prop would render as "[object Promise]".
      const quickVoiceAvatarPath = quickVoice ? await cachedAvatarPath(quickVoice.id, quickVoice.avatarUrl) : '';
      safeUpdate(
        () =>
          updateQuickVoice({
            contactId: quickVoice ? quickVoice.id : '',
            contactName: quickVoice ? quickVoice.displayName : '',
            contactAvatarPath: quickVoiceAvatarPath,
            availabilityLabel: quickVoice ? availabilityLabelForWidget(quickVoice.availability) : '',
            recording: false,
            durationSeconds: 0,
          }),
        'QuickVoiceWidget',
      );
    }

    /* --- Inbox ------------------------------------------------------------ */
    if (page) {
      // `unreadCount` is scoped to this scanned page (INBOX_SCAN_LIMIT rows):
      // it is the count of unread incoming messages we actually fetched, not a
      // server-wide total the API does not expose here.
      const { latest, unreadCount } = summarizeInbox(page.items, meId);
      if (!latest) {
        safeUpdate(
          () =>
            updateInbox({
              messageId: '',
              senderName: '',
              senderAvatarPath: '',
              kindLabel: 'Drop',
              unreadCount,
              durationSeconds: 0,
              unread: false,
              playing: false,
              progress: 0,
            }),
          'VoiceInboxWidget',
        );
      } else {
        const sender = contacts?.find((contact) => contact.userId === latest.senderId) ?? null;
        const senderAvatarPath = sender ? await cachedAvatarPath(sender.id, sender.avatarUrl) : '';
        safeUpdate(
          () =>
            updateInbox({
              messageId: latest.id,
              senderName: sender ? sender.displayName : UNKNOWN_SENDER_LABEL,
              senderAvatarPath,
              kindLabel: kindLabelForWidget(latest.kind),
              unreadCount,
              durationSeconds: Math.max(0, Math.round(latest.durationMs / 1000)),
              unread: latest.readAt === null,
              playing: false,
              progress: 0,
            }),
          'VoiceInboxWidget',
        );
      }
    }
  } catch (error) {
    // Belt and braces: a widget push may never be the reason the app crashes.
    console.warn('[widgets] pushWidgetSnapshots failed', error);
  }
}

/* ------------------------------------------------------------------ *
 * Coalescing
 * ------------------------------------------------------------------ */

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushInFlight: Promise<void> | null = null;
let pushQueued = false;

async function runPush(): Promise<void> {
  if (pushInFlight) {
    pushQueued = true;
    return;
  }
  const task = pushWidgetSnapshots();
  pushInFlight = task;
  try {
    await task;
  } finally {
    pushInFlight = null;
    if (pushQueued) {
      pushQueued = false;
      void runPush();
    }
  }
}

/**
 * Ask for a push, coalescing bursts. `delayMs = 0` pushes as soon as the current task,
 * if any, is done — used for foreground transitions and explicit requests.
 */
export function requestWidgetPush(delayMs: number = PUSH_DEBOUNCE_MS): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void runPush();
  }, Math.max(0, delayMs));
}

/* ------------------------------------------------------------------ *
 * Wiring
 * ------------------------------------------------------------------ */

/**
 * Realtime events worth a re-push. Drop receipts change `unread`; contact and presence
 * events change the favourites list and the availability dots; `device.revoked` ends the
 * session and must clear the widgets. Everything else (call signaling, ICE, waves, rooms)
 * does not change anything a widget renders, so it is ignored rather than paying for a
 * push that would produce an identical snapshot.
 */
const SYNCABLE_EVENT_TYPES: ReadonlySet<RealtimeEvent['type']> = new Set([
  'drop.sent',
  'drop.delivered',
  'drop.read',
  'drop.played',
  'drop.expired',
  'contact.requested',
  'contact.accepted',
  'contact.rejected',
  'contact.blocked',
  'contact.unblocked',
  'identity.changed',
  'presence.updated',
  'device.revoked',
]);

/**
 * Cycle own availability one step (available → busy → hidden → available) via
 * the existing `updateMe` service, then re-push snapshots so the Presence
 * widget renders the server-confirmed value.
 *
 * Reachable only from a widget tap while the app process is alive: on
 * Android expo-widgets buttons are broadcasts forwarded to JS only in that
 * case (see `bridge.ts`). A tap with the app killed is lost — the widget
 * intentionally does not change its label locally, so it can never claim an
 * availability the server has not confirmed. Never throws.
 */
export async function cycleOwnAvailability(): Promise<void> {
  try {
    if (!getAccessToken()) return;
    const me = await getMe();
    const next = nextAvailability(me.availability);
    if (next === me.availability) return;
    await updateMe({ availability: next });
    requestWidgetPush(0);
  } catch (error) {
    console.warn('[widgets] presence cycle failed', error);
  }
}

/**
 * Subscribe to everything that can change a widget snapshot for as long as the app
 * process is alive. Returns the unsubscribe function (used as an effect cleanup).
 *
 * Nothing here keeps the app process alive: when the OS kills it, the subscription dies
 * with it and the widget keeps the last snapshot. Recovery is the deep link, which cold
 * starts the app. See the reliability table in the architecture doc.
 */
export function startWidgetSync(): () => void {
  const unsubscribeEvents = realtime.subscribe((event: RealtimeEvent) => {
    // Listener payloads are already schema-validated by the realtime client; anything else
    // does not change what a widget renders.
    if (!SYNCABLE_EVENT_TYPES.has(event.type)) return;
    requestWidgetPush();
  });

  const appStateSubscription = AppState.addEventListener('change', (next: AppStateStatus) => {
    if (next === 'active') requestWidgetPush(0);
  });

  // Widget button presses: the bridge maps the target to a hushh:// deep link
  // and opens it itself; subscribing here is what makes taps do anything when
  // the app process is already alive (nothing else ever subscribed).
  // `presence:cycle` has no deep link by design — it is handled here with a
  // real `updateMe` call, then the snapshot is re-pushed so the widget shows
  // the server-confirmed value (never a locally flipped guess).
  const widgetInteractionSubscription = onWidgetInteraction((interaction) => {
    if (interaction.target === WIDGET_TARGETS.presenceCycle) {
      void cycleOwnAvailability();
    }
  });

  // A cold start would otherwise leave the widgets showing the placeholder until the
  // first Drop arrives. This also warms the avatar cache.
  void loadQuickVoiceSelection().then(() => requestWidgetPush(INITIAL_PUSH_MS));

  return () => {
    unsubscribeEvents();
    appStateSubscription.remove();
    widgetInteractionSubscription.remove();
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    pushQueued = false;
  };
}