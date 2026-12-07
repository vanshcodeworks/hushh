# Implementation Status

Last updated: 2026-12-08

## Legend

- ✅ implemented and tested
- 🟡 implemented, not yet verified on device / partially verified
- 🔴 not implemented
- ⛔ blocked by credentials, infrastructure or a security decision

## Milestones

| # | Milestone | Status | Evidence |
|---|---|---|---|
| 0 | Repository and architecture | ✅ | pnpm monorepo, TypeScript strict, contracts + architecture docs, `render.yaml`, `codemagic.yaml`. Typecheck passes in contracts, crypto, database, api, mobile. |
| 1 | UI and mobile foundation | ✅ | 25 Expo Router screens under apps/mobile/app (the router root), 0 typecheck errors, xpo export produces a working Android bundle (2159 modules, 25 routes, 4.5 MB). |
| 2 | Backend and identity | 🟡 | Fastify API with 22 modules: auth (bcrypt + rotating refresh tokens + device sessions), users, devices + prekeys + revocation, contacts + requests + block + verify, calls + ring timeout, drops (idempotent), media (ciphertext only), capsules, wave, rooms, notifications, abuse, health. Integration tests green. |
| 3 | Security foundation | 🟡 | `packages/crypto` implemented on audited `@noble/*` primitives: device identity (X25519 + Ed25519 + signed prekeys + one-time prekeys), per-message XChaCha20-Poly1305 envelope with HKDF-wrapped content keys and AAD binding, safety numbers, Ed25519 call handshakes, TURN credential derivation. 20 crypto tests + 36 invariant tests pass. Threat model, crypto decision, key management, privacy model, security tests documented. Not independently audited. |
| 4 | Encrypted voice Drops | 🟡 | Cryptography, API (upload-url/complete/download-url, drops, receipts, reactions), outbox with retry and idempotency all implemented and tested server-side. Two physical devices not yet exercised. |
| 5 | Encrypted calls | 🟡 | WebRTC wrapper, call state machine (no reachable hang), signaling with participant authorization, ring-timeout job, call lifecycle tests pass. DTLS fingerprint binding implemented in the client; device verification pending. |
| 6 | Widgets | 🟡 | Widget layouts + app bridge being created in `apps/mobile/widgets`, `src/widgets/bridge.ts`, plus the Android Keystore native module. Deep-link actions only — the widget itself never decrypts. |
| 7 | Communication extensions | 🔴 | Walkie, Pings, Capsules scheduling, Wave, Voicemail: API endpoints exist for capsules/wave/voicemail; UI and delivery jobs not finished. |
| 8 | Rooms and multi-device | 🟡/⛔ | Room API + membership authorization implemented and tested. Group E2EE is **not** implemented: `FEATURE_GROUP_CALLS` stays `disabled`. Multi-device registration works, device pairing/verification UI pending. |
| 9 | Experimental features | 🔴 | Transcription, transcript search, smart playback, emergency ping — not implemented, flags conservative. |
| 10 | Deployment, QA and APK | 🟡 | `render.yaml` and `codemagic.yaml` written and structurally validated. `render login` and a Codemagic build are required manual steps; no build has run. |

## Test results

Total: **100 automated tests passing** (24 crypto + 15 API + 17 mobile + 3 database + 41 security invariants).

| Suite | Result |
|---|---|
| `packages/crypto` (vitest) | ✅ 24 passed (incl. the `createCryptoAdapter` factory the app consumes) |
| `apps/mobile` unit tests | ✅ 17 passed (call machine) |
| `apps/api` (vitest + PGlite, real Postgres) | ✅ 15 passed |
| `tests/security` (contract invariants) | ✅ 36 passed |
| `packages/database` schema test | ✅ |
| Typecheck: contracts / crypto / database / api / mobile | ✅ 0 errors |
| `pnpm test` (turbo) | ✅ all 5 packages pass |
| `expo export` (Android bundle) | ✅ succeeded: 2159 modules, 25 routes, 4.2 MB Hermes bundle |
| API `build` | ✅ `tsc -p apps/api` emits to `dist/` cleanly |
| `pnpm typecheck` (turbo, 6 packages) | ✅ 0 errors |
| Device testing (2 Android devices) | 🔴 not executed |
| Codemagic APK build | 🔴 not executed |
| Render deployment | 🔴 not executed |

## Blockers and required manual actions

1. **Postgres for real deployments** — set `DATABASE_URL`. Tests use in-process PGlite, so no blocker for CI.
2. **`render login`** then `render blueprints validate ./render.yaml` and `render blueprints launch ./render.yaml`. No paid plan may be chosen without approval (see `infra/render/README.md`).
3. **Codemagic** — app + environment groups + keystore. See `docs/release/CODEMAGIC_SETUP.md`.
4. **TURN provider** — required for calls across restrictive NATs. Render cannot host it.
5. **R2 credentials** — set `R2_*` for real deployments; otherwise the local media store is used, which does not survive a redeploy.
6. **FCM service account** — push delivery is a no-op without it; it never logs content.
7. **Two physical Android devices** — required for all call, widget and notification acceptance tests.

## Integrity rules currently enforced

- No plaintext audio at the API, in database records, object storage, logs or push payloads (enforced by a schema introspection test and contract invariants).
- Identity fingerprints are strict 64-hex values; tampered QR payloads are rejected and unknown keys are stripped.
- Group calls are disabled until a reviewed group E2EE design exists.
- No feature is described as complete without a test or a documented limitation.