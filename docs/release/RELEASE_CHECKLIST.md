# Release checklist

> **Honest status: nothing has been released.** No build has run, no APK has been produced,
> no Render service has been deployed, and no credential has been provisioned. Every item
> below is either `TODO`, `BLOCKED`, or explicitly marked as unverified. Do not tick a box
> that has not actually happened.

Files this checklist covers:

| File | Owner area | Status |
|---|---|---|
| `render.yaml` | Render Blueprint for the API | Draft; **not validated with `render blueprints validate`, never launched** |
| `infra/render/README.md` | Deployment assets doc | Written; describes a deployment that has not happened |
| `codemagic.yaml` | Codemagic build config | Draft; **never parsed by Codemagic, no build executed** |
| `docs/release/RENDER_DEPLOYMENT.md` | Render runbook | Written; every command in it is unverified |
| `docs/release/CODEMAGIC_SETUP.md` | CI setup | Written; the app is not created in Codemagic |
| `docs/release/APK_INSTALLATION.md` | Tester instructions | Written; no APK exists |

---

## A. Local quality gates (re-run before any release)

| # | Check | Result |
|---|---|---|
| A1 | `pnpm install --frozen-lockfile` at repo root | PASS on this machine (pnpm 11.6.0, Node 22.23.5) — but CI has never run it |
| A2 | `pnpm lint` | NOT RUN for release purposes |
| A3 | `pnpm typecheck` | NOT RUN for release purposes |
| A4 | `pnpm test` (workspace packages) | NOT RUN for release purposes |
| A5 | `pnpm build` | NOT RUN for release purposes |
| A6 | `tests/` (integration + security suites) | NOT RUN — not a pnpm workspace package and needs PostgreSQL |
| A7 | YAML syntax of `render.yaml` / `codemagic.yaml` | PASS — verified with the repo's own prettier (syntax only; schema validation has not run) |

Update this table only with results you actually observed.

## B. Render / API

| # | Step | Notes |
|---|---|---|
| B1 | `render login` | TODO — do not run in CI |
| B2 | `render blueprints validate ./render.yaml` | TODO — the only real validation of the Blueprint; idempotent, creates nothing |
| B3 | Fill in the `hushh-secrets` environment group (`R2_*`, `FCM_SERVICE_ACCOUNT`, `TURN_*`) | TODO — values never belong in Git |
| B4 | `render blueprints launch ./render.yaml` | TODO — creates the web service, Postgres and Key Value; `plan: free` unless approved otherwise |
| B5 | HEALTHY `/health` (200, `checks.database == "ok"`) | BLOCKED by B4 |
| B6 | Migrations applied (`MIGRATE_ON_START=true`, or the `preDeployCommand` path) | BLOCKED by B4 |
| B7 | WebSocket upgrade works through Render (signalling) | UNTESTED |
| B8 | R2 ciphertext upload/download works (no plaintext anywhere) | UNTESTED, credentials not provisioned |
| B9 | FCM push delivered to a real device token | UNTESTED — no service account |
| B10 | Call succeeds across a restrictive NAT | **BLOCKED** — Render cannot host a public UDP TURN server; a managed TURN provider is required and not yet chosen |
| B11 | Free-tier limits understood (spin-down, 30-day free Postgres expiry) | Documented in `docs/release/RENDER_DEPLOYMENT.md` §4 |
| B12 | Approval obtained before any paid plan | TODO |

## C. Codemagic / Android

| # | Step | Notes |
|---|---|---|
| C1 | Codemagic app added for this repository | TODO |
| C2 | Webhook created (push/PR/tag triggers) | TODO |
| C3 | Billing enabled (`linux_x2` requires it) | TODO |
| C4 | Environment groups `hushh-ci-public` and `hushh-release` created | TODO |
| C5 | Release keystore generated with `keytool`, stored in the team password manager | TODO |
| C6 | Keystore uploaded to *Code signing identities* with reference name `hushh-release-keystore` | TODO — Codemagic cannot return an uploaded keystore |
| C7 | `hushh-release` variables set as **encrypted** (`KEYSTORE_BASE64` optional fallback) | TODO — never in `codemagic.yaml` |
| C8 | `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_WS_URL` replaced with the real API origin | TODO — current values are placeholders |
| C9 | `debug-apk` build succeeds end to end | **BLOCKED** — see D3/D4 below |
| C10 | Debug APK installs on a physical Android device | BLOCKED |
| C11 | `release-apk` build succeeds end to end | **BLOCKED** — needs C1–C8 and the repo blockers |
| C12 | `app-release-signed.apk` verifies with `apksigner verify --print-certs` | UNVERIFIED (signed by a key that does not exist yet) |
| C13 | Signed APK shared with testers per `docs/release/APK_INSTALLATION.md` | BLOCKED |
| C14 | Version/`versionCode` bumped for the release | TODO |

## D. Repository blockers (owned by other agents — not fixable here)

| # | Blocker | Effect |
|---|---|---|
| D1 | `docs/IMPLEMENTATION_STATUS.md` milestones 1–9 are mostly 🔴 | The app and API are incomplete; an APK would not be usable |
| D2 | `apps/api` has never had a green test run; `tests/` needs PostgreSQL | Backend correctness is unverified |
| D3 | `apps/mobile/plugins/withHushhNative.js` is referenced by `app.config.ts` but **does not exist in the repository** | `expo prebuild` fails; no build can start |
| D4 | There is no `apps/mobile/app/` route tree although `main` is `expo-router/entry` | Metro cannot bundle; Gradle cannot finish |
| D5 | No TURN provider chosen | Calls fail behind symmetric NAT / carrier networks |
| D6 | No two physical Android devices available | Call, widget and notification acceptance tests cannot run |

## E. Sign-off

| Gate | Required before | Signed off by | Date |
|---|---|---|---|
| A1–A7 green | any APK or deploy | — | — |
| B5 healthy + B6 migrations | handing an APK to testers | — | — |
| C12 signature verified | sharing a release APK | — | — |
| B10 + D6 resolved | claiming calls work | — | — |

Nothing has been signed off. When you complete a step, update this file and
`docs/IMPLEMENTATION_STATUS.md` with what actually happened — including failures.