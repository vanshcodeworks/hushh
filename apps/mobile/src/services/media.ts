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

export async function getUploadUrl(request: MediaUploadRequest): Promise<MediaUploadResponse> {
  const body = MediaUploadRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/media/upload-url', body, schema: MediaUploadResponseSchema });
}

/** Uploads opaque ciphertext bytes to the presigned object store URL. */
export async function uploadCiphertext(bytes: Uint8Array, upload: MediaUploadResponse): Promise<void> {
  if (upload.method !== 'PUT') throw new Error('Unsupported upload method');
  const headers: Record<string, string> = { ...upload.requiredHeaders, 'Content-Type': 'application/octet-stream' };
  const response = await fetch(upload.uploadUrl, { method: 'PUT', headers, body: bytes as unknown as BodyInit });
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
  return apiRequest({ method: 'GET', path: `/media/${id}/download-url`, schema: MediaDownloadResponseSchema });
}
