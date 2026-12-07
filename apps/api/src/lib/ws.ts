import { randomUUID } from 'node:crypto';
import type { RealtimeEvent } from '@hushh/contracts';
import { RealtimeEventSchema } from '@hushh/contracts';

export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readyState: number;
}

interface Connection {
  socket: SocketLike;
  userId: string;
  deviceId: string;
}

/**
 * Fan-out hub. Connections are keyed by user id; every active device of a user
 * receives the same event with the same eventId, so clients can dedupe.
 * In-memory only: presence is ephemeral and never carries message content.
 */
export class RealtimeHub {
  private readonly byUser = new Map<string, Set<Connection>>();
  private readonly acks = new Set<string>();

  register(connection: Connection): void {
    const set = this.byUser.get(connection.userId) ?? new Set<Connection>();
    set.add(connection);
    this.byUser.set(connection.userId, set);
  }

  unregister(connection: Connection): void {
    const set = this.byUser.get(connection.userId);
    if (!set) return;
    set.delete(connection);
    if (set.size === 0) this.byUser.delete(connection.userId);
  }

  isOnline(userId: string): boolean {
    return (this.byUser.get(userId)?.size ?? 0) > 0;
  }

  /** Build a fully-formed event envelope. Payloads are server-constructed and
   * validated by the contract schema at the transport boundary. */
  event(type: RealtimeEvent['type'], data: Record<string, unknown>): RealtimeEvent {
    return { ...data, type, eventId: randomUUID(), at: new Date().toISOString() } as RealtimeEvent;
  }

  /** Admit only events that satisfy the contract schema. */
  validate(payload: unknown): { ok: true; event: RealtimeEvent } | { ok: false } {
    const parsed = RealtimeEventSchema.safeParse(payload);
    return parsed.success ? { ok: true, event: parsed.data } : { ok: false };
  }

  deliver(userId: string, event: RealtimeEvent): number {
    const connections = this.byUser.get(userId);
    if (!connections || connections.size === 0) return 0;
    const payload = JSON.stringify(event);
    for (const connection of connections) {
      if (connection.socket.readyState === 1) connection.socket.send(payload);
    }
    return connections.size;
  }

  markAcked(eventId: string): void {
    this.acks.add(eventId);
    if (this.acks.size > 10_000) this.acks.clear();
  }

  seen(eventId: string): boolean {
    return this.acks.has(eventId);
  }

  connectionCount(): number {
    let total = 0;
    for (const set of this.byUser.values()) total += set.size;
    return total;
  }
}