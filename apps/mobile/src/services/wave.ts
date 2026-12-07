import { z } from 'zod';
import {
  CreateWaveRequestSchema,
  WaveReactionRequestSchema,
  WaveSchema,
  type CreateWaveRequest,
  type Wave,
  type WaveReactionRequest,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

export async function listWaves(): Promise<Wave[]> {
  return apiRequest({ method: 'GET', path: '/wave', schema: z.array(WaveSchema) });
}

export async function createWave(request: CreateWaveRequest): Promise<Wave> {
  const body = CreateWaveRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/wave', body, schema: WaveSchema });
}

export async function reactToWave(id: string, request: WaveReactionRequest): Promise<Wave> {
  const body = WaveReactionRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: `/wave/${id}/react`, body, schema: WaveSchema });
}

export async function deleteWave(id: string): Promise<void> {
  await apiRequest({ method: 'DELETE', path: `/wave/${id}` });
}
