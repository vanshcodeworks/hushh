# VM setup — Oracle Linux 9, from fresh to serving HTTPS

The API is **never built on the 1 GB VM**. It is compiled off-VM into a
self-contained production bundle (`dist-artifact/hushh-release.tar.gz`),
uploaded over SSH, and activated in place. No git clone is needed on the VM,
and no Windows `node_modules` ever touches it.

Pinned versions (everywhere: `.nvmrc`, `setup.sh`, Codemagic):

| Component | Version |
|---|---|
| Node.js | **22.23.5** (official tarball, SHA-256 verified in `setup.sh`; engines floor stays `>=22.13.0`) |
| pnpm | **11.6.0** (via corepack, matches `packageManager`) |
| PostgreSQL | OL9 appstream `postgresql-server`, tuned for 1 GB RAM, `localhost` only |

Verified before writing this:

- DNS `api.vanshcodeworks.com` → `143.47.111.38` is live (confirmed via
  `dns.google`, TTL 21600).
- `hushh-caddy` requires a `caddy` system user — the static Caddy binary does
  not create one, so `setup.sh` does. Without it the unit fails to start.
- Oracle Linux 9 uses `dnf`/`firewalld`, not `apt`/`ufw`.

## Step 0 — build the production artifact (your machine or Codemagic)

Option A — locally (Git Bash/WSL on Windows, or any Linux/macOS shell) with
Node 22.23.5 (`nvm use` reads `.nvmrc`):

```bash
bash infra/oracle/build-artifact.sh
# -> dist-artifact/hushh-release.tar.gz  (app/ bundle + infra/)
```

Option B — Codemagic: run the **`backend-artifact`** workflow (Linux,
Node 22.23.5; manual start from the UI, or on tags `v*`), then download
`hushh-release.tar.gz` from its artifacts into `dist-artifact/`.

The script compiles `@hushh/contracts` → `@hushh/database` → `@hushh/crypto`
→ `@hushh/config` → `@hushh/api`, then uses `pnpm deploy --prod --legacy`
(versions from the frozen repo lockfile) to assemble the bundle and smoke-
tests dependency resolution from it. Windows `node_modules` are never reused:
build this on Linux/CI for the VM artifact.

## Step 1 — open the ports (Oracle console)

Instance → Virtual Cloud Network → Subnet → Security List → Add Ingress Rules:

| Source CIDR | IP protocol | Destination port |
|---|---|---|
| 0.0.0.0/0 | TCP | 22 |
| 0.0.0.0/0 | TCP | 80 |
| 0.0.0.0/0 | TCP | 443 |

Port 80 is required: Caddy uses it for the Let's Encrypt HTTP-01 challenge.

## Step 2 — upload the artifact to the VM (no git needed)

From your Windows machine, in the repo (Git Bash):

```bash
bash infra/oracle/publish.sh opc@143.47.111.38
```

`opc` is the default Oracle Linux user; use whatever you log in as. This
uploads `hushh-release.tar.gz`, extracts `app/` to `/opt/hushh` and `infra/`
to `~/hushh-src`. It does **not** deploy — activation is Step 5.

## Step 3 — bootstrap the VM (first deploy only)

```bash
ssh opc@143.47.111.38
cd ~/hushh-src
sudo bash infra/oracle/setup.sh
```

This installs checksum-verified Node 22.23.5, pnpm 11.6.0, Postgres (tuned
for 1 GB, listening on `localhost` only), Caddy (arch-mapped `x86_64 → amd64`,
download validated, binary labeled `bin_t` for SELinux), firewalld rules
(22/80/443), a 2 GB swap file, and the hardened systemd units. **SELinux stays
enforcing**: Caddy binds 80/443 via `CAP_NET_BIND_SERVICE` in its unit — no
broad booleans such as `nis_enabled`.

## Step 4 — configure secrets (first deploy only)

```bash
sudo nano /etc/hushh/hushh.env
```

Set, in this order:

```ini
# 1. Database password, then make Postgres match:
sudo -u postgres psql -c "ALTER ROLE hushh PASSWORD 'the-password-you-chose';"

# 2. DATABASE_URL=postgres://hushh:the-password-you-chose@127.0.0.1:5432/hushh

# 3. JWT_SECRET and JWT_REFRESH_SECRET  (openssl rand -hex 32)
# 4. R2_* — Backblaze keys (bucket hushhh, endpoint https://s3.us-east-005.backblazeb2.com)
# 5. UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN — optional; without them
#    rate limiting falls back to in-process (fine on this single VM)
# 6. DOMAIN=api.vanshcodeworks.com and APP_ORIGIN=https://api.vanshcodeworks.com are preset
# 7. PORT=3000, HOST=127.0.0.1, DB_POOL_MAX=5, BCRYPT_ROUNDS=10 are preset
```

Keep the file owned by `root:hushh`, mode `640` — `setup.sh` already did that.

## Step 5 — migrate, serve, verify

```bash
cd ~/hushh-src
bash infra/oracle/deploy.sh          # validates bundle, runs compiled migrations, restarts services
sudo systemctl restart hushh-caddy   # obtains the certificate (first deploy)
bash infra/oracle/verify.sh
curl -fsS https://api.vanshcodeworks.com/health
```

`deploy.sh` runs no build and installs nothing — migrations execute from the
bundle's compiled `@hushh/database/dist/migrate.js` against
`/etc/hushh/hushh.env`. `verify.sh` checks services, ports, swap, Postgres,
DNS, TLS, and Redis separately and prints pass/fail per line.

## Step 6 — first Android build on Codemagic

Codemagic → Add application → **Add any cloud-based or self-hosted Git repo**:

| Field | Value |
|---|---|
| Repository access | Private repository |
| Repository URL | `git@github.com:vanshcodeworks/hushh.git` |
| Project type | React Native |

Upload the SSH deploy key (`docs/release/CODEMAGIC_PRIVATE_REPO.md`), then set
these secure environment variables:

```ini
EXPO_PUBLIC_API_URL=https://api.vanshcodeworks.com
EXPO_PUBLIC_WS_URL=wss://api.vanshcodeworks.com
EXPO_PUBLIC_APP_ENV=production
```

Push to `main` → `debug-apk` runs automatically.

## Expected outcomes, honestly

- Steps 1–5: the scripts are idempotent and the TLS path is standard
  Caddy + Let's Encrypt. The first `deploy.sh`/`verify.sh` run on the real VM
  is still the moment SELinux enforcing + the capability bind get proven —
  watch `journalctl -u hushh-caddy` if the cert does not issue.
- The **first Codemagic build may fail on Gradle/plugin integration** — it has
  never run. `expo prebuild` generates `android/`, then Gradle compiles the
  three Expo modules this app uses (`expo-widgets`, `expo-camera`, the local
  `hushh-native`). Expect to fix a name or import there.
- Nothing about device behaviour, widgets, calls or playback is verified.

## Updating after the first deploy

```bash
# workstation: rebuild the artifact with your changes
bash infra/oracle/build-artifact.sh

# upload + activate (no setup.sh / secret edits needed again)
bash infra/oracle/publish.sh opc@143.47.111.38
ssh opc@143.47.111.38 "cd ~/hushh-src && bash infra/oracle/deploy.sh && bash infra/oracle/verify.sh"
```

## Backups (no automation exists)

```bash
ssh opc@143.47.111.38 "sudo -u postgres pg_dump -Fc hushh" > ~/hushh-$(date +%F).dump
```
