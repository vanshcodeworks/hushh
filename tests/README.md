# HUSHH QA test suites

Status: **scaffolding only. Nothing here has been executed.** No service, CI build or device run has
completed in this workspace.

These files live in `tests/`, which is **not** a pnpm workspace package (`pnpm-workspace.yaml` only
includes `apps/*` and `packages/*`). Consequences:

- The default `pnpm test` (Turbo) does **not** pick them up, so it remains green by default.
- Imports use relative source paths (e.g. `../../packages/contracts/src/notifications.js`) rather than
  `@hushh/contracts`, because the root package does not declare that workspace dependency.
- No `vitest.config.*` is added here on purpose. Vitest picks up `*.test.ts` by convention.

## Running

Root prerequisites (to be added by the orchestrator — not installed by this agent):

1. `vitest@^3.1.2` in the root `devDependencies` (the workspace packages already declare it).
2. A root script, e.g. `"test:qa": "vitest run tests"`.

Once those exist:

```sh
pnpm test:qa                         # offline security + skipped integration suites
pnpm exec vitest run tests/security  # offline invariants only
pnpm exec vitest run tests/integration # requires services, see below
```

With no root Vitest installation, a direct `pnpm exec vitest ...` from the root will not resolve.

## Offline suites (`tests/security/`)

These import the Zod contracts and assert security invariants that need no infrastructure:

- push payloads carry only generic text and opaque IDs;
- feature flag defaults keep group calls disabled and risky features non-`available`;
- call state transitions never jump from `ended` into an active state;
- QR invite payloads reject structural tampering (cryptographic authenticity is **not** proven by a schema);
- encrypted envelopes have no plaintext/transcript field;
- realtime signaling frames reject unknown types and carry no audio or key fields.

## Integration suites (`tests/integration/`)

Every suite is wrapped in `describe.skipIf(!process.env.DATABASE_URL)` so the default run stays green.
API suites additionally skip individual cases without `API_BASE_URL`. To execute them, start the
API and its dependencies first:

```sh
cp .env.example .env          # fill in DATABASE_URL, JWT secrets, etc.
pnpm db:migrate
pnpm dev:api                  # default http://localhost:3000
DATABASE_URL=... API_BASE_URL=http://localhost:3000 \
  pnpm exec vitest run tests/integration
```

`tests/integration/realtime.integration.test.ts` also needs a WebSocket endpoint; set `WS_URL`
(e.g. `ws://localhost:3000/v1/ws`).

These tests are scaffolds: they encode expected behavior from `docs/architecture/API_CONTRACTS.md`
and `docs/architecture/REALTIME_PROTOCOL.md`, but they have not been run against a live API. `it.todo`
entries mark checks that need storage-level access or a second authenticated device and are deliberately
not implemented yet.

## Device / E2E

See `docs/testing/TEST_PLAN.md`, `docs/testing/DEVICE_TESTING.md` and `apps/mobile/e2e/`.
Maestro flows are unverified and contain proposed test IDs that the mobile UI must implement.
