# HUSHH Test Plan

**Status: DRAFT — no test suite, CI build or device session has been executed yet.** This document
describes intended coverage, not results.

## Sources and caveats

- Requirement source of truth for wire types: `packages/contracts/src/*.ts` (Zod schemas).
- Behavior sources: `docs/architecture/SYSTEM_ARCHITECTURE.md`, `API_CONTRACTS.md`,
  `REALTIME_PROTOCOL.md`, `DATABASE_SCHEMA.md`, `ANDROID_NATIVE_ARCHITECTURE.md`.
- The written brief is **not present in this repository**. The §16 traceability below maps the test
  areas named by the orchestrator (unit, integration, security, mobile, two-device matrix) to the
  product areas documented here. Scenario wording must be reconciled with the actual brief §16 by
  the orchestrator before sign-off.
- `docs/IMPLEMENTATION_STATUS.md` does not exist in this checkout. Many modules declared in
  `package.json` have no source files yet; coverage claims are therefore impossible.

## Traceability to brief §16 (best effort)

| §16 area | Requirement theme | Intended coverage | Command | Status |
|---|---|---|---|---|
| §16 unit | Contract and adapter unit tests | Existing per-package `test` scripts (`apps/api`, `apps/mobile`, `packages/crypto`, `packages/database`, `packages/contracts`) | `pnpm test` | Not executed |
| §16 integration | REST, WebSocket and DB behavior | `tests/integration/*` scaffolds, gated by `DATABASE_URL` / `API_BASE_URL` / `WS_URL` | `pnpm exec vitest run tests/integration` | Scaffolded, not executed |
| §16 security | No plaintext at API, DB, storage, logs or push; identity and flag safety | `tests/security/*` offline schema invariants | `pnpm exec vitest run tests/security` | Scaffolded, not executed |
| §16 mobile | Onboarding, registration, Drop send/play, QR contact, incoming call, widget | Maestro flows in `apps/mobile/e2e/` | `maestro test apps/mobile/e2e/<flow>.yaml` | Authored, not executed |
| §16 device matrix | 14 two-device scenarios on physical Android devices | `docs/testing/DEVICE_TESTING.md` D01–D14 | Manual + ad hoc logs | Not executed |

## Test layers

### Unit

Run through Turbo (`pnpm test`). Packages declare their own runner: Vitest in API, mobile, crypto
and database; Node's built-in test runner in contracts. Keep fast, infrastructure-free assertions
here. Note: `packages/contracts` currently has no `src/**/*.test.ts` files, so that script may fail
until the owning agent adds them.

### Integration

`tests/integration/` contains config-free Vitest files. All infrastructure-dependent suites use
`describe.skipIf(!process.env.DATABASE_URL)`, so the default run stays green. API cases additionally
skip without `API_BASE_URL`; WebSocket cases skip without `WS_URL`. See `tests/README.md` for the
service setup. These tests encode expectations from `API_CONTRACTS.md` and `REALTIME_PROTOCOL.md`
but have never been run against a live API.

### Security

`tests/security/` runs offline against the contracts. Asserted invariants:

- Push payloads contain only `title`, `body` and `data.{kind,opaqueId}`; injected transcripts,
  names, audio or keys are stripped, and non-generic bodies are rejected.
- `FEATURE_GROUP_CALLS` defaults to `disabled`; risky features default to `beta`/`experimental`.
- Call state machine cannot jump from `ended` into an active state; `identity_mismatch`, `revoked`
  and `timeout` are explicit end reasons.
- QR payloads reject structural tampering. **Known gap:** a schema does not prove authenticity;
  fingerprint binding/signature verification is a `it.todo` for the crypto layer.
- Encrypted envelopes have no plaintext field and reject unsupported versions/algorithms.
- Realtime frames reject unknown types and strip injected audio/key fields.

Policy gaps deliberately left as `it.todo` rather than asserted as passing: no-silent-promotion for
remote feature flags, WebSocket 4401 timeout and eventId replay, receipt dedupe, revoked-device 401.

### Mobile (Maestro)

Seven flows are scaffolded in `apps/mobile/e2e/`: `onboarding`, `registration`, `send-drop`,
`play-drop`, `qr-contact`, `incoming-call-notification`, `widget-add-play-reply`. Each file documents
its prerequisites and proposed test IDs. They are **not** passing tests: the mobile UI must expose the
listed `testID`s first, and no development build has succeeded. Maestro cannot read Android system
notifications directly; the incoming-call flow asserts the in-app full-screen intent and requires a
manually triggered call from the second device.

### Two-device matrix

See `docs/testing/DEVICE_TESTING.md` for the 14 required physical-device scenarios, each with an
explicit "Not yet executed" status. Two devices are required because identity verification, call
signaling, receipts, push delivery and device revocation cannot be validated on one device.

## Exit criteria (all currently unmet)

1. `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck` and `pnpm test` succeed in CI.
2. Offline security suites pass with zero failures and no `it.only`/skipped regression.
3. Integration suites pass against a migrated database with real secrets injected via env vars.
4. All seven Maestro flows pass on a development build.
5. All 14 two-device scenarios have recorded evidence (logs/screenshots) and no open high-severity
   finding; in particular: no plaintext audio at API/DB/storage/push, no silent identity change,
   group calls still disabled, revoked devices get 401 on the next request.

## Execution log

| Date | Layer | Command / build | Result | Evidence |
|---|---|---|---|---|
| — | — | — | Not executed | — |

No rows are pre-filled: there are no passing runs to report.
