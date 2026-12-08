# Audio Pipeline (encrypted voice Drops)

Last updated: 2026-12-08

The north-star flow — "someone sends me a voice Drop, it appears on my home
screen, I tap play, I hear their voice" — is implemented end to end on the client
by these files:

| File | Role |
|---|---|
| `apps/mobile/src/features/audio/playback.ts` | non-React core: fetch → verify → decrypt → stage in the cache directory; temp-file lifecycle |
| `apps/mobile/src/hooks/useDropPlayback.ts` | React lifecycle: player, progress, rates, seek, pause on backgrounding and on a call, play-once consumption |
| `apps/mobile/app/(main)/drops.tsx` | Drops inbox with inline playback |
| `apps/mobile/app/conversation/[id].tsx` | thread with inline playback (and the existing real recorder) |
| `packages/crypto/src/adapter.ts` | `decryptVoice(envelope, senderDevice)` returns plaintext bytes |

Nothing here invents audio. If any step fails, the screen shows an honest state
with the real reason; no placeholder file, no synthetic tone, no silent success.

## Outbound (for context)

Recording uses `expo-audio` with real microphone permission
(`RecordingPresets.HIGH_QUALITY`, `.m4a`). The captured bytes go to
`CryptoAdapter.encryptVoice(plaintext, recipientDeviceBundles)`; only the
resulting envelope is uploaded through the outbox
(`~/services/outbox` → `getUploadUrl`/`uploadCiphertext`/`completeUpload`). The
server stores an opaque byte stream and never parses audio.

The uploaded object is the **envelope JSON** (`{ version, algorithm, nonce,
ciphertext, ephemeralPublicKey, wrappedKeys }`). The playback path relies on that
shape and rejects anything else rather than guessing.

## Inbound playback pipeline

For one received Drop, `prepareDropPlayback(message)` runs, in order:

1. **Expiry.** If `message.expiresAt` has passed, the Drop is not downloaded at
   all and the client shows an *expired* state.
2. **Download URL.** `getDownloadUrl(message.objectId)`
   (`GET /v1/media/:objectId/download-url`) returns a presigned `downloadUrl`,
   `byteLength` and `checksumSha256`.
3. **Fetch.** `fetch(downloadUrl)` reads the ciphertext bytes. A non-`http(s)`
   URL is reported as *unreachable*: local-dev media mode answers with
   `hushh://download…`, which no HTTP client can read, and pretending otherwise
   would produce a silent failure. The transferred length is compared with
   `byteLength` and a mismatch is a failure, not a warning.
4. **Parse.** The bytes are decoded as UTF-8 JSON and validated with
   `EncryptedEnvelopeSchema`. Any other payload is a failure.
5. **Is this Drop for this device?** `envelope.wrappedKeys` is checked for the
   local device id (`CryptoAdapter.currentDeviceId()`). If the key is absent the
   Drop is **not available for this device** and nothing is downloaded further.
   This is the honest answer for Drops *we* sent: the sender wraps for the
   recipient's devices, so a sent Drop cannot be played back on the sender's
   device. (Screens therefore do not render a play affordance for sent Drops, and
   there is no dead button.)
6. **Sender bundle.** `getPreKeyBundle(message.senderId)`
   (`GET /v1/devices/prekeys/:userId`) returns that user's device bundles.
7. **Decrypt.** `CryptoAdapter.decryptVoice(envelope, senderDevice)`.
   - The AAD binds the sender's *device* identity fingerprint, and the pre-key
     bundle returns every device of the user, so a verified contact fingerprint
     (when the user has done Trust Check) is tried first; otherwise each device is
     tried and the first that authenticates wins. If none do, the failure is
     reported — there is no retry-forever loop and no fallback.
   - The XChaCha20-Poly1305 tag is the real integrity check on the ciphertext.
     The server's `checksumSha256` is not verified client-side: this build of
     React Native has no WebCrypto `subtle`, so a fake digest would be worse than
     no digest. See "Known limitations".
8. **Stage.** The plaintext is written to exactly one temporary file inside
   `FileSystem.cacheDirectory` (`expo-file-system`'s `Paths.cache`), named
   `hushh-drop-plaintext-<messageId>-<uuid>.m4a`. The extension matches the
   recorder preset so the player can decode what was actually recorded.
9. **Play.** `expo-audio`'s `createAudioPlayer({ uri })` plays that local file
   with `updateInterval: 100` so the waveform progress is smooth.

No plaintext ever returns to the caller as a durable value: the `Uint8Array` is a
local that goes out of scope in `prepareDropPlayback`.

## Temporary-file cleanup

The plaintext file is the *only* durable artifact of playback, and it is deleted
on every path:

| Trigger | Where |
|---|---|
| playback reaches the end | `useDropPlayback` `onStatus` → `release()` |
| the hook unmounts / the row or screen leaves | `useDropPlayback` unmount effect → `release()` |
| the message changes under the hook | `useDropPlayback` message effect → `release()` |
| the app goes to the background | `AppState` listener → `release()` |
| an error at any step (download, parse, decrypt, write, player error) | `useDropPlayback` `prepareAndPlay` catch → `deletePlaintextFile` + `release()` |
| a request is superseded by a newer one | `prepareAndPlay` run guard → `deletePlaintextFile` |
| a partial write fails | `writePlaintextFile` catch deletes the file it created |
| a process that was killed left a file behind | `purgeStalePlaintextFiles()` on next launch |

How the guarantee is enforced mechanically:

- Every created file is tracked in a module-level `liveFiles` set
  (`playback.ts`) from the moment it is written.
- `release()` clears its refs (`playerRef`, `uriRef`, status subscription, run
  token) **before** deleting, so a superseded session can never remove the file a
  newer session is playing. `release()` is idempotent and awaited by every path.
- `deletePlaintextFile(uri)` is idempotent and never throws: it removes the path
  from `liveFiles`, then deletes it only if it still exists.
- `purgeStalePlaintextFiles()` runs at most once per process, lists
  `Paths.cache`, and deletes every file with the `hushh-drop-plaintext-` prefix
  that is not in `liveFiles`. It is the backstop for a process the OS killed.
- Decrypted audio is only ever written to the **cache** directory, never to the
  document directory, so it is not backed up or restored to a new device.

## Screen states

`useDropPlayback` exposes one phase per Drop; the screens map it to copy:

| Phase | Meaning | UI |
|---|---|---|
| `idle` | nothing staged | play button at position 0 |
| `loading` | fetching / verifying / decrypting / writing | "downloading and decrypting…", controls disabled |
| `playing` | audible | play/pause + waveform progress + rate |
| `paused` | staged and stopped | same controls, resume on tap |
| `expired` | `expiresAt` passed | "expired"; no download attempted |
| `unavailable` | no wrapped key for this device | "not available for this device"; controls hidden |
| `consumed` | a play-once Drop was played to the end and deleted | "played once · deleted" |
| `error` | anything else | the real reason + a `retry` affordance |

## Progress, rates and seek

- `progress = positionMs / durationMs` drives `Waveform` (`progress` prop) and
  `PlaybackControls` (which embeds the waveform). `durationMs` comes from the
  player as soon as it knows it, and falls back to `message.durationMs` until then.
- Rates cycle `1 → 1.25 → 1.5 → 2` and are applied immediately with
  `AudioPlayer.setPlaybackRate`; the chosen rate survives a pause/resume within a
  session.
- Seek maps a 0..1 gesture to `AudioPlayer.seekTo(progress × duration)`.

## Audio focus

- **App backgrounded** (`AppState`): playback stops, the player is removed and the
  plaintext file is deleted. `shouldPlayInBackground` is `false`, and there is no
  lock-screen media session.
- **A call starts** (`call.incoming` / `call.accepted` on the realtime socket, and
  independently via the OS with `interruptionMode: 'doNotMix'`): playback pauses
  but the staged file is kept so the Drop can be resumed after the call.
- **Another Drop starts playing** (in-app focus): the previous owner is asked to
  `yield()` and pauses, so two voices never overlap
  (`claimAudioFocus` / `releaseAudioFocus` in `playback.ts`).
- `allowsRecording` stays `false` during playback, so playing a Drop never opens
  the microphone.

## Play-once and receipts

- When a Drop with `playOnce: true` plays to the end, `deleteMessage(id)` is
  called once and the Drop is marked consumed locally (`consumed` state). A second
  play is not offered even if the delete fails: the local mark stands, because the
  Drop must not play twice on this device.
- When playback reaches the end, a `played` receipt is sent (best effort; a
  failure never breaks playback or the local state). Unread marking (`read`) stays
  on the existing tap-to-mark-read behaviour in both screens.
- Expiry is checked before every play attempt and also drives the *expired* state
  as soon as `expiresAt` passes.

## Known limitations

1. **Ciphertext checksum is not verified client-side.** WebCrypto `subtle` is not
   available in this React Native runtime, so the AEAD tag is the integrity
   boundary. `byteLength` is checked; a full SHA-256 check needs a native module
   or a JS implementation.
2. **Sender device is inferred.** Multi-device senders are handled by trying the
   pre-key bundle's devices (verified fingerprint first) rather than a
   sender-device id in the envelope, because `Message` does not carry one.
3. **Sent Drops cannot be played back.** The sender only wraps the content key for
   the recipient's devices, so a sent Drop has no wrapped key for the sender's
   device. This is intentional (the sender cannot re-read its own Drop) and is
   shown as "encrypted for the recipient" instead of a dead button.
4. **Local media mode is unusable from the app.** With the API in local media
   mode the presigned URL is `hushh://download…`; the client reports it as
   unreachable. Real deployments use the S3 presigned URL.
5. **Play-once consumption is per-install.** The `consumed` mark is in memory; if
   the app is killed between the delete and a re-fetch of the list, the Drop shows
   as playable again and the play attempt fails honestly with "not available".
   A persisted marker would need a new table or an outbox row, which is outside
   this change.
6. **Waveform is the sender's recorded envelope shape.** Values come from
   `message.waveform`; a live playhead from decoded samples
   (`useAudioSampleListener`) is not wired in.

## Verifying

```
node node_modules/typescript/bin/tsc --noEmit -p apps/mobile/tsconfig.json
```

Device verification still requires two physical Android devices (see
`docs/IMPLEMENTATION_STATUS.md`): the server-side API, outbox and cryptography are
tested, and the client path above is real code, but no two-device playback test has
been executed yet.