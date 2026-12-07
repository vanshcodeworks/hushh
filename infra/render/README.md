# HUSHH — `infra/render`

Render deployment assets for the HUSHH API (`apps/api`).

> **Status: not deployed.** Nothing here has been validated against the Render API or
> launched. No Render resources exist and no deploy has succeeded. The authoritative
> runbook is [`docs/release/RENDER_DEPLOYMENT.md`](../../docs/release/RENDER_DEPLOYMENT.md);
> read it before running any command that creates resources.

## Contents

| File | Purpose |
|---|---|
| [`render.yaml`](../render.yaml) | Render Blueprint describing the API web service (`hushh-api`), a Render Postgres database, and an optional Render Key Value instance. |

This directory intentionally holds **no scripts**. The Blueprint is declarative and every
action goes through the Render CLI or Dashboard, so there is no deploy script to drift out
of sync with `render.yaml`.

## What the Blueprint provisions

| Resource | Name | Type / plan | Notes |
|---|---|---|---|
| Web service | `hushh-api` | `web`, `runtime: node`, plan `free` | Builds the monorepo with the pinned pnpm; runs `node apps/api/dist/app.js`. Health check `GET /health`. |
| Postgres | `hushh-postgres` | Render Postgres, plan `free`, PG 18 | Internal connections only (`ipAllowList: []`). Free Postgres is deleted ~30 days after creation. |
| Key Value (Redis) | `hushh-cache` | `keyvalue`, plan `free`, 25 MB | Optional rate-limit/presence placeholder. The API does not connect to it yet (`REDIS_HOST` / `REDIS_PORT` are not read by `apps/api/src/env.ts`; `@fastify/rate-limit` is in-memory per instance). |
| Environment group | `hushh-secrets` | env group | Holds `R2_*`, `FCM_SERVICE_ACCOUNT`, `TURN_*`. Values are entered in the Dashboard or set with `render envvars set`; nothing is stored in Git. |

## Apply order (do all of these in the runbook's order)

1. `render login`
2. `render blueprints validate ./render.yaml` — structure check only, creates nothing.
3. Fill in the `hushh-secrets` group values in the Render Dashboard.
4. `render blueprints launch ./render.yaml` — **this creates resources.**

## Constraints you must not forget

- **TURN is not possible on Render.** Render is an HTTP/HTTPS web tier. Free and starter
  web services sit behind an HTTP load balancer, arbitrary UDP ports are not exposed, and
  Render Key Value is not a TURN relay. `TURN_*` must point at a managed, external TURN
  provider. See the TURN section of `docs/release/RENDER_DEPLOYMENT.md` — the warning is
  also repeated in `render.yaml` itself.
- **`preDeployCommand` is unavailable on the `free` plan.** Migrations therefore run on
  start via `MIGRATE_ON_START=true`. If you upgrade the plan, prefer
  `preDeployCommand: pnpm --filter @hushh/database migrate` and set `MIGRATE_ON_START`
  to `false`.
- Free web services spin down when idle; the first request after a spin-down pays a cold
  start, and a cold start cannot keep a WebSocket/call session alive.
- Changing a paid plan, adding domains, or creating a paid database needs explicit
  approval (see the README's "Deployment and releases" section).