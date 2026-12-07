# Threat Model

Scope: HUSHH 0.1 (foundation milestone). Assets: recorded voice, transcripts, identity keys,
sessions, contact graph, call metadata.

## Attacker capabilities

| # | Attacker | Capability | Mitigation implemented | Residual risk |
|---|---|---|---|---|
| T1 | Malicious backend / honest-but-compromised API | Reads DB, storage, logs, can modify responses | Server stores only ciphertext + metadata (`encrypted_media_objects`, `voice_messages`); no plaintext fields exist in schema; audio never reaches the API unencrypted | Call metadata, contact graph, timing and IP are visible |
| T2 | Compromised database | Full read of all tables | Same as T1; media download URLs authorized to sender/recipient/member only, ≤5 min expiry | Retention of metadata about who talked to whom |
| T3 | Malicious TURN relay | Sees relayed packets | WebRTC DTLS-SRTP (`crypto suite` per RFC 5764); TURN never terminates media; short-lived HMAC credentials | Call participation and timing visible to relay |
| T4 | Network attacker (MITM, off-path) | Modifies signaling | WSS/TLS; every frame validated with Zod; sender identity derived from the authenticated socket, never from the frame | — |
| T5 | Signaling substitution of identity | Injects a different SDP/fingerprint | Handshake payload is Ed25519-signed by the device signing key; the fingerprint is compared with the verified contact fingerprint from Trust Check; mismatch ends the call with `identity_mismatch` | If the user has never verified a contact, substitution is not detected by the app — the Security Center shows the unverified status |
| T6 | Account takeover | Password + device session theft | bcrypt hashes, JWT access + rotating refresh tokens, device sessions revocable, revoked device → 401 on next request | Weak user passwords; phishing; shared devices |
| T7 | Stolen phone (locked, root not available) | File system access via backup/ADB | Private seeds wrapped in Android Keystore; DB stores metadata only; plaintext audio in app-private dir and removed after playback | Access to cached ciphertext and (unencrypted) local DB metadata |
| T8 | Compromised device (rooted/rooted-kit) | Full app memory access | Reduced plaintext lifetime (decrypt → play → wipe attempt), playback from app-private cache | Once device is compromised, E2EE cannot protect content. We state this plainly. |
| T9 | Fake contact identity | New fingerprint for an existing username | `identity.changed` event; contacts show `fingerprintChanged`; no "verified" badge without comparison; QR parsing is strict | User ignoring the warning |
| T10 | Identity key substitution | A second device publishes a new key | Prekey bundles are per-device and versioned; `identity.changed` is emitted; revoked devices cannot register new sessions | User accepting a new key without verification |
| T11 | Push notification leakage | Payload inspection by app/push provider | Payloads are generic strings plus opaque ids (`PushPayloadSchema`); no audio, transcript, names or keys | Push provider learns that a drop/ping/call happened at time T |
| T12 | Replay attacks | Replaying an API request or a WS event | Client-generated UUID idempotency keys on drops/receipts (`uniqueIndex`), WS eventId dedupe, short-lived media URLs | Duplicate delivery handled; a logged access token replay is bounded by token expiry |
| T13 | Malicious audio files | Sending a corrupt or hostile file to the recipient | AEAD authentication (Poly1305) before decryption; size and checksum validation; only the app's playback pipeline handles decrypted bytes | Device-native audio decoders see the plaintext only after authentication |
| T14 | Unauthorized media access | Guessing or enumerating object ids | Object ids are UUIDv4; presigned URLs require auth; storage keys are not guessable; authorization re-checked per request | — |
| T15 | Metadata / traffic analysis | Watching who calls whom at what time | Not solved. No cover traffic, no sealed sender, no metadata-hiding transport | Explicitly disclosed in the Security Center |
| T16 | Shoulder-surfing / device recording | Physical capture of playback | Not solvable in software. Be honest in one-play consent copy | Explicit limitation |
| T17 | Emergency claim overstatement | User expects guaranteed delivery | No delivery guarantees are claimed; emergency pings are best-effort | Documented in the UI |

## Non-goals

- Anonymity from the server or metadata protection.
- Protection against a fully compromised device.
- Resistance to offline dictionary attacks on very weak passwords (bcrypt cost 12 chosen; password minimum 12 chars).
- Post-compromise secrecy (see CRYPTOGRAPHY_DECISION.md).

## Rules enforced in code review

1. No new plaintext payload field may be added to `packages/contracts`.
2. Logs must not contain tokens, passwords, key material, SDP, or audio (security review checks).
3. Any new "verified" UI state must be backed by a stored fingerprint comparison result.
4. New realtime events must be added to the contract schema and the authorization tests.