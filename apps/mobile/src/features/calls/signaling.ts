/**
 * WebSocket signaling client for `/v1/ws`.
 *
 * Wire types come from @hushh/contracts (RealtimeEvent / ClientMessage). The
 * server derives the sender identity from the authenticated socket; `from` is
 * included only because the contract's client frames require it.
 *
 * Security rule enforced here: SDP is only accepted from the verified contact
 * device fingerprint, and every offer/answer carries a signed handshake
 * embedded in an SDP attribute. A changed identity emits `identityMismatch`
 * and must end the call before any SDP is installed.
 */
import {
  ClientMessageSchema,
  RealtimeEventSchema,
  type ClientMessage,
  type EndReason,
  type RealtimeEvent,
} from '@hushh/contracts';
import type { CryptoAdapter } from '@hushh/contracts';
import { bytesToBase64 } from './webrtc';

const WS_PATH = '/v1/ws';
const AUTH_TIMEOUT_MS = 5_000;
const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000] as const;
const HANDSHAKE_ATTRIBUTE = 'hushh-handshake';

export type SignalingState = 'idle' | 'connecting' | 'authenticated' | 'reconnecting' | 'closed';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: { data?: string }) => void): void;
  removeEventListener(type: string, listener: (event: { data?: string }) => void): void;
}

export interface VerifiedIdentity {
  userId: string;
  deviceId: string;
  fingerprint: string;
}

export interface IdentityMismatchInfo {
  callId: string | null;
  expected: string;
  received: string;
  source: 'sdp' | 'event' | 'identity.changed';
}

export interface SignalingOptions {
  url?: string;
  accessToken: string;
  /** Must be sent in client frames; the server overrides it from the socket session. */
  localUserId: string;
  localDeviceId: string;
  crypto: Pick<CryptoAdapter, 'signCallHandshake' | 'verifyCallHandshake'>;
  requireHandshakeSignature?: boolean;
  socketFactory?: (url: string) => WebSocketLike;
  onEvent?: (event: RealtimeEvent) => void;
  onStateChange?: (state: SignalingState) => void;
  onIdentityMismatch?: (info: IdentityMismatchInfo) => void;
  onError?: (error: Error) => void;
  onCallEnd?: (callId: string, reason: EndReason) => Promise<void> | void;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i] ?? '=');
    const b = B64.indexOf(clean[i + 1] ?? '=');
    const c = B64.indexOf(clean[i + 2] ?? '=');
    const d = B64.indexOf(clean[i + 3] ?? '=');
    bytes.push(((a << 2) | (b >> 4)) & 0xff);
    if (c !== -1) bytes.push(((b << 4) | (c >> 2)) & 0xff);
    if (d !== -1) bytes.push(((c << 6) | d) & 0xff);
  }
  return new Uint8Array(bytes);
}

/** ASCII-only canonical payload; every field is base64/UUID/ASCII by contract. */
function handshakePayload(fields: Record<string, string>): Uint8Array {
  const keys = ['v', 'type', 'callId', 'from', 'deviceId', 'fingerprint', 'sdpFingerprint'];
  const text = keys.map((key) => `${key}=${fields[key] ?? ''}`).join('\n');
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

export function attachHandshakeSignature(sdp: string, signature: string): string {
  const line = `a=${HANDSHAKE_ATTRIBUTE}:${signature}`;
  const lines = sdp.split(/\r?\n/);
  const mediaIndex = lines.findIndex((l) => l.startsWith('m='));
  if (mediaIndex === -1) return `${sdp.trimEnd()}\r\n${line}\r\n`;
  lines.splice(mediaIndex, 0, line);
  return lines.join('\r\n');
}

export function extractHandshakeSignature(sdp: string): string | null {
  const prefix = `a=${HANDSHAKE_ATTRIBUTE}:`;
  const line = sdp.split(/\r?\n/).find((l) => l.startsWith(prefix));
  return line ? line.slice(prefix.length).trim() || null : null;
}

export function createEventId(): string {
  const cryptoObj = globalThis.crypto as { randomUUID?: () => string; getRandomValues?: <T extends ArrayBufferView>(arr: T) => T } | undefined;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoObj?.getRandomValues) cryptoObj.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function resolveUrl(url: string | undefined): string {
  const base = (url ?? process.env.EXPO_PUBLIC_WS_URL ?? 'ws://localhost:3000').replace(/\/+$/, '');
  return base.endsWith(WS_PATH) ? base : `${base}${WS_PATH}`;
}

export class SignalingClient {
  private readonly options: SignalingOptions;
  private readonly url: string;
  private readonly socketFactory: (url: string) => WebSocketLike;
  private socket: WebSocketLike | null = null;
  private state: SignalingState = 'idle';
  private verified: VerifiedIdentity | null = null;
  private activeCallId: string | null = null;
  private activePeerId: string | null = null;
  private identityChangeSeen = false;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  private readonly seenEvents = new Set<string>();
  private readonly unacked = new Map<string, ClientMessage>();
  private authPromise: Promise<void> | null = null;
  private authResolve: (() => void) | null = null;
  private authReject: ((error: Error) => void) | null = null;

  constructor(options: SignalingOptions) {
    this.options = options;
    this.url = resolveUrl(options.url);
    this.socketFactory =
      options.socketFactory ??
      ((url) => new WebSocket(url) as unknown as WebSocketLike);
  }

  getState(): SignalingState {
    return this.state;
  }

  setVerifiedPeer(peer: VerifiedIdentity | null): void {
    this.verified = peer ? { ...peer } : null;
    this.identityChangeSeen = false;
  }

  getVerifiedPeer(): VerifiedIdentity | null {
    return this.verified ? { ...this.verified } : null;
  }

  setActiveCall(callId: string, peerId: string): void {
    this.activeCallId = callId;
    this.activePeerId = peerId;
  }

  clearActiveCall(): void {
    this.activeCallId = null;
    this.activePeerId = null;
    this.identityChangeSeen = false;
  }

  async connect(): Promise<void> {
    if (this.state === 'authenticated') return;
    if (this.authPromise) return this.authPromise;
    this.intentionalClose = false;
    this.setState(this.retryCount > 0 ? 'reconnecting' : 'connecting');
    const socket = this.socketFactory(this.url);
    this.socket = socket;
    // Resolves when the server confirms auth (first valid frame, e.g.
    // hello.ack). Callers (sendOffer) must await this so frames are never
    // sent into a socket that is open but not yet authenticated.
    this.authPromise = new Promise<void>((resolve, reject) => {
      this.authResolve = resolve;
      this.authReject = reject;
    });

    socket.addEventListener('open', () => {
      this.sendRaw({ type: 'hello', accessToken: this.options.accessToken });
      this.authTimer = setTimeout(() => {
        if (this.state !== 'authenticated') {
          const error = new Error('Signaling authentication timed out after 5s');
          this.options.onError?.(error);
          this.rejectAuth(error);
          socket.close(4401, 'auth timeout');
        }
      }, AUTH_TIMEOUT_MS);
    });

    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      this.handleFrame(event.data);
    });

    socket.addEventListener('error', () => {
      this.options.onError?.(new Error('Signaling socket error'));
    });

    socket.addEventListener('close', () => {
      this.clearAuthTimer();
      if (this.socket === socket) this.socket = null;
      if (this.intentionalClose) {
        this.rejectAuth(new Error('Signaling socket closed'));
        this.setState('closed');
        return;
      }
      this.rejectAuth(new Error('Signaling socket closed'));
      this.scheduleReconnect();
    });

    return this.authPromise;
  }

  private resolveAuth(): void {
    const resolve = this.authResolve;
    this.authResolve = null;
    this.authReject = null;
    this.authPromise = null;
    resolve?.();
  }

  private rejectAuth(error: Error): void {
    const reject = this.authReject;
    this.authResolve = null;
    this.authReject = null;
    this.authPromise = null;
    reject?.(error);
  }

  /** Call end is a REST operation; ClientMessageSchema has no call.end frame. */
  async endCall(callId: string, reason: EndReason): Promise<void> {
    await this.options.onCallEnd?.(callId, reason);
    this.clearActiveCall();
  }

  async sendOffer(callId: string, sdp: string, fingerprint: string): Promise<string> {
    return this.sendSdp('call.offer', callId, sdp, fingerprint);
  }

  async sendAnswer(callId: string, sdp: string, fingerprint: string): Promise<string> {
    return this.sendSdp('call.answer', callId, sdp, fingerprint);
  }

  async sendCandidate(
    callId: string,
    candidate: string,
    sdpMid: string | null,
    sdpMLineIndex: number | null,
  ): Promise<string> {
    const eventId = createEventId();
    const message: ClientMessage = {
      type: 'call.ice_candidate',
      eventId,
      callId,
      candidate,
      sdpMid,
      sdpMLineIndex,
    };
    this.sendMessage(message);
    return eventId;
  }

  private async sendSdp(
    type: 'call.offer' | 'call.answer',
    callId: string,
    sdp: string,
    fingerprint: string,
  ): Promise<string> {
    const eventId = createEventId();
    const payload = handshakePayload({
      v: '1',
      type,
      callId,
      deviceId: this.options.localDeviceId,
      fingerprint,
      sdpFingerprint: fingerprint,
    });
    const signature = await this.options.crypto.signCallHandshake(this.options.localDeviceId, payload);
    const message: ClientMessage = {
      type,
      eventId,
      callId,
      sdp: attachHandshakeSignature(sdp, bytesToBase64(signature)),
      fingerprint,
    };
    this.sendMessage(message);
    return eventId;
  }

  private sendMessage(message: ClientMessage): void {
    // Every outbound frame is contract-validated before it touches the socket.
    const parsed = ClientMessageSchema.safeParse(message);
    if (!parsed.success) {
      this.options.onError?.(new Error(`Invalid outbound signaling frame: ${parsed.error.message}`));
      return;
    }
    const clean = parsed.data;
    this.sendRaw(clean);
    if (clean.type !== 'hello' && clean.type !== 'ack' && clean.eventId) {
      this.unacked.set(clean.eventId, clean);
    }
  }

  private sendRaw(message: ClientMessage): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) {
      this.options.onError?.(new Error('Signaling socket is not open'));
      return;
    }
    socket.send(JSON.stringify(message));
  }

  private handleFrame(raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      this.options.onError?.(new Error('Malformed signaling JSON'));
      return;
    }
    const parsed = RealtimeEventSchema.safeParse(json);
    if (!parsed.success) {
      // Unknown or malformed frames are rejected, never forwarded to the app.
      return;
    }
    const event = parsed.data;
    if (this.seenEvents.has(event.eventId)) return;
    this.seenEvents.add(event.eventId);
    if (this.seenEvents.size > 1_000) {
      const oldest = this.seenEvents.values().next().value;
      if (oldest) this.seenEvents.delete(oldest);
    }
    this.ack(event.eventId);

    if (this.state !== 'authenticated') {
      this.clearAuthTimer();
      this.setState('authenticated');
      this.retryCount = 0;
      this.resolveAuth();
      this.replayUnacked();
    }

    void this.trustEvent(event).then((trusted) => {
      if (trusted) this.options.onEvent?.(event);
    });
  }

  /** Validate identity before any SDP/ICE is handed to WebRTC. */
  private async trustEvent(event: RealtimeEvent): Promise<boolean> {
    if (event.type === 'identity.changed') {
      if (
        this.activePeerId === event.from ||
        (this.verified && this.verified.userId === event.from && this.verified.deviceId === event.deviceId)
      ) {
        this.identityChangeSeen = true;
        this.reportMismatch(
          event.newFingerprint,
          'identity.changed',
        );
        return false;
      }
      return false;
    }

    if (!this.isActiveCallEvent(event)) return false;

    const fingerprint = callFingerprint(event);
    const sdp = callSdp(event);
    if (fingerprint || sdp) {
      if (!this.verified || this.identityChangeSeen) {
        if (fingerprint) this.reportMismatch(fingerprint, 'event');
        return false;
      }
      if (fingerprint && fingerprint !== this.verified.fingerprint) {
        this.reportMismatch(fingerprint, 'event');
        return false;
      }
      if (sdp && (event.type === 'call.offer' || event.type === 'call.answer')) {
        if (!(await this.verifySignature(event, sdp))) return false;
      }
    }
    return true;
  }

  private async verifySignature(
    event: Extract<RealtimeEvent, { type: 'call.offer' | 'call.answer' }>,
    sdp: string,
  ): Promise<boolean> {
    const signature = extractHandshakeSignature(sdp);
    if (!signature) {
      if (this.options.requireHandshakeSignature === false) return true;
      this.reportMismatch('missing signature', 'sdp');
      return false;
    }
    const payload = handshakePayload({
      v: '1',
      type: event.type,
      callId: event.callId,
      from: event.from,
      deviceId: this.verified?.deviceId ?? '',
      fingerprint: event.fingerprint,
      sdpFingerprint: event.fingerprint,
    });
    try {
      const valid = await this.options.crypto.verifyCallHandshake(
        this.verified?.deviceId ?? '',
        payload,
        base64ToBytes(signature),
      );
      if (!valid) {
        this.reportMismatch('invalid signature', 'sdp');
        return false;
      }
      return true;
    } catch {
      this.reportMismatch('signature verification failed', 'sdp');
      return false;
    }
  }

  private isActiveCallEvent(event: RealtimeEvent): boolean {
    if (!('callId' in event)) return false;
    if (!this.activeCallId || event.callId !== this.activeCallId) return false;
    if ('from' in event && typeof event.from === 'string' && this.activePeerId) {
      return event.from === this.activePeerId;
    }
    return true;
  }

  private reportMismatch(received: string, source: IdentityMismatchInfo['source']): void {
    this.options.onIdentityMismatch?.({
      callId: this.activeCallId,
      expected: this.verified?.fingerprint ?? 'no verified identity',
      received,
      source,
    });
  }

  private ack(eventId: string): void {
    this.sendRaw({ type: 'ack', eventId });
  }

  private replayUnacked(): void {
    for (const message of this.unacked.values()) this.sendRaw(message);
  }

  private scheduleReconnect(): void {
    this.clearAuthTimer();
    const index = Math.min(this.retryCount, BACKOFF_MS.length - 1);
    const base = BACKOFF_MS[index] ?? 8_000;
    const jitter = Math.random() * base * 0.25;
    this.retryCount += 1;
    this.setState('reconnecting');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect().catch(() => undefined);
    }, base + jitter);
  }

  private clearAuthTimer(): void {
    if (this.authTimer) {
      clearTimeout(this.authTimer);
      this.authTimer = null;
    }
  }

  private setState(next: SignalingState): void {
    if (this.state === next) return;
    this.state = next;
    this.options.onStateChange?.(next);
  }

  close(): void {
    this.intentionalClose = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.clearAuthTimer();
    this.rejectAuth(new Error('Signaling socket closed'));
    this.socket?.close(1000, 'client closed');
    this.socket = null;
    this.setState('closed');
    this.seenEvents.clear();
    this.unacked.clear();
  }
}

function callSdp(event: RealtimeEvent): string | null {
  if (event.type === 'call.offer' || event.type === 'call.answer') return event.sdp;
  return null;
}

function callFingerprint(event: RealtimeEvent): string | null {
  switch (event.type) {
    case 'call.incoming':
      return event.callerFingerprint;
    case 'call.accepted':
    case 'call.offer':
    case 'call.answer':
      return event.fingerprint;
    default:
      return null;
  }
}
