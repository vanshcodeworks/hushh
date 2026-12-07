# Privacy Model

What the server can see vs. what it cannot. This is shown to the user in the Security Center.

## Encrypted (server cannot read)

- Content of every Drop, Ping, Capsule, Wave, voicemail, group voice message.
- Waveforms are metadata; audio is ciphertext.
- Transcripts: generated on-device, stored encrypted locally, deleted independently of audio.
- Call media (DTLS-SRTP).

## Visible to the server (metadata)

| Data | Stored | Justification |
|---|---|---|
| Account: username, display name, avatar URL, email (optional) | `users` | required for discovery and login |
| Device identity public keys and fingerprint | `devices` | required for delivery and Trust Check |
| Contact graph (who added whom, when) | `contacts`, `contact_requests` | required for authorization of Drops/rooms |
| Message metadata: sender, recipient, room, duration (ms), waveform, size, created/delivered/read times, expiry | `voice_messages` | required for delivery, retries, receipts, expiry jobs |
| Call metadata: participants, start/end, duration, status | `calls` | required for call history and ring timeout |
| Media metadata: size, checksum, storage key, owner | `encrypted_media_objects` | required for upload/download |
| Push tokens per device | `notification_devices` | required for notification delivery |
| IP addresses, TLS handshakes, connection times | access logs (not stored in DB) | inherent to any network service |

## Settings defaults (privacy-preserving)

- Read receipts: off, play receipts: off (opt-in).
- `lastSeen`: contacts only.
- Address-book discovery: off. Contacts are added by username/QR by default.
- Transcription: off (explicit opt-in).
- Disappearing Drops: off by default; 1h/24h/7d and manual deletion available.
- Emergency alerts (incl. optional location): off; location permission is never requested by the
  feature's existence.

## Hard rules

- Push payloads contain only a generic sentence and an opaque id.
- The API never receives plaintext audio; no endpoint accepts audio bodies.
- No key material, tokens or audio bytes in logs. Automated checks assert this in tests.
- Audio files exist as plaintext only in the app-private cache, and are removed after playback/expiry.