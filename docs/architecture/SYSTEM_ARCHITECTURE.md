# HUSHH System Architecture

## Status
Version 0.1 — foundation. All contracts live in `packages/contracts` as Zod schemas and TypeScript types.

## Components

| Component | Path | Responsibility |
|---|---|---|
| Mobile app | `apps/mobile` | Expo SDK 58 / RN 0.88 / Expo Router. Android-first, TypeScript strict. |
| API | `apps/api` | Node LTS 22, Fastify, REST + WebSocket, REST/OpenAPI. |
| Contracts | `packages/contracts` | Single source of truth for wire types, event types, call state machine, feature flags, crypto adapter boundary. |
| Crypto | `packages/crypto` | Device identity, attachment encryption, safety numbers, handshake signing. |
| Database | `packages/database` | Drizzle ORM schema, migrations, retention helpers. |
| Config | `packages/config` | Local-first feature flags. |
| Native Android | `apps/mobile/modules`, `apps/mobile/widgets` | Widgets, audio/record foreground service, notification action bridge. |

## Trust boundaries

1. **Client device** — plaintext audio exists only in memory and in a short-lived, app-private file. Private keys live in Android Keystore.
2. **Transport** — TLS for REST/WSS; DTLS-SRTP for call media.
3. **API** — sees metadata and opaque ciphertext only. It never receives decryptable keys, transcripts or audio.
4. **Object storage** — ciphertext blobs with short-lived presigned URLs.
5. **Push provider** — generic notification body only, opaque IDs.
6. **TURN** — relays encrypted packets; short-lived credentials; never terminates media.

## Non-negotiable invariants

- No plaintext audio at the API, in database records, in object storage, in logs, or in push payloads.
- No private key material in AsyncStorage, logs, or ordinary JSON files.
- No silent identity change. Any new fingerprint raises a `identity.changed` event and blocks trust until re-verified.
- No SFU/group media until a reviewed group E2EE design is enabled. `FEATURE_GROUP_CALLS` is `disabled`.
- No feature marked complete without tests.

## Development topology

```
pnpm dev:api       # Fastify on :3000
pnpm dev:mobile    # Expo dev client (not Expo Go)
pnpm db:migrate    # applies Drizzle migrations
```

## Offline model

Outgoing messages get a client UUID (`id`) and are written to an encrypted local outbox before any network call.
Delivery state progresses `queued → uploading → sent → delivered/read`. A local draft is never displayed as delivered.
Idempotency keys are the client-generated UUID and the object checksum.
