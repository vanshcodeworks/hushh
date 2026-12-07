import { z } from 'zod';
import {
  CallAnswerRequestSchema,
  CallEndRequestSchema,
  CallSchema,
  StartCallRequestSchema,
  type Call,
  type CallAnswerRequest,
  type CallEndRequest,
  type StartCallRequest,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

export async function startCall(request: StartCallRequest): Promise<Call> {
  const body = StartCallRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/calls', body, schema: CallSchema });
}

export async function acceptCall(id: string, request: CallAnswerRequest = {}): Promise<Call> {
  const body = CallAnswerRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: `/calls/${id}/accept`, body, schema: CallSchema });
}

export async function rejectCall(id: string, reason: CallEndRequest['reason'] = 'rejected'): Promise<Call> {
  const body = CallEndRequestSchema.parse({ reason });
  return apiRequest({ method: 'POST', path: `/calls/${id}/reject`, body, schema: CallSchema });
}

export async function endCall(id: string, reason: CallEndRequest['reason'] = 'normal'): Promise<Call> {
  const body = CallEndRequestSchema.parse({ reason });
  return apiRequest({ method: 'POST', path: `/calls/${id}/end`, body, schema: CallSchema });
}

export async function callHistory(): Promise<Call[]> {
  return apiRequest({ method: 'GET', path: '/calls/history', schema: z.array(CallSchema) });
}
