# Known Limitations

This file is deliberately blunt. Anything not implemented or not verified belongs here.
Do not mark a limitation resolved without a test result and a date.

## Verified now (2026-12-08)

These passed and should stay passing:

- `pnpm typecheck` — 0 errors across all 6 workspace packages.
- `pnpm test` — all 5 test packages green (20 crypto, 15 API integration, 36 security invariants, database schema).
- `expo export --platform android` — a complete Android Hermes bundle: 2159 modules, 25 routes, 4.2 MB.
- API `build` — `tsc` emits to `dist/` with no errors.
- No secrets, private keys, keystores or `.env` files are tracked in git.

## Not verified — do not treat as done

1. **No Android device testing has been performed.** No physical device, no emulator run, no
   Maestro execution. Every acceptance criterion that needs two devices is untested: cross-network
   encrypted calls, Drop delivery, widget placement and playback, incoming-call presentation while
   backgrounded, Bluetooth routing, lock-screen behaviour.
2. **No APK has been built.** `codemagic.yaml` is written and structurally valid, but no Codemagic
   build has run and there are no signed artifacts. Gradle has not been invoked locally.
3. **No backend deployment.** `render.yaml` exists but `render blueprints validate` requires
   `render login`, and no service has been created. No Render resource exists, paid or otherwise.
4. **The Kotlin module has never been compiled.** `apps/mobile/modules/hushh-native` is source only.
   Its Android Keystore wrapping is written but unexecuted, and `hardwareBacked` has not been
   observed on a real TEE/StrongBox device. The manifest declares `RecordingService` and
   `PlaybackService` services that do not exist as Kotlin classes yet — they must not be started.
5. **The `target` prop on widget buttons is unverified.** `@expo/ui`'s Android `Button` typing has no
   `target`, so each widget passes it through a local cast. It must be confirmed on the first real
   widget render that the target reaches the native side; if not, widget actions fall back to the
   app-side `deepLinkForTarget` mapping.
6. **Widget layout is untuned.** Cell sizes and row density for 2x2/4x2/4x4 are best-guess values.

## Cryptographic limitations (permanent, not a TODO)

- **Not the Signal Protocol.** HUSHH uses an application-level envelope built on audited
  `@noble` primitives (X25519 + HKDF-SHA256 + XChaCha20-Poly1305). It has **no double ratchet**,
  therefore **no post-compromise security** and **no deniability**. Compromise of a device's
  identity private key at time T allows decryption of ciphertext addressed to that device captured
  after T.
- **Not independently audited.** The `@noble` libraries are audited (cure53); HUSHH's protocol
  composition, the Keystore wrapping, the app-side key handling and the backend have not been
  audited by anyone. Do not describe HUSHH as production-secure.
- **JS constant-time is not guaranteed.** `@noble` itself states that JIT/GC make constant time
  extremely hard in JavaScript.
- **No group E2EE.** Rooms carry metadata and per-message fanout today. `FEATURE_GROUP_CALLS`
  stays `disabled` until a reviewed group design exists.

## Platform limitations (inherent, not bugs)

- One-play / replay-restricted Drops cannot stop a recipient from recording audio with another
  device. The consent copy must say so plainly.
- Widget runtimes are isolated: they cannot decrypt or play audio themselves. Widget play/reply
  actions deep-link into the app's playback service.
- Push notifications are generic text plus an opaque id; they cannot carry message content.
- Metadata (sender, recipient, timestamps, sizes, IP) is visible to the server. E2EE is not anonymity.
- Without a TURN provider, calls may fail on restrictive NATs. Render cannot host a public UDP
  TURN server.
- Emergency Ping is best-effort; no guaranteed delivery is claimed.

## Blockers requiring user action

1. Postgres `DATABASE_URL` for real deployments (tests use in-process PGlite, so CI is unblocked).
2. `render login` then validate/launch the Blueprint — no paid plan without approval.
3. Codemagic app + environment group + keystore.
4. Managed TURN credentials.
5. R2 bucket credentials; without them the local media store is used, which does not survive a
   redeploy.
6. FCM service account; without it push delivery is a no-op that never logs content.
7. Two physical Android devices for all acceptance testing.