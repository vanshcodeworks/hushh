import { z } from 'zod';
import {
  CapsuleSchema,
  CreateCapsuleRequestSchema,
  UpdateCapsuleRequestSchema,
  type Capsule,
  type CreateCapsuleRequest,
  type UpdateCapsuleRequest,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

export async function listCapsules(): Promise<Capsule[]> {
  return apiRequest({ method: 'GET', path: '/capsules', schema: z.array(CapsuleSchema) });
}

export async function createCapsule(request: CreateCapsuleRequest): Promise<Capsule> {
  const body = CreateCapsuleRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/capsules', body, schema: CapsuleSchema });
}

export async function updateCapsule(id: string, update: UpdateCapsuleRequest): Promise<Capsule> {
  const body = UpdateCapsuleRequestSchema.parse(update);
  return apiRequest({ method: 'PATCH', path: `/capsules/${id}`, body, schema: CapsuleSchema });
}

export async function deleteCapsule(id: string): Promise<void> {
  await apiRequest({ method: 'DELETE', path: `/capsules/${id}` });
}
