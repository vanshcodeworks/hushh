/**
 * Encrypted voice Drop playback — the non-React core.
 *
 * Pipeline for one Drop. Every step is real and every failure is reported with a
 * typed reason so a screen can show the honest state instead of a generic error:
 *
 *   1. expiry check against `message.expiresAt` — an expired Drop is never downloaded
 *   2. `getDownloadUrl(objectId)` → presigned URL for the opaque object
 *   3. `fetch()` that URL → the envelope JSON that the sender's outbox uploaded
 *   4. `EncryptedEnvelopeSchema.parse` — the wire bytes are never trusted
 *   5. is there a wrapped key for *this* device? If not, stop: the Drop is not for
 *      this device (this is also the honest answer for Drops we sent, because we
 *      only wrap for the recipient's devices)
 *   6. sender `DeviceBundle` from `GET /v1/devices/prekeys/:senderId`
 *   7. `CryptoAdapter.decryptVoice(envelope, senderDevice)` → plaintext audio
 *   8. plaintext written to ONE temporary file inside `FileSystem.cacheDirectory`
 *   9. the caller hands that file to expo-audio and plays it
 *
 * Rules this module enforces:
 * - Nothing is invented. There is no fallback audio, no placeholder file and no
 *   silent success: a failure throws `DropPlaybackError` with its reason.
 * - The plaintext `Uint8Array` is a local that goes out of scope. The only durable
 *   artifact is the temporary cache file, which is tracked from creation and
 *   deleted by the caller (or by `purgeStalePlaintextFiles` at next launch if the
 *   process died first).
 * - The plaintext extension matches the recorder preset (`.m4a`) so the player can
 *   decode what was actually recorded.
 * - Integrity: the transferred byte count is checked against the server's declared
 *   `byteLength`, and the real guarantee is the XChaCha20-Poly1305 AEAD tag that
 *   `decryptVoice` verifies.
 */
import { File, Paths } from 'expo-file-system';
import { EncryptedEnvelopeSchema, type DeviceBundle, type EncryptedEnvelope, type Message } from '@hushh/contracts';
import { getCryptoAdapter } from '~/services/crypto-adapter';
import { getPreKeyBundle } from '~/services/devices';
import { getDownloadUrl } from '~/services/media';
import { API_BASE_URL } from '~/services/config';
import { bytesToUtf8 } from '~/services/encoding';
import { getAccessToken } from '~/services/token-store';
import { uuid } from '~/services/uuid';

/** Container the recorder writes (matches `RecordingPresets.HIGH_QUALITY`). */
export const PLAINTEXT_EXTENSION = '.m4a';

/** Recognizable prefix so plaintext left over from an earlier run can be purged. */
export const PLAINTEXT_PREFIX = 'hushh-drop-plaintext-';

/** Decrypted files that exist right now. The launch purge never touches these. */
const liveFiles = new Set<string>();

let purgedThisProcess = false;

export type DropPlaybackFailure =
  | 'expired'
  | 'unavailable'
  | 'unreachable'
  | 'download'
  | 'envelope'
  | 'bundle'
  | 'decrypt'
  | 'write';

/** Typed failure: the reason decides which state a screen renders. */
export class DropPlaybackError extends Error {
  readonly reason: DropPlaybackFailure;
  readonly messageId: string;

  constructor(reason: DropPlaybackFailure, messageId: string, detail: string) {
    super(detail);
    this.name = 'DropPlaybackError';
    this.reason = reason;
    this.messageId = messageId;
  }
}

export interface PreparedDrop {
  messageId: string;
  /** `file://` URI of the single temporary plaintext file. */
  uri: string;
  /** Server-side duration; the player's own duration replaces it once loaded. */
  durationMs: number;
  /** Ciphertext bytes actually transferred. */
  ciphertextBytes: number;
}

export interface PrepareOptions {
  /** Verified contact fingerprint. Tried first when picking the sender device. */
  preferredFingerprint?: string;
  signal?: AbortSignal;
}

/** True when `expiresAt` has passed. Expired Drops are never downloaded. */
export function isExpired(message: Pick<Message, 'expiresAt'>, now: number = Date.now()): boolean {
  if (!message.expiresAt) return false;
  const at = Date.parse(message.expiresAt);
  if (Number.isNaN(at)) return false;
  return at <= now;
}

/** Milliseconds until expiry, or `null` when the Drop never expires. */
export function msUntilExpiry(message: Pick<Message, 'expiresAt'>, now: number = Date.now()): number | null {
  if (!message.expiresAt) return null;
  const at = Date.parse(message.expiresAt);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now);
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Keep the typed reason but make sure the failure carries the Drop id, so a screen
 * can attribute it. An unknown error becomes the step's own failure rather than a
 * vague guess.
 */
function relabel(cause: unknown, messageId: string, fallback: DropPlaybackFailure): Error {
  if (cause instanceof DropPlaybackError) {
    return cause.messageId === messageId ? cause : new DropPlaybackError(cause.reason, messageId, cause.message);
  }
  return new DropPlaybackError(fallback, messageId, errorText(cause));
}

/**
 * The object store only ever holds the envelope JSON this app's outbox uploaded.
 * Anything else is rejected instead of guessed at.
 */
function parseEnvelope(messageId: string, bytes: Uint8Array): EncryptedEnvelope {
  let raw: unknown;
  try {
    raw = JSON.parse(bytesToUtf8(bytes));
  } catch {
    throw new DropPlaybackError('envelope', messageId, 'the Drop payload is not a readable envelope');
  }
  const parsed = EncryptedEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DropPlaybackError('envelope', messageId, 'the Drop payload is not a valid envelope');
  }
  return parsed.data;
}

/**
 * Local-dev media mode answers with `hushh://…`, which `fetch()` cannot read;
 * services/media translates those onto the API origin before they reach here.
 * Anything still non-HTTP at this point is a URL this build cannot fetch.
 */
function requireHttpUrl(url: string, messageId: string): void {
  if (!/^https?:\/\//i.test(url)) {
    throw new DropPlaybackError(
      'unreachable',
      messageId,
      'this build is pointed at a local media store that the app cannot fetch from',
    );
  }
}

/** Download the opaque ciphertext object. Never leaks into a plaintext file. */
async function downloadEnvelopeBytes(
  messageId: string,
  url: string,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  let response: Response;
  try {
    // Local-media downloads are authenticated API routes, not presigned URLs.
    const headers: Record<string, string> = {};
    if (url.startsWith(`${API_BASE_URL}/v1/media/local/`)) {
      const token = getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    response = await fetch(url, { method: 'GET', headers, signal });
  } catch (cause) {
    throw new DropPlaybackError('download', messageId, `the encrypted audio could not be fetched: ${errorText(cause)}`);
  }
  if (!response.ok) {
    throw new DropPlaybackError(
      'download',
      messageId,
      `the encrypted audio could not be fetched (HTTP ${response.status})`,
    );
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (cause) {
    throw new DropPlaybackError('download', messageId, `the encrypted audio could not be read: ${errorText(cause)}`);
  }
  if (expectedBytes > 0 && bytes.byteLength !== expectedBytes) {
    throw new DropPlaybackError(
      'download',
      messageId,
      `the encrypted audio is truncated (${bytes.byteLength} of ${expectedBytes} bytes)`,
    );
  }
  return bytes;
}

/**
 * Decrypt an envelope for the local device.
 *
 * The envelope binds the sender's *device* identity fingerprint into the AAD, but
 * `GET /devices/prekeys/:userId` returns every device of that user and the message
 * does not record which one sent it. A verified contact fingerprint is tried first;
 * otherwise every device is tried and the first that authenticates wins. If none
 * work, the failure is reported rather than retried forever.
 */
async function decryptForLocalDevice(
  messageId: string,
  senderId: string,
  envelope: EncryptedEnvelope,
  preferredFingerprint?: string,
): Promise<Uint8Array> {
  const adapter = getCryptoAdapter();
  let deviceId: string;
  try {
    deviceId = await adapter.currentDeviceId();
  } catch {
    throw new DropPlaybackError(
      'unavailable',
      messageId,
      'this device has no HUSHH identity, so the Drop cannot be decrypted here',
    );
  }

  if (Object.keys(envelope.wrappedKeys).length === 0) {
    throw new DropPlaybackError('unavailable', messageId, 'this Drop has no wrapped key for this device');
  }
  if (!envelope.wrappedKeys[deviceId]) {
    throw new DropPlaybackError('unavailable', messageId, 'this Drop is not available for this device');
  }

  let devices: DeviceBundle[];
  try {
    const bundle = await getPreKeyBundle(senderId);
    devices = bundle.devices;
  } catch (cause) {
    throw new DropPlaybackError('bundle', messageId, `the sender's devices are unavailable: ${errorText(cause)}`);
  }
  if (devices.length === 0) {
    throw new DropPlaybackError('unavailable', messageId, 'the sender has no registered device');
  }

  const ordered = [...devices].sort((a, b) => {
    if (a.fingerprint === preferredFingerprint) return -1;
    if (b.fingerprint === preferredFingerprint) return 1;
    return 0;
  });

  let lastError: unknown = null;
  for (const device of ordered) {
    try {
      return await adapter.decryptVoice(envelope, device);
    } catch (cause) {
      lastError = cause;
    }
  }
  throw new DropPlaybackError(
    'decrypt',
    messageId,
    `the Drop could not be decrypted: ${errorText(lastError)}`,
  );
}

/** Write the plaintext bytes to one temporary file inside the cache directory. */
export async function writePlaintextFile(messageId: string, plaintext: Uint8Array): Promise<string> {
  const name = `${PLAINTEXT_PREFIX}${messageId}-${uuid()}${PLAINTEXT_EXTENSION}`;
  const file = new File(Paths.cache, name);
  try {
    file.create({ intermediates: true, overwrite: true });
    await file.write(plaintext);
    liveFiles.add(file.uri);
    return file.uri;
  } catch (cause) {
    // A partial write must not survive: try to remove what was created.
    try {
      if (file.exists) file.delete();
    } catch {
      // Nothing more can be done here; the launch purge is the backstop.
    }
    throw new DropPlaybackError(
      'write',
      messageId,
      `the decrypted audio could not be written to a temporary file: ${errorText(cause)}`,
    );
  }
}

/** Delete one temporary plaintext file. Idempotent and never throws. */
export async function deletePlaintextFile(uri: string): Promise<void> {
  if (!uri) return;
  liveFiles.delete(uri);
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The file already lives in the cache directory; a failed delete here is a
    // leak the launch purge collects, never a crash.
  }
}

/**
 * Best-effort sweep for plaintext a killed process left behind. Runs at most once
 * per process and never touches a file that is currently being played.
 */
export async function purgeStalePlaintextFiles(): Promise<number> {
  if (purgedThisProcess) return 0;
  purgedThisProcess = true;
  let purged = 0;
  try {
    for (const entry of Paths.cache.list()) {
      if (!(entry instanceof File)) continue;
      if (!entry.name.startsWith(PLAINTEXT_PREFIX)) continue;
      if (liveFiles.has(entry.uri)) continue;
      try {
        entry.delete();
        purged += 1;
      } catch {
        // Keep sweeping; one stubborn file must not stop the rest.
      }
    }
  } catch {
    // A cache directory that cannot be listed is not an error the user can act on.
  }
  return purged;
}

/** Number of decrypted files this process still has on disk. Used by tests/QA. */
export function livePlaintextFileCount(): number {
  return liveFiles.size;
}

/* ------------------------------------------------------------------ *
 * In-app audio focus
 * ------------------------------------------------------------------ */

/** A Drop that currently owns playback. It is asked to yield when another starts. */
interface PlaybackOwner {
  yield(): void;
}

let activeOwner: PlaybackOwner | null = null;

/**
 * Claim playback for `owner`, asking the previous owner to pause first.
 *
 * The OS grants audio focus to one stream at a time; without this the Drops inbox
 * would let two voices overlap when the user taps a second row.
 */
export function claimAudioFocus(owner: PlaybackOwner): void {
  if (activeOwner === owner) return;
  if (activeOwner) activeOwner.yield();
  activeOwner = owner;
}

/** Give up playback (finished, paused-and-left, or the file was deleted). */
export function releaseAudioFocus(owner: PlaybackOwner): void {
  if (activeOwner === owner) activeOwner = null;
}

/** Inputs for the honest status line a screen shows instead of a player. */
export interface PlaybackStatusInput {
  loading: boolean;
  expired: boolean;
  consumed: boolean;
  /** Any string; only the known phases are interpreted, the rest return `null`. */
  phase: string;
  error: string | null;
}

/**
 * One-line copy for a Drop that is not playing. Returns `null` when the Drop
 * should be shown with live controls (idle, playing or paused), so callers can
 * render the status line only when there is something to say.
 */
export function playbackStatusCopy(input: PlaybackStatusInput): string | null {
  if (input.loading) return 'downloading and decrypting…';
  if (input.phase === 'expired' || input.expired) return 'expired';
  if (input.phase === 'unavailable') return 'not available for this device';
  if (input.phase === 'consumed' || input.consumed) return 'played once · deleted';
  if (input.phase === 'error') return input.error ?? 'could not play this drop';
  return null;
}

/**
 * Download, decrypt and stage one Drop for playback.
 *
 * Returns the temporary file URI on success. On any failure it throws
 * `DropPlaybackError` and leaves nothing behind: no file is written before the
 * AEAD tag verifies, and a write failure deletes the partial file.
 */
export async function prepareDropPlayback(message: Message, options: PrepareOptions = {}): Promise<PreparedDrop> {
  if (isExpired(message)) {
    throw new DropPlaybackError('expired', message.id, 'this Drop has expired and can no longer be played');
  }

  let signed;
  try {
    signed = await getDownloadUrl(message.objectId);
  } catch (cause) {
    throw new DropPlaybackError('download', message.id, `no download URL could be issued: ${errorText(cause)}`);
  }
  requireHttpUrl(signed.downloadUrl, message.id);

  let ciphertextBytes: Uint8Array;
  try {
    ciphertextBytes = await downloadEnvelopeBytes(message.id, signed.downloadUrl, signed.byteLength, options.signal);
  } catch (cause) {
    throw relabel(cause, message.id, 'download');
  }

  let envelope: EncryptedEnvelope;
  try {
    envelope = parseEnvelope(message.id, ciphertextBytes);
  } catch (cause) {
    throw relabel(cause, message.id, 'envelope');
  }

  let plaintext: Uint8Array;
  try {
    plaintext = await decryptForLocalDevice(message.id, message.senderId, envelope, options.preferredFingerprint);
  } catch (cause) {
    throw relabel(cause, message.id, 'decrypt');
  }

  const uri = await writePlaintextFile(message.id, plaintext);
  return { messageId: message.id, uri, durationMs: message.durationMs, ciphertextBytes: ciphertextBytes.byteLength };
}