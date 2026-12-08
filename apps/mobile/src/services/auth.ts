import {
  AuthResponseSchema,
  LoginRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  TokenPairSchema,
  UpdateUserRequestSchema,
  UserSelfSchema,
  VerifyRequestSchema,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
  type TokenPair,
  type UpdateUserRequest,
  type UserSelf,
} from '@hushh/contracts';
import { z } from 'zod';
import { apiRequest } from './api-client';
import { clearTokens, setTokens } from './token-store';

export async function register(request: RegisterRequest): Promise<AuthResponse> {
  const payload = RegisterRequestSchema.parse(request);
  const result = await apiRequest({ method: 'POST', path: '/auth/register', body: payload, schema: AuthResponseSchema, auth: false });
  await setTokens(result);
  return result;
}

export async function login(request: LoginRequest): Promise<AuthResponse> {
  const payload = LoginRequestSchema.parse(request);
  const result = await apiRequest({ method: 'POST', path: '/auth/login', body: payload, schema: AuthResponseSchema, auth: false });
  await setTokens(result);
  return result;
}

export async function logout(): Promise<void> {
  try {
    await apiRequest({ method: 'POST', path: '/auth/logout' });
  } finally {
    await clearTokens();
  }
}

export async function refresh(refreshToken: string): Promise<TokenPair> {
  const body = RefreshRequestSchema.parse({ refreshToken });
  const result = await apiRequest({ method: 'POST', path: '/auth/refresh', body, schema: TokenPairSchema, auth: false });
  await setTokens(result);
  return result;
}

export async function verify(code: string): Promise<{ verified: true }> {
  const body = VerifyRequestSchema.parse({ code });
  return apiRequest({
    method: 'POST',
    path: '/auth/verify',
    body,
    schema: z.object({ verified: z.literal(true) }),
  });
}

export async function getMe(): Promise<UserSelf> {
  return apiRequest({ method: 'GET', path: '/users/me', schema: UserSelfSchema });
}

export async function updateMe(update: UpdateUserRequest): Promise<UserSelf> {
  const body = UpdateUserRequestSchema.parse(update);
  return apiRequest({ method: 'PATCH', path: '/users/me', body, schema: UserSelfSchema });
}

export async function deleteMe(confirmation: string): Promise<void> {
  // The API requires this exact phrase (DeleteAccountSchema in users.ts).
  if (confirmation !== 'DELETE_ACCOUNT') throw new Error('Type DELETE_ACCOUNT to confirm account deletion');
  await apiRequest({ method: 'DELETE', path: '/users/me', body: { confirmation } });
  await clearTokens();
}
