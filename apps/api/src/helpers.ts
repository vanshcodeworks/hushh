/** Route helpers shared by modules. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { devices } from '@hushh/database';
import { forbidden } from './lib/errors.js';

export async function activeDevice(request: FastifyRequest) {
  const rows = await request.server.db
    .select()
    .from(devices)
    .where(and(eq(devices.id, request.auth.deviceId), eq(devices.userId, request.auth.sub)))
    .limit(1);
  const device = rows[0];
  if (!device || device.revokedAt) throw forbidden('device has been revoked');
  return device;
}

/** True when the two users share an accepted contact relationship and neither has blocked. */
export async function areContacts(app: FastifyInstance, a: string, b: string): Promise<boolean> {
  const rows = await app.db
    .select()
    .from(app.schema.contacts)
    .where(
      and(eq(app.schema.contacts.ownerId, a), eq(app.schema.contacts.peerId, b)),
    )
    .limit(1);
  return rows.length > 0;
}

/** True when either side has blocked the other. */
export async function isBlocked(app: FastifyInstance, a: string, b: string): Promise<boolean> {
  const rows = await app.db
    .select()
    .from(app.schema.blockedUsers)
    .where(
      eq(app.schema.blockedUsers.ownerId, a),
    )
    .limit(100);
  return rows.some((row) => row.blockedId === b);
}