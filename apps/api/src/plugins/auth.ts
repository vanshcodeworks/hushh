import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from '../lib/errors.js';

export function registerAuthPlugin(app: FastifyInstance): void {
  app
    .decorate('authenticate', async (request: FastifyRequest) => {
      try {
        await request.jwtVerify();
      } catch (err) {
        const code = (err as { code?: string }).code ?? '';
        if (code === 'FAST_JWT_INVALID_TOKEN' || code === 'FAST_JWT_MISSING_TOKEN') {
          throw unauthorized('invalid or missing access token');
        }
        throw unauthorized();
      }

      const payload = (request.auth ?? request.user) as {
        sub?: string;
        deviceId?: string;
        sessionId?: string;
      } | undefined;
      if (!payload?.sub || !payload.deviceId || !payload.sessionId) {
        throw unauthorized('token is missing device binding');
      }

      const session = await app.db
        .select()
        .from(app.schema.deviceSessions)
        .where(eq(app.schema.deviceSessions.id, payload.sessionId))
        .limit(1);
      const row = session[0];
      if (!row) throw unauthorized('session no longer exists');
      if (row.revokedAt || row.expiresAt.getTime() < Date.now()) {
        throw unauthorized('session expired or revoked');
      }
      if (row.userId !== payload.sub) throw unauthorized('token subject mismatch');

      const device = await app.db
        .select()
        .from(app.schema.devices)
        .where(eq(app.schema.devices.id, payload.deviceId))
        .limit(1);
      if (!device[0]) throw forbidden('device was removed');
      if (device[0].revokedAt) throw forbidden('device was revoked');
    })
    .decorate('requireUser', async () => {
      /* all authenticated requests are user-scoped in this milestone */
    });
}