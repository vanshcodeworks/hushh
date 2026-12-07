import { AppState, type AppStateStatus } from 'react-native';
import {
  ClientMessageSchema,
  RealtimeEventSchema,
  type ClientMessage,
  type RealtimeEvent,
} from '@hushh/contracts';
import { WS_URL } from './config';
import { clearTokens, getAccessToken, notifyAuthLost, subscribeTokens } from './token-store';

export type RealtimeStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'stopped';

type Listener = (event: RealtimeEvent) => void;
type StatusListener = (status: RealtimeStatus) => void;

const OPEN = 1;
const CONNECTING = 0;
const MAX_SEEN = 1_000;
const MAX_BACKOFF_MS = 8_000;
const INITIAL_BACKOFF_MS = 500;

class RealtimeClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();
  private seen = new Set<string>();
  private seenOrder: string[] = [];
  private backoff = INITIAL_BACKOFF_MS;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private intent: 'start' | 'stop' = 'stop';
  private status: RealtimeStatus = 'idle';
  private appState: AppStateStatus = (AppState.currentState as AppStateStatus | null) ?? 'active';
  private appStateSubscription: { remove: () => void } | null = null;
  private unsubscribeTokens: (() => void) | null = null;

  constructor() {
    this.unsubscribeTokens = subscribeTokens(() => {
      if (!getAccessToken()) this.stop();
    });
  }

  getStatus(): RealtimeStatus {
    return this.status;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  start(): void {
    this.intent = 'start';
    if (!this.appStateSubscription) {
      this.appStateSubscription = AppState.addEventListener('change', (next) => {
        const wasBackground = this.appState !== 'active';
        this.appState = next;
        if (next === 'active' && wasBackground && this.intent === 'start') this.reconnectNow();
        if (next !== 'active' && this.socket) this.closeSocket(false);
      });
    }
    if (!getAccessToken()) return;
    this.open();
  }

  stop(): void {
    this.intent = 'stop';
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.closeSocket(true);
    this.setStatus('stopped');
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
  }

  reconnectNow(): void {
    if (this.intent !== 'start') return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.closeSocket(false);
    this.backoff = INITIAL_BACKOFF_MS;
    this.open();
  }

  send(message: ClientMessage): void {
    const parsed = ClientMessageSchema.safeParse(message);
    if (!parsed.success) throw new Error('Invalid realtime client frame');
    if (this.socket?.readyState !== OPEN) throw new Error('Realtime connection is not open');
    this.socket.send(JSON.stringify(parsed.data));
  }

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) listener(next);
  }

  private closeSocket(clearRetry: boolean): void {
    if (clearRetry && this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState === OPEN || socket.readyState === CONNECTING) socket.close();
    }
  }

  private scheduleRetry(): void {
    if (this.intent !== 'start' || this.retry) return;
    const delay = Math.min(this.backoff, MAX_BACKOFF_MS);
    this.backoff = Math.min(MAX_BACKOFF_MS, Math.max(INITIAL_BACKOFF_MS, this.backoff * 2 + Math.round(Math.random() * 250)));
    this.retry = setTimeout(() => {
      this.retry = null;
      this.open();
    }, delay);
  }

  private open(): void {
    if (this.intent !== 'start') return;
    const token = getAccessToken();
    if (!token) return;
    if (this.socket && (this.socket.readyState === OPEN || this.socket.readyState === CONNECTING)) return;

    this.setStatus(this.backoff === INITIAL_BACKOFF_MS ? 'connecting' : 'reconnecting');
    let socket: WebSocket;
    try {
      socket = new WebSocket(WS_URL);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.backoff = INITIAL_BACKOFF_MS;
      this.setStatus('connected');
      socket.send(JSON.stringify(ClientMessageSchema.parse({ type: 'hello', accessToken: token })));
    };

    socket.onmessage = (event: { data: unknown }) => {
      if (this.socket !== socket || typeof event.data !== 'string') return;
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = RealtimeEventSchema.safeParse(raw);
      if (!parsed.success) return; // Unknown frames are rejected, not dispatched.
      const incoming = parsed.data;
      if (this.seen.has(incoming.eventId)) {
        this.ack(socket, incoming.eventId); // redelivery after reconnect
        return;
      }
      this.seen.add(incoming.eventId);
      this.seenOrder.push(incoming.eventId);
      while (this.seenOrder.length > MAX_SEEN) {
        const oldest = this.seenOrder.shift();
        if (oldest) this.seen.delete(oldest);
      }
      if (incoming.type === 'device.revoked') {
        void clearTokens().then(notifyAuthLost);
      }
      this.ack(socket, incoming.eventId);
      for (const listener of this.listeners) listener(incoming);
    };

    socket.onerror = () => {
      if (this.socket === socket) this.closeSocket(false);
    };

    socket.onclose = (event: { code: number }) => {
      if (this.socket === socket) this.socket = null;
      if (event.code === 4401) {
        void clearTokens().then(notifyAuthLost);
        this.stop();
        return;
      }
      this.setStatus('reconnecting');
      this.scheduleRetry();
    };
  }

  private ack(socket: WebSocket, eventId: string): void {
    if (socket.readyState !== OPEN) return;
    socket.send(JSON.stringify(ClientMessageSchema.parse({ type: 'ack', eventId })));
  }
}

export const realtime = new RealtimeClient();
