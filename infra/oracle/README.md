infra/oracle
============

Deployment target for private HUSHH testing: a **single Oracle Cloud VM running
Oracle Linux 9** with a public IPv4 address.

Target shape (what this is tuned for):

| vCPU | RAM | Disk | Notes |
|---|---|---|---|
| 1/8 OCPU | 1 GB | 50 GB boot | swap is mandatory; media ciphertext goes to object storage, not disk |

Why a VM instead of Render free (verified against https://render.com/docs/free):

- Render **free web services spin down after 15 minutes idle** and **drop existing
  WebSocket connections** while spinning down. HUSHH's call signaling and Drops
  delivery are WebSocket-based, so testers would lose realtime every idle period.
- Render **free Postgres expires 30 days after creation** (+14-day grace, then
  deleted) and has **no backups** — unsuitable for contact relationships and
  call history.
- Render free has **no persistent disk**: the local-ciphertext media adapter's
  files are lost on every spin-down and redeploy.

This VM has no expiry, no spin-down, a persistent disk, and open UDP ports.
It is deliberately _not_ highly available — treat it as a single-machine test
deployment and move to managed Postgres before scaling past a handful of users.

## Components

| Component | Plan |
|---|---|
| Node 22.23.5 | official static tarball into `/usr/local/nodejs`, SHA-256 verified against `SHASUMS256.txt`; pnpm 11.6.0 via corepack |
| API build | **off-VM only**: `build-artifact.sh` compiles packages + API and `pnpm deploy --prod --legacy` assembles the bundle; the VM never runs tsc |
| Postgres | OL9 appstream `postgresql-server`, tuned for 1 GB RAM + 2 GB swap |
| HUSHH API (`apps/api`) | systemd unit, `127.0.0.1:3000`, drops privileges to user `hushh` |
| Caddy | official static binary, automatic HTTPS on 80/443 |
| Swap | 2 GB file, `vm.swappiness=10` |
| Coturn | optional, only if you accept ~300-500 MB; otherwise managed TURN |
| Media ciphertext | **Backblaze B2 / S3 object storage** — keeps the 50 GB disk free and durable |

`REDIS_URL` is not read by `apps/api/src/env.ts` (rate limiting and presence are
in-memory), so no cache service is required.

## Read this first: SELinux

Oracle Linux 9 ships with SELinux **enforcing**, and `setup.sh` keeps it
enforcing. Caddy is a static binary in `/usr/local/bin` (labeled `bin_t` via
`semanage fcontext` in `setup.sh`) running as user `caddy`; it binds 80/443
through `AmbientCapabilities=CAP_NET_BIND_SERVICE` in
`hushh-caddy.service` — least privilege, no root process, and no broad
booleans such as `nis_enabled` (NIS-related and not required here). If the
first certificate issuance fails, check `journalctl -u hushh-caddy` for AVC
denials before considering any policy change.

## Steps

1. Open ports in the Oracle cloud console (VCN Security List / NSG) **and** make
   sure `firewalld` on the VM matches: `22/tcp`, `80/tcp`, `443/tcp`
   (`3478,3479/udp` and `5349/tcp` only if coturn runs here).
2. Build the artifact off-VM and upload it (no git clone, no build on the VM):

   ```bash
   bash infra/oracle/build-artifact.sh                # workstation / Codemagic
   bash infra/oracle/publish.sh opc@143.47.111.38     # uploads bundle + infra
   ```

   Then on the VM, as a sudo-capable user:

   ```bash
   cd ~/hushh-src
   sudo bash infra/oracle/setup.sh        # first deploy: packages, swap, tuning, units
   bash infra/oracle/deploy.sh            # validate bundle, migrate, restart (no build)
   ```

3. Fill `/etc/hushh/hushh.env` from `env.production.example`:

   ```bash
   sudo chown root:hushh /etc/hushh/hushh.env
   sudo chmod 640 /etc/hushh/hushh.env
   ```

4. Point an A/AAAA record at the VM's public IP. Caddy issues the certificate on
   first boot (it must be able to complete an ACME challenge on port 80).
5. Smoke test:

   ```bash
   curl -fsS https://api.example.com/health
   curl -fsS https://api.example.com/ready
   ```

## 1 GB RAM budget

| Consumer | Expected RSS |
|---|---|
| Oracle Linux 9 base | ~250-350 MB |
| Postgres (tuned `shared_buffers=128MB`) | ~200-280 MB |
| Node API | ~120-200 MB |
| Caddy | ~30-50 MB |
| **Total** | **~600-900 MB** |

That is why the 2 GB swap file exists: the OOM killer is the failure mode otherwise.
Keep `BCRYPT_ROUNDS=10` (see `apps/api/.env.example`) and `DB_POOL_MAX=5`.

## Backups (manual — no automation exists)

```bash
sudo -u postgres pg_dump -Fc hushh > ~/hushh-$(date +%F).dump
```

Store the dump off the VM. The VM has no redundancy.

## Updating

```bash
# workstation: rebuild the artifact, upload, then activate on the VM
bash infra/oracle/build-artifact.sh
bash infra/oracle/publish.sh opc@143.47.111.38
ssh opc@143.47.111.38 "cd ~/hushh-src && bash infra/oracle/deploy.sh && bash infra/oracle/verify.sh"
```