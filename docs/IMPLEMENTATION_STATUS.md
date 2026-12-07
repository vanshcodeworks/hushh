# Implementation Status

Last updated: 2026-12-07 (initial foundation)

## Legend

- ✅ implemented and tested
- 🟡 implemented, not yet tested on device / partially verified
- 🔴 not implemented
- ⛔ blocked by credentials, infrastructure or a security decision

## Milestones

| # | Milestone | Status | Notes |
|---|---|---|---|
| 0 | Repository and architecture | 🟡 | Monorepo, contracts, docs published. Dependency install in progress. |
| 1 | UI and mobile foundation | 🔴 | Agents working on design system and routes. |
| 2 | Backend and identity | 🔴 | Agent working on Fastify/Drizzle. |
| 3 | Security foundation | 🔴 | Agent researching and implementing crypto adapter. |
| 4 | Encrypted voice Drops | 🔴 | Depends on milestones 2–3. |
| 5 | Encrypted calls | 🔴 | Call state machine and WebRTC agent in progress. |
| 6 | Widgets | 🔴 | Native/widget agent in progress. |
| 7 | Communication extensions | 🔴 | Not started. |
| 8 | Rooms and multi-device | 🔴 | Group calls remain disabled pending security review. |
| 9 | Experimental features | 🔴 | Not started. |
| 10 | Deployment, QA and APK | 🔴 | Codemagic YAML/test scaffolding in progress; no build has run. |

## Test results

| Suite | Result |
|---|---|
| Install | ❌ first attempt failed: incorrect Expo SDK 58 package versions; corrected and retried |
| Typecheck | not yet run |
| Unit tests | not yet run |
| Integration tests | not yet run |
| Security tests | not yet run |
| Device tests | not executed (no devices connected) |
| APK build | not attempted (no Codemagic credentials) |

## Blockers and required manual actions

1. `DATABASE_URL` — PostgreSQL is not running locally. Docker is installed; start a local Postgres
   container before running API integration tests.
2. `R2_*` — object storage credentials not provided. Dev adapter stores ciphertext locally;
   production must use R2 or equivalent.
3. `FCM_SERVICE_ACCOUNT` — push delivery requires a Firebase service account. Without it the API
   uses a no-op notifier and never logs message content.
4. TURN credentials — required for calls across restrictive NATs; external managed TURN needed.
5. Android signing keystore + Codemagic variables — required for a signed release APK.
6. Two physical Android devices — required for all call/widget/notification acceptance tests.

## Integrity rules being enforced

- No plaintext audio at the API, in database records, object storage, logs or push payloads.
- No private key material in logs or ordinary app storage.
- Feature flags default to conservative rollout states; group calls are disabled.
- Experimental and unverified features must be described honestly here and in `KNOWN_LIMITATIONS.md`.
