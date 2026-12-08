import * as Network from 'expo-network';
import { z } from 'zod';
import { ApiErrorSchema, RefreshRequestSchema, TokenPairSchema, type TokenPair } from '@hushh/contracts';
import { API_BASE_URL, REQUEST_TIMEOUT_MS } from './config';
import { clearTokens, getAccessToken, getRefreshToken, notifyAuthLost, setTokens } from './token-store';
import { uuid } from './uuid';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string;
  readonly details?: unknown;

  constructor(message: string, options: { code: string; status: number; requestId: string; details?: unknown }) {
    super(message);
    this.name = 'ApiClientError';
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

export class ApiOfflineError extends ApiClientError {
  constructor(requestId: string) {
    super('You are offline. The request was not sent.', { code: 'OFFLINE', status: 0, requestId });
    this.name = 'ApiOfflineError';
  }
}

export class ApiValidationError extends ApiClientError {
  constructor(requestId: string, issue: string) {
    super(`Unexpected server response: ${issue}`, { code: 'INVALID_RESPONSE', status: 200, requestId });
    this.name = 'ApiValidationError';
  }
}

export type QueryValue = string | number | boolean | undefined | null;

export interface RequestOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  path: string;
  body?: unknown;
  query?: Record<string, QueryValue>;
  auth?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

type TypedRequestOptions<S extends z.ZodTypeAny> = RequestOptions & { schema: S };
type UntypedRequestOptions = RequestOptions & { schema?: undefined };

let cachedNetwork: { at: number; online: boolean } | null = null;

export async function isOnline(): Promise<boolean> {
  const now = Date.now();
  if (cachedNetwork && now - cachedNetwork.at < 2_000) return cachedNetwork.online;
  try {
    const state = await Network.getNetworkStateAsync();
    const online = state.isConnected === true && state.isInternetReachable !== false;
    cachedNetwork = { at: now, online };
    return online;
  } catch {
    cachedNetwork = { at: now, online: false };
    return false;
  }
}

export function invalidateNetworkCache(): void {
  cachedNetwork = null;
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(`/v1${path.startsWith('/') ? path : `/${path}`}`, API_BASE_URL);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function parseApiError(response: Response, requestId: string): Promise<ApiClientError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Keep the HTTP status; the body is not required to be JSON.
  }
  const parsed = ApiErrorSchema.safeParse(payload);
  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    return new ApiClientError(message, { code, status: response.status, requestId: parsed.data.error.requestId || requestId, details });
  }
  return new ApiClientError(`Request failed (${response.status})`, { code: 'HTTP_ERROR', status: response.status, requestId });
}

async function performRequest(options: RequestOptions, requestId: string, token: string | null): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const onExternalAbort = (): void => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Request-Id': requestId,
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`;

  try {
    return await fetch(buildUrl(options.path, options.query), {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted && !options.signal?.aborted) {
      throw new ApiClientError('The request timed out.', { code: 'TIMEOUT', status: 0, requestId });
    }
    throw new ApiClientError('Could not reach the server.', { code: 'NETWORK', status: 0, requestId, details: String(error) });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) return false;
      const requestId = uuid();
      const response = await performRequest(
        { method: 'POST', path: '/auth/refresh', body: { refreshToken } satisfies z.infer<typeof RefreshRequestSchema>, auth: false },
        requestId,
        null,
      );
      if (!response.ok) return false;
      const json: unknown = await response.json();
      const parsed = TokenPairSchema.safeParse(json);
      if (!parsed.success) return false;
      await setTokens(parsed.data as TokenPair);
      return true;
    } catch {
      return false;
    }
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function handleUnauthorized(): Promise<void> {
  const refreshed = await refreshTokens();
  if (!refreshed) {
    await clearTokens();
    notifyAuthLost();
  }
}

async function requestInternal(options: RequestOptions, requestId: string): Promise<{ status: number; json: unknown; requestId: string }> {
  if (!(await isOnline()) && options.auth !== false) throw new ApiOfflineError(requestId);

  let response = await performRequest(options, requestId, getAccessToken());
  if (response.status === 401 && options.auth !== false && options.path !== '/auth/refresh') {
    await handleUnauthorized();
    // A revoked device must never be silently re-authenticated.
    if (!getAccessToken()) throw new ApiClientError('Session expired. Please sign in again.', { code: 'UNAUTHORIZED', status: 401, requestId });
    response = await performRequest(options, requestId, getAccessToken());
  }

  const echoed = response.headers.get('X-Request-Id');
  const finalRequestId = echoed && echoed.length > 0 ? echoed : requestId;
  if (!response.ok) throw await parseApiError(response, finalRequestId);
  if (response.status === 204) return { status: 204, json: undefined, requestId: finalRequestId };

  const text = await response.text();
  let json: unknown = undefined;
  if (text.length > 0) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiClientError('Server returned malformed JSON.', { code: 'INVALID_RESPONSE', status: response.status, requestId: finalRequestId });
    }
  }
  return { status: response.status, json, requestId: finalRequestId };
}

/** Typed, validated REST call. Throws ApiClientError / ApiOfflineError / ApiValidationError. */
export async function apiRequest<S extends z.ZodTypeAny>(options: TypedRequestOptions<S>): Promise<z.infer<S>>;
export async function apiRequest(options: UntypedRequestOptions): Promise<void>;
export async function apiRequest(options: RequestOptions): Promise<unknown> {
  const requestId = uuid();
  const result = await requestInternal(options, requestId);
  const schema = (options as { schema?: z.ZodTypeAny }).schema;
  if (!schema) return undefined;
  const parsed = schema.safeParse(result.json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message ?? 'schema mismatch';
    throw new ApiValidationError(result.requestId, issue);
  }
  return parsed.data;
}

/**
 * Short, human, UI-safe error lines. Raw exception/server text never reaches
 * the UI: network failures read as offline, validation dumps and long
 * messages collapse to one line. Details stay in logs/console.
 */
export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Couldn't do that. Try again.";
  const message = error.message ?? '';
  const lower = message.toLowerCase();
  if (
    lower.includes('network request failed') ||
    lower.includes('network error') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkinformation') ||
    lower.includes('no connection')
  ) {
    return "You're offline. Try again when you're back.";
  }
  if (error.name === 'ZodError' || lower.includes('invalid_type') || lower.includes('invalid input')) {
    return "That didn't look right. Try again.";
  }
  if (message.length === 0 || message.length > 120 || message.startsWith('[')) {
    return "Couldn't do that. Try again.";
  }
  return message;
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiClientError ? error.code : undefined;
}
