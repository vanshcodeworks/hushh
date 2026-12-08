# Voice Message Variants

Last updated: 2026-12-08

The record-and-send flows for the four voice variants — **Pings**, **Voicemail**,
**Wave posting** and **Capsule scheduling** — plus real ping sending from
**Walkie**.

All four variants share **one** record → encrypt → send implementation:
`apps/mobile/src/features/voice-send.ts`. Nothing is duplicated per screen.

## Why one implementation

`app/conversation/[id].tsx` had the only working record + encrypt + outbox flow.
Rather than copying it four times, that flow was lifted verbatim into
`src/features/voice-send.ts` and parameterised:

| Piece | Where it lives |
|---|---|
| `RecordingOptions`, `levelFromMetering`, sample interval | `voice-send.ts` |
| Permission request, metering, waveform, unlock-on-unmount | `useVoiceRecorder` hook |
| Read file → delete file → `adapter.encryptVoice(bytes, bundle.devices)` | `captureEncryptedAudio` |
| `enqueue` + `flushOutbox` + read-back of the row state | `sendVoiceMessage` |
| Presigned upload of ciphertext + `completeUpload` | `uploadEncryptedAudio` |

Each screen therefore contains only variant-specific decisions: who the
recipients are, how long the clip may be, which endpoint is called afterwards,
and what the copy says.

## What each variant does

### Ping (`app/pings.tsx`, new route)

- 2–10 s recording; releasing early cancels the take with an explanation
  instead of sending a stub, and reaching 10 s stops and sends automatically.
- One-tap send: hold the mic, release, done. A visible `send` button also exists
  for the locked/hands-free state.
- `kind: 'ping'`, optional 1-hour expiry via a checkbox (sends `expiresAt`).
- Recipient chosen from `listContacts`; only unblocked contacts are offered.
- Sent pings are listed from `listMessages({ kind: 'ping' })`.

Pings ride the **offline-safe outbox**, so a Ping recorded offline is queued and
sent on reconnect. The list labels each queued row with `deliveryLabel(row)` —
`Queued · waiting for network`, `Uploading encrypted audio…`, `Failed · <reason>`
or `Sent`. A queued Ping is never described as delivered.

### Voicemail (`app/pings.tsx`, same screen)

- `callHistory()` is read for real. A call that was `missed`, or that ended with
  `timeout`/`busy` while incoming, gets a "record a voicemail" offer.
- Tapping the offer loads that caller as the recipient and starts recording
  immediately; the note says whose call it answers.
- `kind: 'voicemail'`, up to 60 s, also queued through the outbox.
- If the caller is not in the circle, the offer is disabled and the row says
  "not in your circle" — the app cannot encrypt to a user it has no contact
  relationship with.

### Capsule (`app/capsules.tsx`)

- Record → pick recipient → pick delivery moment → `createCapsule`.
- Delivery moment is a **simple numeric picker** (days / hours / minutes with
  ± steppers, plus "in 1 hour" and "in 1 week" presets), because
  `@react-native-community/datetimepicker` is **not** installed in this repo and
  no packages may be added for this work. The chosen absolute time and the
  device timezone are shown before scheduling.
- Timezone: `Intl.DateTimeFormat().resolvedOptions().timeZone`. If `Intl` is
  unavailable the screen says `UTC` is being used rather than guessing a zone.
  The field is what `CreateCapsuleRequest.timezone` expects (IANA string) so DST
  shifts stay visible to the user.
- Optional note field (server-side metadata, explicitly labelled as not
  encrypted).
- List / reschedule (+1 week) / cancel are unchanged real service calls.
- **Online only.** The API creates a capsule at request time and requires the
  media object to already be `complete`, so recording is disabled while offline
  and the screen says why instead of accepting audio that could never arrive on
  time.
- If the ciphertext upload succeeds but `createCapsule` fails, the notice says
  exactly that: the audio was uploaded, the capsule was not created, nothing is
  scheduled.

### Wave (`app/wave.tsx`)

- Post: choose eligible contacts → pick expiry (1 h / 6 h / **24 h default** /
  7 d) → optionally caption → record → `createWave`.
- "Eligible" = unblocked contacts from `listContacts`. The server also enforces
  this (only accepted contacts may see a Wave) and caps recipients at 200, which
  the UI mirrors.
- Record is 1–30 s, encrypted for the selected contacts' devices, uploaded as
  ciphertext, then `createWave` with `expiresAt` in the future (the API rejects a
  past expiry).
- Existing list, reactions and delete are unchanged real service calls.
- **Online only.** There is no outbox support for `/wave`, so recording is
  disabled while offline and the screen says so.

### Walkie (`app/walkie.tsx`)

- The live session and its delivery job are still not implemented; the screen
  states the rollout state plainly and starts no microphone session.
- What is now real: hold-to-talk **ping** sending against a chosen contact —
  record, encrypt, `enqueue` with `kind: 'ping'`, honest queue-state labels.
- The shipped alternatives (a real encrypted call, private rooms) are kept.

## Delivery honesty

Two rules are enforced in code, not just in copy:

1. **Plaintext audio never leaves the device.** `captureEncryptedAudio` is the
   only place plaintext bytes exist; they are handed straight to
   `adapter.encryptVoice` and the cache file is deleted immediately. What is
   uploaded is always `JSON.stringify(envelope)` — ciphertext plus opaque
   wrapped keys — and the direct path (`uploadEncryptedAudio`) uses the same
   `getUploadUrl` → PUT → `completeUpload` sequence, checksum and headers as
   `flushOutbox`, so both paths produce byte-identical server-visible objects.
2. **A local queue entry is never delivery.** `sendVoiceMessage` re-reads the row
   with `getOutboxEntry` after the flush and reports the real state. Screens show
   `Queued · waiting for network` (with attempt counts) for unsent rows.

## Screens states

Every screen renders loading, empty, error and offline states through the shared
`useResource` / `LoadingBlock` / `ErrorState` / `EmptyState` helpers, and each
control is either wired to a service call, navigates, or is disabled with an
explanation. Where a variant cannot work offline (Capsule, Wave) the screen says
so inline and disables the recorder rather than silently failing later.

If the crypto adapter is not exposed by a build, `captureEncryptedAudio` throws
and the screens report that nothing was sent — no plaintext fallback path exists.

## Known gaps

- **Wave responses do not match the contract.** `apps/api/src/modules/wave.ts`
  `serialize()` omits `reactionCounts` and `viewed`, which `WaveSchema` requires.
  `listWaves()` therefore fails validation at runtime and the screen shows its
  error state with a retry. `createWave`/`reactToWave` can likewise fail *after*
  the server has stored the change, so `wave.tsx` reports that case separately
  ("may already have been accepted — use reload") instead of claiming failure.
  Fixing the serializer is outside this change's file ownership.
- **No `/v1/wave/:id/view` client.** The API marks a Wave as viewed; no screen
  calls it yet, so `viewCount` stays 0 for the viewer.
- **`/pings` is not linked from Home.** `app/(main)/home.tsx` is outside this
  change's ownership, so `router.push('/pings')` works but nothing navigates
  there yet. `/walkie?contactId=<userId>` preselects a ping target.
- **Capsules have no offline queue.** A recording made offline cannot be
  scheduled; the UI refuses rather than losing the take silently.
- **Timezone is recorded, not converted.** `deliverAt` is an absolute instant;
  the IANA zone is stored for display/DST context only.
- **Device verification is untouched.** Recipients are encrypted for according to
  their prekey bundles; nothing here changes the Trust Check flow.

## Verification performed

- `node node_modules/typescript/bin/tsc --noEmit -p apps/mobile/tsconfig.json`
  — 0 errors (baseline was also 0).
- `expo export --platform android` — succeeds: 2213 modules, 5.6 MB Hermes
  bundle, and the new `/pings` route plus `pings / Voicemail / capsule / walkie`
  copy are present in the bundle.
- `vitest run` in `apps/mobile` — 17/17 pass (the call machine suite).
- No packages installed; `package.json`, `tsconfig.json` and `app.config.ts`
  untouched. Files created or edited: `apps/mobile/src/features/voice-send.ts`,
  `apps/mobile/app/pings.tsx`, `apps/mobile/app/capsules.tsx`,
  `apps/mobile/app/wave.tsx`, `apps/mobile/app/walkie.tsx`, this document.

## Still needs a device

Everything above that touches the microphone (`requestRecordingPermissionsAsync`,
`prepareToRecordAsync`, `record`, file bytes, `setAudioModeAsync`), the metering
driven waveform, and the presigned PUT of real ciphertext needs a physical
Android device with a working `@hushh/crypto` secure keystore, a reachable API,
and two accounts to show a delivered Ping. Typecheck proves the shape, not the
behaviour.