# Key Management

## Key types

| Key | Purpose | Where generated | Where stored | Rotation |
|---|---|---|---|---|
| Identity private (X25519 seed) | decrypt addressed Drops | device | Android Keystore AES-GCM wrapped seed (`hushh-native`) | on device re-registration; emits `identity.changed` |
| Signing key (Ed25519) | sign call handshakes, sign prekeys | device | same wrapping | with identity |
| Signed prekey (X25519) | recipient key material published to `/devices/prekeys/:userId` | device | same wrapping | on prekey replenish |
| One-time prekeys | envelope key wrapping | device | same wrapping | consumed once, then replenished |
| Content key (per message) | AEAD on audio | device, per message | never persisted | single use |
| Wrap key (per recipient) | encrypt content key | derived HKDF per recipient per message | never persisted | single use |
| JWT access/refresh | API sessions | server | refresh hashed in `device_sessions` | rotated on refresh; revoked on logout/revocation |
| TURN secret | credential derivation | server env only | server | manual rotation |

## Lifecycle

1. **Creation** — onboarding step "device identity": `createDeviceIdentity` wraps seeds via
   `hushh-native` and uploads only public material (identity/signing/signed prekey, fingerprint).
2. **Registration** — device row created; device session issued. `GET /devices` lists all devices;
   revocation requires explicit confirmation `{ "confirmation": "REVOKE" }`.
3. **Consumption** — one-time prekeys are consumed by `/devices/prekeys/:userId` and marked consumed.
4. **Rotation** — re-registering a device creates a new key pair; peers receive `identity.changed` and
   must re-verify. Old ciphertext addressed to the old device stays undecryptable by the new key.
5. **Revocation** — device session revoked immediately; device's prekeys removed; subsequent requests
   from that device get 401. Revoked devices cannot access newly authorized sessions.
6. **Deletion** — `destroyDeviceIdentity` wipes in-memory material and deletes the keystore alias.
   JS zeroization is best-effort (engine may retain copies).

## Multi-device (feature-flagged `FEATURE_MULTIDEVICE`, experimental)

- A new device generates its own keys. Private keys are **never** transferred.
- Linking is via QR (`hushh-device-link`) signed by the existing device's signing key; the new device
  stores the shipped ciphertext keys itself, wrapped by its own Android Keystore key.
- Sender-key/fan-out: messages are encrypted once per recipient device bundle.
- Until this is implemented and tested, using more than one device per account means the second device
  cannot read historical Drops.

## Backups

- No encrypted backup shipment exists yet. Nothing is uploaded to cloud backup.
- When implemented, backup ciphertext must be encrypted by a user-held key and never by a server key.

## What is not implemented (honest)

- No hardware-backed non-extractable X25519 keys (Android Keystore lacks them today).
- No double ratchet / post-compromise security.
- No cross-device key copies.
- No key-escrow recovery: losing the device means losing access to addressed ciphertext.