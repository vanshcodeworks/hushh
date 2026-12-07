# Render deployment — HUSHH API

> **Status: NOT DEPLOYED.** No `render` command beyond reading the CLI docs has been run,
> no Render workspace has been linked to this repository, and no resources have been created.
> Nothing in this document has been executed or verified against Render. Treat every step as
> unverified until you run it yourself.

Sources of truth: [`render.yaml`](../../render.yaml) and
[`infra/render/README.md`](../../infra/render/README.md).

---

## 0. Prerequisites

| Item | Requirement |
|---|---|
| Render account | <https://dashboard.render.com> — free tier is fine to start |
| Render CLI | `npm i -g render` (v2.7.0+ has `render blueprints`) |
| Git remote | The Blueprint assumes `repo` = this repo and `branch: main`. The repo must be pushed to a Git provider Render can reach, with `main` as a branch. |
| Postgres | Provisioned by the Blueprint (`hushh-postgres`) |
| Package manager | Corepack + pnpm 11.6.0 — explicitly activated in `buildCommand`, so no global pnpm install is needed on Render |
| Secrets | R2 bucket + credentials, Firebase service account (optional but recommended), managed TURN credentials |

You must be able to log in with `render login` (it opens a browser and stores a token in your
OS keyring). Do not run `render login` inside CI.

---

## 1. Deploy with the Render CLI

```bash
render login                     # authenticate; stores a token locally
render blueprints validate ./render.yaml
render blueprints launch ./render.yaml
```

What each command does:

- `render blueprints validate ./render.yaml` — validates the file against the Render
  Blueprint schema and prints the resources it *would* create. **Creates nothing.** Exit
  status is non-zero on validation errors. This is the only real validation of
  `render.yaml`; the `render.yaml` file has been checked for YAML syntax locally, which is
  not the same as schema validation.
- `render blueprints launch ./render.yaml` — creates/updates the services, database, key
  value instance and environment group, then triggers the first deploy. **This creates
  billable resources** (see §4).

Alternative: in the Dashboard, **New → Blueprint**, pick the repo and branch, and Render
reads `render.yaml` from the repository root. Same file, same result, no CLI needed.

### Monitor the first deploy

```bash
render logs -r hushh-api -f      # tail logs (or Dashboard → hushh-api → Logs)
curl https://hushh-api.onrender.com/health
```

Expected `/health` body once the DB is reachable:

```json
{ "status": "ok", "service": "hushh-api", "version": "0.1.0", "checks": { "database": "ok" } }
```

Render polls `healthCheckPath: /health` and marks a deploy failed if the service never
answers 200 on it.

---

## 2. Database migration workflow

Two supported paths. The Blueprint uses the first one, because `preDeployCommand` is
**not available on the `free` web service plan**.

### A. Migrate on start (`MIGRATE_ON_START=true`, the Blueprint default)

`apps/api/src/server.ts` runs `migratePgDb(...)` from `@hushh/database` before listening
when `MIGRATE_ON_START === 'true'`. That calls Drizzle's `migrate()` against
`packages/database/drizzle`, which tracks applied migrations in Drizzle's
`__drizzle_migrations` journal and skips ones already applied — so it is idempotent and
safe to run on every boot.

- Good for a single instance and for private testing.
- On a paid, multi-instance service every instance runs the same migrations concurrently.
  Use path B (or a single pre-deploy command) instead.

To switch to path B, set `MIGRATE_ON_START=false` (note: `"false"` string) and add a
`preDeployCommand` to the service in `render.yaml`:

```yaml
preDeployCommand: pnpm --filter @hushh/database migrate
```

### B. Run migrations manually against the Render database

```bash
# External/Internal connection string comes from Dashboard → hushh-postgres → Connect
# or `render envvars get -r hushh-api -k DATABASE_URL`
DATABASE_URL='postgres://...' pnpm --filter @hushh/database migrate
```

Then set `MIGRATE_ON_START=false` so the app does not re-apply them on every boot.

### Migration hygiene

- Migrations are generated with Drizzle (`pnpm db:generate`) and live in
  `packages/database/drizzle`. The schema in `packages/database/src/schema.ts` mirrors them.
- There is no down-migration.
- `packages/database/src/migrate.ts` (path B) applies **every** `.sql` file it finds, with
  no journal — re-running it re-applies already-applied SQL and can fail on existing
  objects. Path A (`MIGRATE_ON_START=true`, i.e. Drizzle `migrate()`) is the idempotent
  one; prefer it, or run path B exactly once per database.

---

## 3. Environment variable reference

Set in `render.yaml`, or in the `hushh-secrets` environment group, or in the Dashboard.

| Variable | Required | Where it comes from | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | `fromDatabase: hushh-postgres / connectionString` | Postgres connection string. `apps/api/src/server.ts` refuses to boot without it. |
| `JWT_SECRET` | yes | `generateValue: true` | Access-token signing. Must be ≥ 32 chars (`apps/api/src/env.ts`). Rotating invalidates all issued tokens. |
| `JWT_REFRESH_SECRET` | yes | `generateValue: true` | Refresh-token signing. Same constraints. |
| `APP_ORIGIN` | yes | `value:` placeholder in the Blueprint | Comma-separated CORS allow-list for `@fastify/cors`. `*` disables origin restrictions — do not use `*` in production. |
| `NODE_ENV` | yes | `value: production` | Selects production error messages (500s return `internal server error`). |
| `MIGRATE_ON_START` | yes | `value: "true"` | Runs Drizzle migrations at boot. String `"true"`, see §2. |
| `NODE_VERSION` | optional | `value: 22.13.1` | Pins the Node version; the runtime also honours `.nvmrc`. |
| `PORT` | never set manually | injected by Render | Do **not** hardcode — Render decides the listen port. |
| `R2_ACCOUNT_ID` | optional | `hushh-secrets` | Cloudflare R2 account id. |
| `R2_ACCESS_KEY_ID` | optional | `hushh-secrets` | R2 access key id. |
| `R2_SECRET_ACCESS_KEY` | optional | `hushh-secrets` | R2 secret key. |
| `R2_BUCKET` | optional | `hushh-secrets` | R2 bucket name. |
| `R2_ENDPOINT` | optional | `hushh-secrets` | S3 endpoint URL. |
| `FCM_SERVICE_ACCOUNT` | optional | `hushh-secrets` | Full JSON of a Firebase service account. Without it the API uses the no-op push sender. |
| `TURN_URLS` | required for calls | `hushh-secrets` | Comma-separated `turn:`/`turns:` URLs from a managed TURN provider. |
| `TURN_USERNAME` | required for calls | `hushh-secrets` | TURN username (short-lived credentials preferred). |
| `TURN_SECRET` | required for calls | `hushh-secrets` | Long-lived TURN shared secret — a production credential. |
| `MEDIA_LOCAL_DIR` | optional | `value: ./.media-dev` | Fallback storage path when R2 is not configured. Data does not survive a redeploy or a spin-up. |
| `REDIS_HOST` / `REDIS_PORT` | reserved | `fromService: hushh-cache` | Placeholder for a shared rate-limit/presence store. **Not read by the API today.** |
| `EXPO_PUBLIC_*` | n/a | mobile app | Never set on the API. Public-only mobile config; never put secrets in it. |

Changing secrets after launch (no file edit required, and preferred for real values):

```bash
render envvars set -r hushh-api R2_ACCESS_KEY_ID ...      # prompts for the value
render deploys create -r hushh-api                        # trigger a redeploy to apply
```

---

## 4. Cost and lifecycle

- `plan: free` web service: 0.1 CPU / 512 MB, spins down after ~15 minutes idle, cold
  starts on the next request.
- `plan: free` Postgres: 0.1 CPU / 256 MB / 1 GB fixed disk, **deleted ~30 days after
  creation**. Keep a dump (Dashboard → Backups, or `pg_dump` via the external connection
  string) before that window closes.
- Paid upgrades are one-line changes in `render.yaml` (`0.5c-512mb` for the web service,
  `0.1c-256mb` / `0.5c-1g` for Postgres). **Do not switch to a paid plan without explicit
  approval.**

---

## 5. TURN: Render cannot host a public UDP TURN server

**This is a hard platform constraint, not a configuration option.**

- Render routes only TCP/HTTP(S) traffic to your services. Free and starter web services are
  fronted by an HTTP load balancer; you cannot open arbitrary UDP ports on a public IP.
- WebSocket traffic is fine (`@fastify/websocket` is already registered and Render supports
  WebSocket upgrades on web services), which is why signalling works.
- Render Key Value (Redis) is not a STUN/TURN relay.
- Therefore `TURN_URLS`/`TURN_USERNAME`/`TURN_SECRET` must point to an **externally hosted,
  managed TURN provider** — for example Cloudflare Calls TURN, Twilio Network Traversal
  Service, Xirsys, or your own UDP-capable VPS running coturn.

What happens if you ignore this:

- Calls work only when a direct peer-to-peer path exists. Symmetric NATs and most mobile
  carrier networks will fail, which for an Android-first app is the common case.
- Do not "solve" this by embedding credentials in the app: `TURN_SECRET` is a long-lived
  credential. The API exposes short-lived TURN credentials from its own secret; the mobile
  client must never ship the secret.

Also note: a free web service that has spun down cannot answer a TURN allocation or keep a
call alive. Real calls need at least `0.5c-512mb`, and ideally `maxShutdownDelaySeconds`
tuned and `MIGRATE_ON_START=false` (see §2).

---

## 6. Rollback and teardown

```bash
render deploys list -r hushh-api
render deploys rollback -r hushh-api <deploy-id>   # roll back to a known-good deploy
render services delete -r hushh-api                # delete the service
render pg delete -r hushh-postgres                 # delete the database and its data
```

If the Blueprint owns the resource (`render.yaml` lists it), `render blueprints launch` also
deletes resources you remove from the file. Removing entries from `render.yaml` is
therefore destructive — do it deliberately.

## 7. Known gaps to fix before this is production-ready

- `preDeployCommand` is unavailable on the free plan; `MIGRATE_ON_START=true` is a
  single-instance workaround.
- No point-in-time backup automation is configured in the Blueprint.
- No custom domain, no TLS certificate automation beyond Render's default `onrender.com`.
- The Blueprint has not been validated with `render blueprints validate`, and no deploy has
  ever succeeded. Everything above is untested.
- Rate limiting is in-memory per instance (`@fastify/rate-limit`); `hushh-cache` exists as
  a placeholder only, the API does not use it yet.