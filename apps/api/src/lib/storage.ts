import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Encrypted object storage. The API only ever stores opaque ciphertext: it never
 * decrypts, parses or logs object contents.
 */
export interface MediaStore {
  readonly mode: 'local' | 's3';
  presignUpload(input: { objectId: string; ownerId: string }): Promise<PresignedUpload>;
  presignDownload(input: { storageKey: string }): Promise<PresignedDownload>;
  /** Local-dev mode only: the API accepts the ciphertext itself. */
  putLocal?(storageKey: string, data: Buffer): Promise<void>;
  getLocal?(storageKey: string): Promise<Buffer>;
  delete?(storageKey: string): Promise<void>;
  supportsLocalUpload: boolean;
}

export interface PresignedUpload {
  uploadUrl: string;
  method: 'PUT';
  requiredHeaders: Record<string, string>;
  expiresAt: Date;
}

export interface PresignedDownload {
  downloadUrl: string;
  expiresAt: Date;
  byteLength: number;
  checksumSha256: string;
}

export class LocalMediaStore implements MediaStore {
  readonly mode = 'local' as const;
  readonly supportsLocalUpload = true;

  private constructor(private readonly dir: string) {}

  static async open(dir: string): Promise<LocalMediaStore> {
    await mkdir(dir, { recursive: true });
    return new LocalMediaStore(dir);
  }

  async presignUpload(input: { objectId: string; ownerId: string }): Promise<PresignedUpload> {
    return {
      uploadUrl: `/local/${input.objectId}`,
      method: 'PUT',
      requiredHeaders: { 'content-type': 'application/octet-stream' },
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    };
  }

  async presignDownload(input: { storageKey: string }): Promise<PresignedDownload> {
    const bytes = await this.getLocal(input.storageKey);
    return {
      downloadUrl: `/local/${encodeURIComponent(input.storageKey)}`,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      byteLength: bytes.byteLength,
      checksumSha256: createHash('sha256').update(bytes).digest('base64'),
    };
  }

  async putLocal(storageKey: string, data: Buffer): Promise<void> {
    const target = this.safePath(storageKey);
    await mkdir(dirname(target), { recursive: true });
    await pipeline(Readable.from(data), createWriteStream(target));
  }

  async getLocal(storageKey: string): Promise<Buffer> {
    const target = this.safePath(storageKey);
    return readFile(target);
  }

  async delete(storageKey: string): Promise<void> {
    await rm(this.safePath(storageKey), { force: true });
  }

  async byteLength(storageKey: string): Promise<number> {
    return (await stat(this.safePath(storageKey))).size;
  }

  private safePath(storageKey: string): string {
    if (!/^[a-zA-Z0-9/_.-]+$/.test(storageKey) || storageKey.includes('..')) {
      throw new Error('invalid storage key');
    }
    return join(this.dir, storageKey);
  }
}

/**
 * SigV4 signing region for the endpoint. Backblaze B2 requires the bucket's
 * region (e.g. `us-east-005` from s3.us-east-005.backblazeb2.com); Cloudflare
 * R2 uses `auto`. Signing with the wrong region fails every presigned PUT
 * with SignatureDoesNotMatch.
 */
function signingRegion(endpoint: string): string {
  try {
    const host = new URL(endpoint).hostname;
    const b2 = /s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(host);
    if (b2?.[1]) return b2[1];
  } catch {
    // fall through to the R2 convention
  }
  return 'auto';
}

/** S3-compatible store (Cloudflare R2 or equivalent). Configured in production. */
export class S3MediaStore implements MediaStore {
  readonly mode = 's3' as const;
  readonly supportsLocalUpload = false;
  private readonly client: S3Client;

  constructor(
    private readonly options: {
      bucket: string;
      endpoint: string;
      accessKeyId: string;
      secretAccessKey: string;
    },
  ) {
    this.client = new S3Client({
      region: signingRegion(options.endpoint),
      endpoint: options.endpoint,
      credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
      forcePathStyle: true,
    });
  }

  async presignUpload(input: { objectId: string; ownerId: string }): Promise<PresignedUpload> {
    const uploadUrl = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: newStorageKey(input.ownerId, input.objectId),
        ContentType: 'application/octet-stream',
      }),
      { expiresIn: 900 },
    );
    return {
      uploadUrl,
      method: 'PUT',
      requiredHeaders: { 'content-type': 'application/octet-stream' },
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    };
  }

  async presignDownload(input: { storageKey: string }): Promise<PresignedDownload> {
    const downloadUrl = await getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.options.bucket, Key: input.storageKey }),
      { expiresIn: 300 },
    );
    const head = await this.client.send(
      new HeadObjectCommand({ Bucket: this.options.bucket, Key: input.storageKey }),
    );
    return {
      downloadUrl,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      byteLength: head.ContentLength ?? 0,
      checksumSha256: (head.ETag ?? '').replace(/"/g, ''),
    };
  }
}

export function sha256Base64(data: Buffer): string {
  return createHash('sha256').update(data).digest('base64');
}

/** Short-lived TURN credentials derived from a server-held secret. */
export function deriveTurnCredentials(secret: string, username: string, ttlSeconds: number) {
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const turnUser = `${expiresAt}:${username}`;
  const credential = createHmac('sha1', secret).update(turnUser).digest('base64');
  return { username: turnUser, credential, expiresAt };
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function newStorageKey(ownerId: string, objectId: string): string {
  return `drops/${ownerId}/${objectId}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}