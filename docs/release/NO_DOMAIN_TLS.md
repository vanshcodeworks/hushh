# No domain? Free HTTPS with nip.io

You *do* have a domain (anshcodeworks.com) — use it: see DNS_AND_TLS.md.
This page is the fallback for when no domain is available at all.

# No domain? Free HTTPS with nip.io

You do not need to buy a domain. The VM's **public IP** becomes a working
hostname through `nip.io`, a free wildcard DNS service:

```
140.238.34.53.nip.io   →   140.238.34.53
```

`<ip>.nip.io` is the only usable form — labels with dots (like
`hushh.ap-south-1.nip.io`) do not resolve, because nip.io resolves the *first*
label only when it parses as an IP.

## Steps

1. Get the VM's public IP (Oracle console → Instance → Public IPv4), e.g. `140.238.34.53`.
2. In `/etc/hushh/hushh.env`:

   ```ini
   DOMAIN=140.238.34.53.nip.io
   APP_ORIGIN=https://140.238.34.53.nip.io
   ```

3. `sudo systemctl restart hushh-caddy` — Caddy obtains a Let's Encrypt
   certificate automatically. This requires outbound port 80 to be open, which
   the Oracle VCN security list and firewalld must both allow.

4. Build the mobile app against it:

   ```bash
   EXPO_PUBLIC_API_URL=https://140.238.34.53.nip.io
   EXPO_PUBLIC_WS_URL=wss://140.238.34.53.nip.io
   EXPO_PUBLIC_APP_ENV=production
   ```

## Why not plain HTTP

Android blocks cleartext traffic by default (API 28+). `app.config.ts` sets
`usesCleartextTraffic` **only for development builds**, so a release APK will
refuse `http://<ip>:3000`. That is deliberate: HTTP would expose call signaling,
tokens and ciphertext on the wire even though the audio itself stays encrypted.

## If you later get a domain

Change `DOMAIN` to it, restart Caddy, and point an A record at the VM. Nothing
else changes.