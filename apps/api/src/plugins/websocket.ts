import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { ClientMessageSchema } from '@hushh/contracts';
import type { RealtimeHub, SocketLike } from '../lib/ws.js';

type WebSocketHandle = {
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  on: (event: 'message' | 'close', listener: (payload?: unknown) => void) => void;
  readyState: number;
};

/**
 * WebSocket protocol: authenticate with { type: 'hello', accessToken } within
 * 5 seconds, then exchange validated frames. Sender identity is taken from the
 * authenticated session, never from the frame body.
 *
 * Frames are handled through a per-socket queue: hello verification is async
 * (DB lookup), and a fast client may send call.offer immediately after hello.
 * Processing strictly in arrival order guarantees the offer is only handled
 * once the connection is registered instead of racing auth and being closed.
 */
export function registerWebSocketProtocol(app: FastifyInstance, opts: { hub: RealtimeHub }): void {
  app.get('/v1/ws', { websocket: true }, (socket: WebSocketHandle, request: import('fastify').FastifyRequest) => {
    const asSocket: SocketLike = {
      send: (data: string) => socket.send(data),
      close: (code?: number, reason?: string) => socket.close(code, reason),
      readyState: 1,
    };
    let connection: { socket: SocketLike; userId: string; deviceId: string } | null = null;
    const authTimer = setTimeout(() => {
      if (!connection) asSocket.close(4401, 'authentication timeout');
    }, 5000);

    let queue: Promise<void> = Promise.resolve();
    socket.on('message', (raw: unknown) => {
      queue = queue
        .then(async () => {
          let text: string;
          try {
            text =
              typeof raw === 'string'
                ? raw
                : Buffer.isBuffer(raw)
                  ? raw.toString('utf8')
                  : raw instanceof ArrayBuffer
                    ? Buffer.from(raw).toString('utf8')
                    : Array.isArray(raw)
                      ? Buffer.concat(raw as Buffer[]).toString('utf8')
                      : Buffer.from(raw as Uint8Array).toString('utf8');
          } catch {
            return; // never let one bad frame take the process down
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            return;
          }
          const message = ClientMessageSchema.safeParse(parsed);
          if (!message.success) return;

          if (message.data.type === 'hello') {
            try {
              const decoded = app.jwt.verify<{ sub: string; deviceId: string }>(
                (message.data as { accessToken: string }).accessToken,
              );
              const device = await app.db
                .select()
                .from(app.schema.devices)
                .where(eq(app.schema.devices.id, decoded.deviceId))
                .limit(1);
              if (!device[0] || device[0].revokedAt) {
                asSocket.close(4401, 'device revoked or unknown');
                return;
              }
              connection = { socket: asSocket, userId: decoded.sub, deviceId: decoded.deviceId };
              opts.hub.register(connection);
              clearTimeout(authTimer);
              asSocket.send(
                JSON.stringify(opts.hub.event('hello.ack', { userId: decoded.sub, deviceId: decoded.deviceId })),
              );
            } catch {
              asSocket.close(4401, 'invalid token');
            }
            return;
          }

          if (!connection) {
            asSocket.close(4401, 'not authenticated');
            return;
          }

          if (message.data.type === 'ack') {
            opts.hub.markAcked(message.data.eventId);
            return;
          }

          if (
            message.data.type === 'call.offer' ||
            message.data.type === 'call.answer' ||
            message.data.type === 'call.ice_candidate'
          ) {
            try {
              await relay(app, opts.hub, connection, message.data);
            } catch {
              /* relay failures are dropped; the call state machine owns recovery */
            }
          }
        })
        .catch(() => {
          /* one bad frame must never take the process down */
        });
    });

    socket.on('close', () => {
      clearTimeout(authTimer);
      if (connection) opts.hub.unregister(connection);
    });
  });
}

/** Relay WebRTC signaling only between verified call participants. */
async function relay(
  app: FastifyInstance,
  hub: RealtimeHub,
  connection: { userId: string; deviceId: string },
  frame: { type: string; callId: string },
): Promise<void> {
  const call = await app.db.select().from(app.schema.calls).where(eq(app.schema.calls.id, frame.callId)).limit(1);
  const row = call[0];
  if (!row) return;
  if (row.calleeId !== connection.userId && row.callerId !== connection.userId) return;

  const type = frame.type === 'call.offer' ? 'call.offer' : frame.type === 'call.answer' ? 'call.answer' : 'call.ice_candidate';
  const { callId, ...rest } = frame as { callId: string } & Record<string, unknown>;
  const event = hub.event(type, { callId, from: connection.userId, ...rest });
  const peer = row.callerId === connection.userId ? row.calleeId : row.callerId;
  hub.deliver(peer, event);
}
