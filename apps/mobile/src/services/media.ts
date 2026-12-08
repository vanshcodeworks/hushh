import { z } from 'zod';
import {
  MediaCompleteRequestSchema,
  MediaDownloadResponseSchema,
  MediaUploadRequestSchema,
  MediaUploadResponseSchema,
  type MediaCompleteRequest,
  type MediaDownloadResponse,
  type MediaUploadRequest,
  type MediaUploadResponse,
} from '@hushh/contracts';
import { apiRequest } from './api-client';
import { API_BASE_URL } from './config';
import { getAccessToken } from './token-store';

/**
 * In local media mode the API cannot presign S3 URLs and answers with
 * `hushh://upload/local/<id>` / `hushh://download/local/<key>` placeholders
 * (see apps/api/src/modules/messages.ts). `fetch()` cannot open a hushh://
 * URL, so translate them onto the API origin's local-media routes. Callback
 * callers may still receive an already-translated URL from getUploadUrl /
 * getDownloadUrl below, so this also runs idempotently there.
 */
function resolveMediaUrl(url: string): { url: string; isLocal: boolean } {
  const local = /^hushh:\/\/(?:upload|download)(\/local\/.*)$/.exec(url);
  if (local) return { url: `${API_BASE_URL}/v1/media${local[1]!}`, isLocal: true };
  return { url, isLocal: url.startsWith(`${API_BASE_URL}/v1/media/local/`) };
}

export async function getUploadUrl(request: MediaUploadRequest): Promise<MediaUploadResponse> {
  const body = MediaUploadRequestSchema.parse(request);
  const result = await apiRequest({ method: 'POST', path: '/media/upload-url', body, schema: MediaUploadResponseSchema });
  return { ...result, uploadUrl: resolveMediaUrl(result.uploadUrl).url };
}

/** Uploads opaque ciphertext bytes to the presigned object store URL. */
export async function uploadCiphertext(bytes: Uint8Array, upload: MediaUploadResponse): Promise<void> {
  if (upload.method !== 'PUT') throw new Error('Unsupported upload method');
  const resolved = resolveMediaUrl(upload.uploadUrl);
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(upload.requiredHeaders)) {
    if (key.toLowerCase() !== 'content-type') headers[key] = value;
  }
  headers['Content-Type'] = 'application/octet-stream';
  // Local-media routes are authenticated API routes (unlike a presigned S3
  // URL); only send the bearer token to our own API origin.
  if (resolved.isLocal) {
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(resolved.url, { method: 'PUT', headers, body: bytes as unknown as BodyInit });
  if (!response.ok) throw new Error(`Ciphertext upload failed (${response.status})`);
}

export async function completeUpload(request: MediaCompleteRequest): Promise<{ objectId: string; checksumSha256: string }> {
  const body = MediaCompleteRequestSchema.parse(request);
  return apiRequest({
    method: 'POST',
    path: '/media/complete',
    body,
    schema: z.object({ objectId: z.string().uuid(), checksumSha256: z.string() }),
  });
}

export async function getDownloadUrl(id: string): Promise<MediaDownloadResponse> {
  const result = await apiRequest({ method: 'GET', path: `/media/${id}/download-url`, schema: MediaDownloadResponseSchema });
  return { ...result, downloadUrl: resolveMediaUrl(result.downloadUrl).url };
}
