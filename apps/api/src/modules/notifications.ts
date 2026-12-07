import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { RegisterPushDeviceRequestSchema, PushPayloadSchema } from '@hushh/contracts';
import { notificationDevices } from '@hushh/database';
import { z } from 'zod';

const UuidParams = z.object({ id: z.string().uuid() });

export function registerNotifications(app: FastifyInstance): void {
  app.post('/v1/notifications/devices', { preHandler: [app.authenticate] }, async (request) => {
    const body = RegisterPushDeviceRequestSchema.parse(request.body);
    // The token is a device push token, never message content.
    await app.db
      .insert(notificationDevices)
      .values({ userId: request.auth.sub, deviceId: body.deviceId, token: body.token, platform: body.platform })
      .onConflictDoNothing();
    return { registered: true };
  });

  app.delete(
    '/v1/notifications/devices/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = request.params as { id: string };
      await app.db
        .delete(notificationDevices)
        .where(eq(notificationDevices.id, params.id));
      reply.status(204);
      return undefined;
    },
  );
}

/** Notify every registered device of a user with a generic, content-free payload. */
export async function notifyUser(
  app: FastifyInstance,
  userId: string,
  body: 'You have a new private Drop.' | 'You have a new private Ping.' | 'You have an incoming call.' | 'A Capsule was delivered.' | 'You have a new Wave.',
  kind: 'drop' | 'ping' | 'call' | 'capsule' | 'wave',
  opaqueId: string,
): Promise<void> {
  const payload = PushPayloadSchema.parse({ title: 'HUSHH', body, data: { kind, opaqueId } });
  const devices = await app.db.select().from(notificationDevices).where(eq(notificationDevices.userId, userId));
  for (const device of devices) {
    try {
      await app.push.send({ token: device.token }, payload);
    } catch {
      // A failed push is never fatal and never carries message content.
    }
  }
}