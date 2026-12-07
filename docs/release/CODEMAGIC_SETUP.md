# Codemagic setup — HUSHH Android APK builds

> **Status: NOT CONFIGURED, NOT RUN.** No Codemagic application exists, no build has
> been triggered, and no APK — debug or signed — has ever been produced by this
> configuration. Everything below is unverified instructions. The honest current state is
> recorded in `docs/IMPLEMENTATION_STATUS.md` ("APK build | not attempted (no Codemagic
> credentials)") and in `docs/release/RELEASE_CHECKLIST.md`.

The configuration lives in [`codemagic.yaml`](../../codemagic.yaml) and defines two
workflows:

| Workflow | Purpose | Trigger | Artifact |
|---|---|---|---|
| `debug-apk` | Unsigned debug APK for install/testing | push, pull_request (all branches) | `apps/mobile/android/app/build/outputs/apk/debug/*.apk` |
| `release-apk` | Signed release APK | tag matching `v*`; manual always available | `apps/mobile/android/app/build/outputs/apk/release/app-release-signed.apk` |

---

## 1. What each workflow does

Both workflows, in order (steps are shared anchors in `codemagic.yaml`):

1. **Checkout / verify source revision** — Codemagic clones the repo before `scripts` run;
   the step verifies `codemagic.yaml` and `pnpm-lock.yaml` exist and prints the revision.
2. **Verify Node 22.13.x** — `environment.node: 22.13.1`, matching `.nvmrc` (22.13.1) and
   `engines: >=22.13.0` in the root `package.json`. The step fails on any other version.
3. **Install toolchain and dependencies** — `corepack enable`, then
   `corepack prepare pnpm@11.6.0 --activate` (the version pinned in the root
   `packageManager` field), then `pnpm install --frozen-lockfile`.
4. **Expo dependency check** — `expo install --check`. Informational only
   (`ignore_failure: true`): the flag is deprecated in recent Expo CLI releases and may not
   exist in SDK 58, so a failure here does not stop the build.
5. **Expo doctor** — `pnpm --filter @hushh/mobile check`. Also informational.
6. **Lint, typecheck, unit tests** — `pnpm lint`, `pnpm typecheck`, `pnpm test`.
   Note that `tests/` (integration and security suites) is **not** a pnpm workspace
   package, so `pnpm test` does not run it. Those suites need a live PostgreSQL.
7. **Expo prebuild (Android)** — `pnpm prebuild:android`
   (`expo prebuild --platform android --clean`), which generates the gitignored
   `apps/mobile/android/` tree. The step then writes `sdk.dir` into
   `android/local.properties` and fails if `android/gradlew` was not produced.
8. **Gradle** — `./gradlew assembleDebug` (debug) or `./gradlew assembleRelease` (release).

Build machine: `instance_type: linux_x2`. Per the Codemagic build-machine table, the
available Linux instance types are `linux_x2` and `linux_x4`, and both **require billing to
be enabled** on the Codemagic account. `linux_x4` is the only upgrade if builds run out of
memory — change the value in `codemagic.yaml` if you need it.

---

## 2. Creating the Codemagic application (manual, not done yet)

1. Log in at <https://codemagic.io/apps> and add this repository (GitHub/GitLab/Bitbucket).
   Codemagic reads `codemagic.yaml` from the repository root automatically.
2. **Enable billing** if you want `linux_x2` (see above).
3. **Create the webhook**: app → Webhooks → *Create webhook*. Without it, automatic
   builds on push/PR/tag never start; manual builds from the UI still work.
4. **Environment variables** — create these groups in *Team settings → Environment
   variables* (or Application variables). Every secret must be marked **Secret / encrypted**.

   | Group | Variable | Value | Used by |
   |---|---|---|---|
   | `hushh-ci-public` | *(none required)* | — | both workflows |
   | `hushh-release` | `CM_KEYSTORE_PATH` etc. are provided by Codemagic, not you | — | `release-apk` |
   | `hushh-release` | `KEYSTORE_BASE64` (optional fallback) | `base64 -w0 hushh-release.keystore` output | `release-apk` |

   The `EXPO_PUBLIC_*` variables are **not** secrets and are declared inline in
   `codemagic.yaml` (`vars:`). They are baked into the APK at build time — see §5.

---

## 3. Android release signing (manual, not done yet)

### Generate and store a keystore

```bash
keytool -genkey -v -keystore hushh-release.keystore -storetype JKS \
  -keyalg RSA -keysize 2048 -validity 10000 -alias hushh
```

Store `hushh-release.keystore` and the three passwords in your team's password manager
**now**, before uploading. Codemagic cannot hand an uploaded keystore back, and every future
update of the app must be signed with the same key.

### Upload the keystore to Codemagic (primary path)

1. *Team settings → codemagic.yaml settings → Code signing identities → Android keystores*.
2. Upload `hushh-release.keystore`, enter the keystore password, key alias and key password.
3. Set a **Reference name**. `codemagic.yaml` expects it to be `hushh-release-keystore`:

   ```yaml
   environment:
     android_signing:
       - hushh-release-keystore
   ```

   If you use a different reference name, edit `codemagic.yaml` — it is a name, not a
   credential, so it is safe to keep in Git.

Codemagic then fetches the keystore onto the build machine and exports
`CM_KEYSTORE_PATH`, `CM_KEYSTORE_PASSWORD`, `CM_KEY_ALIAS` and `CM_KEY_PASSWORD`
automatically. **These four values are never written in `codemagic.yaml` and never printed
by the build** — the verification step only prints their presence and length.

### Base64 fallback (if you cannot upload the keystore)

Add `KEYSTORE_BASE64` as an **encrypted** environment variable in the `hushh-release` group:

```bash
base64 -w0 hushh-release.keystore      # paste the output as the variable value
```

The `Decode keystore from secure base64 variable` step decodes it to
`$CM_BUILD_DIR/hushh-release.keystore` before `assembleRelease` runs, and the signing step
falls back to that file when `CM_KEYSTORE_PATH` is unset. This keeps the key material
inside Codemagic's secret store; nothing is committed to the repository.

### How the APK is actually signed

`expo prebuild` generates `android/app/build.gradle`, which is gitignored, so the project
cannot hardcode a `signingConfigs.release` block in a tracked file. The workflow therefore:

1. runs `assembleRelease`,
2. checks the produced APK with `apksigner verify`,
3. if Gradle already signed it, renames it to `app-release-signed.apk`,
4. otherwise signs it with `apksigner --ks "$KEYSTORE" --ks-key-alias "$CM_KEY_ALIAS" --ks-pass env:CM_KEYSTORE_PASSWORD --key-pass env:CM_KEY_PASSWORD`,
5. deletes any remaining unsigned `app-release*.apk` so it cannot be published by accident,
6. re-verifies and prints the signer certificate.

**Unverified:** which of the two signing paths (steps 3 or 4) will run on the first build
depends on the generated `build.gradle`. Run the first release build, read the log, and
adjust if the chosen path surprises you.

---

## 4. Known blockers for the first build

These are repository-side problems, not Codemagic problems. They are the reason no build
has ever run:

1. **`apps/mobile/plugins/withHushhNative.js` is missing.** `apps/mobile/app.config.ts`
   declares the local plugin `./plugins/withHushhNative.js` with
   `{ enableKeystore: true, enableAudioBridge: true }`. Expo resolves plugins listed in
   `app.config.ts` during `prebuild`, so the build fails until the native agent adds that
   file. Its contract (plain config plugin, plus whatever `enableKeystore` is supposed to
   do) is not documented anywhere in the repo today — that is an open question for the
   native agent, and it may end up making §3's manual apksigner step unnecessary.
2. **There is no route tree.** `apps/mobile/package.json` sets
   `main: "expo-router/entry"`, but `apps/mobile/app/` and `apps/mobile/src/app/` do not
   exist. Metro cannot bundle the JS without routes, so `assembleDebug` /
   `assembleRelease` will fail even after prebuild succeeds.
3. **No build has been executed.** No workflow has parsed `codemagic.yaml` in Codemagic's
   own validator, no Gradle task has run, no APK exists. Treat every claim in this
   document except the file contents as untested.

Optional local validation before pushing:

```bash
npx prettier --check codemagic.yaml      # syntax only — the repo has prettier
node --input-type=commonjs -e "..."      # see docs/release/RELEASE_CHECKLIST.md
```

Codemagic's real schema check lives in the UI (*App settings → codemagic.yaml*), or in your
IDE using the Codemagic JSON schema (`https://codemagic.io/codemagic-schema.json`). Neither
has been run yet.

---

## 5. Mobile configuration baked in at build time

`apps/mobile/app.config.ts` reads `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WS_URL` and
`EXPO_PUBLIC_APP_ENV` when the Expo config is evaluated, i.e. during `prebuild` in the CI
job. Values are therefore fixed at build time and shipped inside the APK; changing the API
URL requires a new build. Never put a secret in an `EXPO_PUBLIC_*` variable — anything in
that prefix is readable by anyone who unpacks the APK.

The values in `codemagic.yaml` are placeholders pointing at
`https://hushh-api.onrender.com`, which **does not exist yet** (see
`docs/release/RENDER_DEPLOYMENT.md`). Update them once the API is deployed.

---

## 6. Releasing

1. Make sure `hushh-api` is deployed and healthy (`/health` returns `status: ok`).
2. Bump `version` / `android.versionCode` in `apps/mobile/app.config.ts`.
3. Tag: `git tag v0.1.0 && git push origin v0.1.0`.
4. Codemagic runs `release-apk` and publishes `app-release-signed.apk` as a build artifact.
5. Distribute the APK per `docs/release/APK_INSTALLATION.md`.
6. Record the result in `docs/release/RELEASE_CHECKLIST.md` and update
   `docs/IMPLEMENTATION_STATUS.md` — **only** with what actually happened.