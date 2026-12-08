# Domain, DNS and HTTPS

Your domain is `vanshcodeworks.com`, hosted at **BigRock**
(`dns1.bigrock.in` … `dns4.bigrock.in`). `api.vanshcodeworks.com` is unused and
available.

Recommended hostnames:

| Host | Purpose |
|---|---|
| `api.vanshcodeworks.com` | REST + WebSocket (`wss://api.vanshcodeworks.com/v1/ws`) |

A single A record covers both, because WebSocket upgrades run over the same
origin as the REST API.

## 1. Create the A record

BigRock control panel → **Domain Management** → **DNS Management** for
`vanshcodeworks.com`:

| Field | Value |
|---|---|
| Type | `A` |
| Host / Name | `api` |
| Value / Points to | `<your VM public IPv4>` |
| TTL | `3600` (or the lowest offered) |

Find the VM's IP:

```bash
curl -s ifconfig.me        # run this on the VM
```

Nothing else is needed — no CNAME, no TXT, no wildcard.

## 2. Wait for propagation

BigRock propagation is commonly minutes but can take a few hours. Check:

```bash
nslookup api.vanshcodeworks.com
```

Do not restart Caddy until it answers with your VM's IP, or the certificate
request will be attempted against the wrong address.

## 3. Point the API at it

`/etc/hushh/hushh.env`:

```ini
DOMAIN=api.vanshcodeworks.com
APP_ORIGIN=https://api.vanshcodeworks.com
```

```bash
sudo systemctl restart hushh-caddy
```

Caddy issues the Let's Encrypt certificate automatically. **Port 80 must be
reachable from the internet** for the HTTP-01 challenge — open it in both the
Oracle VCN security list and firewalld before restarting.

## 4. Point the app at it

Codemagic environment variables (all secure):

```ini
EXPO_PUBLIC_API_URL=https://api.vanshcodeworks.com
EXPO_PUBLIC_WS_URL=wss://api.vanshcodeworks.com
EXPO_PUBLIC_APP_ENV=production
```

`app.config.ts` reads these at build time, so the APK embeds the production
origin. `usesCleartextTraffic` stays off for release builds.

## 5. Verify

```bash
curl -fsSI https://api.vanshcodeworks.com/health
curl -fsS  https://api.vanshcodeworks.com/ready
```

## If a subdomain becomes awkward later

BigRock's panel is the only thing that changes; the VM configuration is
identical. Alternatives if you ever want zone automation are moving DNS to
Cloudflare's free plan (set the record to **DNS only / grey cloud**, so Caddy
still gets the certificate directly from Let's Encrypt) or using
`<ip>.nip.io` with no record at all — see `NO_DOMAIN_TLS.md`.