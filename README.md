# HUSHH

**voice, not noise.**

HUSHH is an Android-first, end-to-end encrypted voice communication app. It is built for private
testing as a directly installable APK, not for Play Store distribution.

The north-star experience: someone sends you a voice **Drop**. It appears on your Android home
screen. You tap play. You hear their voice. You reply instantly. Everything stays private.

## Terminology

| Product concept | HUSHH term |
|---|---|
| Voice messages | Drops |
| Instant short voice messages | Pings |
| Scheduled voice messages | Capsules |
| Encrypted voice calls | Calls |
| Group conversations | Rooms |
| Temporary voice status | Wave |
| Favourite contacts | Circle |
| Push-to-talk | Walkie |
| Identity verification | Trust Check |
| Home-screen widgets | HUSHH Widgets |

## Architecture

```
apps/mobile   Expo SDK 58 / React Native 0.88 / Expo Router — Android-first client
apps/api      Node 22 / TypeScript / Fastify — REST + WebSocket
packages/contracts   Zod schemas and shared types (the single source of truth)
packages/crypto      Device identity, envelope encryption, safety numbers, handshake signatures
packages/database    Drizzle ORM schema and migrations
packages/config      Local-first feature flags
infra/render         Render deployment assets
tests                Cross-cutting integration/security tests and Maestro flows
```

The API sees only metadata and opaque ciphertext. Audio is encrypted on the sending device before
upload; only the intended recipient's device can decrypt it. Call media uses WebRTC DTLS-SRTP,
and call identity is bound to a verified contact fingerprint. See `docs/security/` for the threat
model, crypto decision and explicit limitations.

**No independent security audit has been performed. Do not treat this build as production-secure.**

## Prerequisites

- Node.js 22.13+ (Corepack enabled)
- pnpm 11.6+
- Android SDK / JDK 17+ for native builds (this machine currently has JDK 26)
- PostgreSQL for the API (Docker is available locally)
- An Expo development build — **Expo Go cannot run HUSHH** (custom native modules and widgets)
- Optional: Cloudflare R2 or another S3-compatible bucket, FCM service account, managed TURN

## Configuration

```bash
cp .env.example .env
# fill in DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET, R2_* where available
```

Create `apps/mobile/.env` with only public values:

```env
EXPO_PUBLIC_API_URL=http://localhost:3000
EXPO_PUBLIC_WS_URL=ws://localhost:3000
EXPO_PUBLIC_APP_ENV=development
```

Never put secrets in `EXPO_PUBLIC_*` variables. Never commit `.env`, signing keys or credentials.

## Local development

```bash
pnpm install
pnpm db:generate       # generate Drizzle migrations
pnpm db:migrate        # apply them to DATABASE_URL
pnpm dev:api           # Fastify on :3000
pnpm dev:mobile        # Expo dev client
pnpm prebuild:android  # generate android/ when native config changes
```

Expo Go is unsupported. Install the development build on your device, then use
`npx expo start --dev-client`.

## Quality checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Deployment and releases

- Backend: `render.yaml`, `infra/render/README.md`, `docs/release/RENDER_DEPLOYMENT.md`.
  Use `render blueprints validate` before creating resources. Do not create paid resources
  without approval. Render is not a UDP TURN server — see the deployment doc.
- Android APK: `codemagic.yaml` defines `debug-apk` and `release-apk` workflows. Signing
  credentials live in Codemagic secure variables, never in Git. See
  `docs/release/CODEMAGIC_SETUP.md` and `docs/release/APK_INSTALLATION.md`.

## Status

Implementation progress, honest limitations and test results are tracked in:

- `docs/IMPLEMENTATION_STATUS.md`
- `docs/KNOWN_LIMITATIONS.md`

No feature is considered complete until it is implemented, tested and documented.
