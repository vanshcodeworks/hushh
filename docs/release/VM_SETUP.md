# VM setup — Oracle Linux 9, from fresh to serving HTTPS

Everything below is scripted in `infra/oracle/`. A fresh VM needs three
commands.

Verified before writing this:
- DNS `api.vanshcodeworks.com` → `143.47.111.38` is live (confirmed via `dns.google`, TTL 21600).
- `hushh-caddy` requires a `caddy` system user — the static Caddy binary does not
  create one, so `setup.sh` does. Without it the unit fails to start.
- Oracle Linux 9 uses `dnf`/`firewalld`, not `apt`/`ufw`.

## Step 1 — open the ports (Oracle console)

Instance → Virtual Cloud Network → Subnet → Security List → Add Ingress Rules:

| Source CIDR | IP protocol | Destination port |
|---|---|---|
| 0.0.0.0/0 | TCP | 22 |
| 0.0.0.0/0 | TCP | 80 |
| 0.0.0.0/0 | TCP | 443 |

Port 80 is required: Caddy uses it for the Let's Encrypt HTTP-01 challenge.

## Step 2 — get the code onto the VM (no git needed)

From your Windows machine, in the repo:

```bash
bash infra/oracle/publish.sh opc@143.47.111.38
```

`opc` is the default Oracle Linux user; use whatever you log in as. This tars the
source (excluding `node_modules`, `.git`, keystores), uploads it, and runs the
deploy.

If you would rather do it by hand:

```bash
scp <(tar -C . -czf - --exclude=node_modules --exclude=.git .) opc@143.47.111.38:/tmp/hushh.tar.gz   # PowerShell: use a temp file instead
ssh opc@143.47.111.38 "mkdir -p ~/hushh-src && tar -xzf /tmp/hushh.tar.gz -C ~/hushh-src"
```

## Step 3 — bootstrap the VM

```bash
ssh opc@143.47.111.38
cd ~/hushh-src
sudo bash infra/oracle/setup.sh
```

This installs Node 22.13.1, pnpm, Postgres (tuned for 1 GB), Caddy, firewalld
rules, a 2 GB swap file, and the systemd units. It takes a few minutes.

## Step 4 — configure secrets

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
# 5. UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN — already in .env, copy them
# 6. DOMAIN=api.vanshcodeworks.com and APP_ORIGIN=https://api.vanshcodeworks.com are preset
```

Keep the file owned by `root:hushh`, mode `640` — `setup.sh` already did that.

## Step 5 — build, migrate, serve

```bash
cd ~/hushh-src
bash infra/oracle/deploy.sh
sudo systemctl restart hushh-caddy     # obtains the certificate
bash infra/oracle/verify.sh
```

`verify.sh` checks services, ports, swap, Postgres, DNS, TLS, and Redis
separately and prints pass/fail per line.

## Step 6 — first build on Codemagic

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

- Steps 1-5 should work: the scripts are idempotent and the TLS path is
  standard Caddy + Let's Encrypt.
- The **first Codemagic build may fail on Gradle/plugin integration** — it has
  never run. `expo prebuild` generates `android/`, then Gradle compiles the
  three Expo modules this app uses (`expo-widgets`, `expo-camera`, the local
  `hushh-native`). Expect to fix a name or import there.
- Nothing about device behaviour, widgets, calls or playback is verified.

## Updating after the first deploy

```bash
# local: edit and commit, then
bash infra/oracle/publish.sh opc@143.47.111.38
```

## Backups (no automation exists)

```bash
ssh opc@143.47.111.38 "sudo -u postgres pg_dump -Fc hushh" > ~/hushh-$(date +%F).dump
```