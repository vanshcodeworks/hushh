# Installing the HUSHH APK

> **Status: no APK exists.** No build has been run by any workflow, so there is nothing to
> install, and nothing here has been tested on a device. Until a build succeeds and is
> signed, this document describes the intended process only.

Read with [`docs/release/CODEMAGIC_SETUP.md`](./CODEMAGIC_SETUP.md) (how the APK is built)
and [`docs/release/RELEASE_CHECKLIST.md`](./RELEASE_CHECKLIST.md) (what has and has not
happened).

---

## 1. Which APK do you have?

| Artifact | Signed? | Installable sideload | Notes |
|---|---|---|---|
| `app-debug.apk` (`debug-apk` artifact) | **Debug key** (not a release key) | Yes, for testing only | Debug builds are debuggable, include the dev client, and are not interchangeable with the release APK. |
| `app-release-signed.apk` (`release-apk` artifact) | **Release keystore** | Yes, for sharing/testers | This is the artifact to hand out. There is no Play Store listing (`io.hushh.app` is not published). |

If a `release-apk` build produces anything named `app-release-unsigned.apk`, that APK **cannot
be updated later** — discard it. `codemagic.yaml` deletes unsigned release APKs and only
publishes `app-release-signed.apk`.

---

## 2. Transferring the APK to a device

- Download the artifact from Codemagic → *Builds → <build> → Artifacts*, then
  copy the `.apk` to the phone over USB, or
- access the build page from the phone's browser and download directly, or
- use `adb install hushh-debug.apk` from a machine with the Android SDK.

```bash
adb devices -l                      # confirm the phone is connected and authorised
adb install -r path/to/app-release-signed.apk
```

---

## 3. Installing on the phone (the actual manual steps)

1. On the phone, **Settings →Apps → HUSHH → ... / Special access → Install unknown apps**:
   allow the app you will open the APK with (Chrome, Files, Drive, …).
2. Open the APK file. Android shows the installer screen; confirm.
3. Launch HUSHH and grant permissions when prompted: microphone, camera (QR contact scan),
   notifications.
4. During first run the app generates its device identity locally. Nothing leaves the device
   at this point.

### Requirements and gotchas

- **Android 10+**. Permissions the manifest declares include `RECORD_AUDIO`, `CAMERA`,
  `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE*` and `VIBRATE`
  (`apps/mobile/app.config.ts`). Android 13+ splits the notification permission out.
- **Expo Go cannot run HUSHH.** The app uses custom native modules
  (`react-native-webrtc`), widgets and a dev client; a bare installed APK is the only
  supported path.
- **Updating between debug and release**: the two are signed with different keys, so
  Android refuses to install one over the other. Uninstall the previous APK first — which
  also clears its local database (contacts, cached Drops, identity). Export nothing first:
  there is no backup mechanism.
- **Never install an APK from an untrusted link.** Verify the file came from a Codemagic
  build you started, and that the release APK's signature matches
  `apksigner verify --print-certs app-release-signed.apk` from the build log.
- Keep the APK private during private testing: `io.hushh.app` is not on any store, so anyone
  with the file can install it.

---

## 4. What to check after installing (not yet executed)

Because no test has run, treat this as the intended smoke list — all of it is unverified:

1. The app launches without a red screen (React Native / Metro errors).
2. `/health` on the API is reachable from the device — a debug APK built in CI points at the
   placeholder `https://hushh-api.onrender.com`, which **does not exist yet**. Until the API
   is deployed, install a locally-built debug APK with
   `EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000` in `apps/mobile/.env` instead.
3. Notifications arrive (requires `FCM_SERVICE_ACCOUNT` on the API and a real device token).
4. The quick voice / inbox / circle widgets appear in the Android widget picker.
5. A call between two devices connects — **only** if a managed TURN provider is configured
   on the API (see `docs/release/RENDER_DEPLOYMENT.md` §5; two physical devices are also
   required and none are available yet).

---

## 5. Signing and identity notes

- The release keystore is the app's identity. Losing it means you cannot ship an update to
  an existing install; you would have to uninstall and reinstall everywhere, and any
  user-held link to `io.hushh.app` breaks.
- Keep the keystore out of the repository: `.gitignore` already excludes
  `*.jks`, `*.keystore`, `*.apk` and `android/`.
- There is no Play App Signing upload key, no AAB, and no store listing. AAB output would
  need `./gradlew bundleRelease`, which `codemagic.yaml` does not run today.