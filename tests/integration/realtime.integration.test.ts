import { describe, expect, it } from 'vitest';

const describeDb = describe.skipIf(!process.env.DATABASE_URL);
const itWs = it.skipIf(!process.env.WS_URL);

const wsUrl = process.env.WS_URL ?? 'ws://127.0.0.1:3000/v1/ws';

describeDb('Realtime integration (requires DATABASE_URL)', () => {
  itWs('closes with 4401 when hello is not received within five seconds', async () => {
    const socket = new WebSocket(wsUrl);
    const code = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket did not close in time')), 8000);
      socket.onclose = (event) => {
        clearTimeout(timer);
        resolve(event.code);
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error('socket error before auth timeout'));
      };
    });
    expect(code).toBe(4401);
  });

  // Needs an authenticated socket, a second device and the server's event store.
  it.todo('assert events are deduplicated by eventId and replayed after reconnect');
  it.todo('assert call offers from a non-participant are rejected');
});
