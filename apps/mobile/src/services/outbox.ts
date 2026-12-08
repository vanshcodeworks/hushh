import * as SQLite from 'expo-sqlite';
import {
  EncryptedEnvelopeSchema,
  MessageKindSchema,
  WaveformSchema,
  type EncryptedEnvelope,
  type MessageKind,
  type Waveform,
} from '@hushh/contracts';
import { isOnline } from './api-client';
import { sha256Base64, utf8ToBytes } from './encoding';
import { completeUpload, getUploadUrl, uploadCiphertext } from './media';
import { createMessage } from './messages';
import { uuid } from './uuid';

export type OutboxState = 'queued' | 'uploading' | 'sent' | 'failed';

export interface OutboxRow {
  id: string;
  kind: MessageKind;
  recipient_id: string | null;
  room_id: string | null;
  reply_to_id: string | null;
  object_id: string;
  duration_ms: number;
  waveform: string;
  expires_at: string | null;
  play_once: number;
  payload_text: string;
  checksum: string | null;
  state: OutboxState;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

export interface EnqueueInput {
  id?: string;
  kind: MessageKind;
  recipientId?: string;
  roomId?: string;
  replyToId?: string;
  objectId?: string;
  durationMs: number;
  waveform: Waveform;
  expiresAt?: string;
  playOnce?: boolean;
  /** Already encrypted by @hushh/crypto. No plaintext audio ever reaches this module. */
  envelope: EncryptedEnvelope;
}

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function database(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync('hushh-outbox.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS outbox (
          id TEXT PRIMARY KEY NOT NULL,
          kind TEXT NOT NULL,
          recipient_id TEXT,
          room_id TEXT,
          reply_to_id TEXT,
          object_id TEXT NOT NULL,
          duration_ms INTEGER NOT NULL,
          waveform TEXT NOT NULL,
          expires_at TEXT,
          play_once INTEGER NOT NULL DEFAULT 0,
          payload_text TEXT NOT NULL,
          checksum TEXT,
          state TEXT NOT NULL DEFAULT 'queued',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_outbox_state ON outbox(state, created_at);
      `);
      return db;
    })();
  }
  return databasePromise;
}

/**
 * Idempotent write: a message id can only be enqueued once. The payload is the
 * encrypted envelope produced by the crypto adapter (ciphertext + opaque key metadata).
 */
export async function enqueue(input: EnqueueInput): Promise<OutboxRow> {
  const envelope = EncryptedEnvelopeSchema.parse(input.envelope);
  const kind = MessageKindSchema.parse(input.kind);
  const waveform = WaveformSchema.parse(input.waveform);
  const id = input.id ?? uuid();
  const row: OutboxRow = {
    id,
    kind,
    recipient_id: input.recipientId ?? null,
    room_id: input.roomId ?? null,
    reply_to_id: input.replyToId ?? null,
    object_id: input.objectId ?? uuid(),
    duration_ms: input.durationMs,
    waveform: JSON.stringify(waveform),
    expires_at: input.expiresAt ?? null,
    play_once: input.playOnce ? 1 : 0,
    payload_text: JSON.stringify(envelope),
    checksum: null,
    state: 'queued',
    attempts: 0,
    last_error: null,
    created_at: new Date().toISOString(),
  };
  const db = await database();
  await db.runAsync(
    `INSERT OR IGNORE INTO outbox
      (id, kind, recipient_id, room_id, reply_to_id, object_id, duration_ms, waveform, expires_at, play_once, payload_text, checksum, state, attempts, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    row.kind,
    row.recipient_id,
    row.room_id,
    row.reply_to_id,
    row.object_id,
    row.duration_ms,
    row.waveform,
    row.expires_at,
    row.play_once,
    row.payload_text,
    row.checksum,
    row.state,
    row.attempts,
    row.last_error,
    row.created_at,
  );
  return row;
}

export async function listOutbox(): Promise<OutboxRow[]> {
  const db = await database();
  return db.getAllAsync<OutboxRow>('SELECT * FROM outbox ORDER BY created_at DESC LIMIT 200');
}

export async function listUnsent(): Promise<OutboxRow[]> {
  const db = await database();
  return db.getAllAsync<OutboxRow>("SELECT * FROM outbox WHERE state IN ('queued','uploading','failed') ORDER BY created_at ASC");
}

export async function pendingCount(): Promise<number> {
  const db = await database();
  const row = await db.getFirstAsync<{ count: number }>("SELECT COUNT(*) AS count FROM outbox WHERE state IN ('queued','uploading','failed')");
  return row?.count ?? 0;
}

export async function getOutboxEntry(id: string): Promise<OutboxRow | undefined> {
  const db = await database();
  const row = await db.getFirstAsync<OutboxRow>('SELECT * FROM outbox WHERE id = ?', id);
  return row ?? undefined;
}

async function setState(id: string, state: OutboxState, error?: string): Promise<void> {
  const db = await database();
  await db.runAsync(
    'UPDATE outbox SET state = ?, attempts = attempts + 1, last_error = ? WHERE id = ?',
    state,
    error ?? null,
    id,
  );
}

export async function removeOutboxEntry(id: string): Promise<void> {
  const db = await database();
  await db.runAsync('DELETE FROM outbox WHERE id = ?', id);
}

/**
 * Delete a row ONLY while it is still unsent (queued/failed). The state check
 * is inside the DELETE itself, so a flush that just sent the row (or is
 * mid-upload) can never be undone by accident — a sent row is untouched and
 * this resolves `false`. This is the operation the send-undo toast uses.
 */
export async function removeUnsentOutboxEntry(id: string): Promise<boolean> {
  const db = await database();
  const result = await db.runAsync(
    "DELETE FROM outbox WHERE id = ? AND state IN ('queued', 'failed')",
    id,
  );
  return result.changes > 0;
}

export interface FlushResult {
  attempted: number;
  sent: number;
  failed: number;
}

let flushing: Promise<FlushResult> | null = null;

/** Retries queued/failed rows. Safe to call on every reconnect. */
export async function flushOutbox(signal?: AbortSignal): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    const result: FlushResult = { attempted: 0, sent: 0, failed: 0 };
    if (!(await isOnline())) return result;
    const rows = await listUnsent();
    for (const row of rows) {
      if (signal?.aborted) break;
      if (row.state === 'uploading') await setState(row.id, 'queued');
      result.attempted += 1;
      try {
        await setState(row.id, 'uploading');
        const bytes = utf8ToBytes(row.payload_text);
        const checksum = await sha256Base64(bytes);
        const upload = await getUploadUrl({
          contentType: 'application/octet-stream',
          sizeBytes: bytes.length,
          checksumSha256: checksum,
          filenameHint: `${row.kind}-${row.id}`,
        });
        await uploadCiphertext(bytes, upload);
        await completeUpload({ objectId: upload.objectId, checksumSha256: checksum });
        await createMessage({
          id: row.id,
          kind: row.kind,
          recipientId: row.recipient_id ?? undefined,
          roomId: row.room_id ?? undefined,
          replyToId: row.reply_to_id ?? undefined,
          objectId: upload.objectId,
          durationMs: row.duration_ms,
          waveform: JSON.parse(row.waveform) as Waveform,
          expiresAt: row.expires_at ?? undefined,
          playOnce: row.play_once === 1,
          reactions: [],
        });
        await setState(row.id, 'sent');
        result.sent += 1;
      } catch (error) {
        await setState(row.id, 'failed', error instanceof Error ? error.message : String(error));
        result.failed += 1;
      }
    }
    return result;
  })();
  try {
    return await flushing;
  } finally {
    flushing = null;
  }
}

/** Never treat a queued/failed row as delivered — UI must read state before receipts. */
export function deliveryLabel(row: OutboxRow | undefined): string {
  if (!row) return 'Unknown';
  switch (row.state) {
    case 'queued':
      return 'Queued · waiting for network';
    case 'uploading':
      return 'Uploading encrypted audio…';
    case 'failed':
      return `Failed${row.last_error ? ` · ${row.last_error}` : ''}`;
    case 'sent':
      return 'Sent';
  }
}
