# Cryptography Decision

Status: decided and implemented. No independent security audit has been performed on HUSHH.

## Options evaluated

| Option | License | Maintenance | Mobile compatibility | External use | Verdict |
|---|---|---|---|---|---|
| Signal Protocol (`libsignal`, `@signalapp/libsignal-client`) | AGPL-3.0 | active (Signal internal) | Native bindings (Java/Swift/Node), no official RN binding | **Unsupported outside Signal clients** — stated explicitly in the libsignal README: "Use outside of Signal is unsupported ... All APIs and implementations are subject to change without notice." | Not usable for a third-party product without either an AGPL-licensed client or an unsupported dependency. |
| Matrix Rust crypto SDK (`matrix-rust-sdk`) | Apache-2.0 | active | FFI-based; native module work per platform | Designed for Matrix clients; would require significant native glue in RN | Considered later. Not chosen for the first milestone because it couples the protocol to Matrix and requires native FFI work that is out of scope for this milestone. |
| `libsignal-protocol-java` (legacy) | GPL/AGPL | superseded | Java/Android only | deprecated by `libsignal`, unsupported | Rejected. |
| `@noble/*` primitive libraries (curves, ciphers, hashes) | MIT | active, releases signed, Published by paulmillr | Pure TypeScript, works in RN/Hermes after `getRandomValues` polyfill (already added) | Designed as a general-purpose library | **Chosen** — with an explicit application-level protocol design, not a bespoke cipher. |

Sources consulted (verified 2026-12-07):
- <https://github.com/signalapp/libsignal> — "Use outside of Signal is unsupported", AGPLv3.
- <https://github.com/paulmillr/noble-ciphers> — MIT; audited by cure53 (Sept 2024, v1.0.0, [report](https://cure53.de/audit-report_noble-crypto-libs.pdf)); recommends XChaCha20-Poly1305 with 24-byte random nonces.
- <https://paulmillr.com/noble/> — same, plus constant-time caveats for JavaScript.

## Chosen design (what HUSHH actually implements)

An **application-level envelope**, built from audited primitives. It is *not* the Signal Protocol, not a new cipher, and not a ratified protocol of its own.

### Device identity (per device)

- `identityPrivateKey`: 32 random bytes from a CSPRNG.
- `signingPrivateKey`: 32 random bytes, Ed25519.
- `signedPreKeyPublic`: X25519 public key, Ed25519-signed by `signingPrivateKey`.
- one-time prekeys: N X25519 public keys.
- Public fingerprint: `SHA-256(identityPublicKey || signingPublicKey)`, 64 lowercase hex chars. Displayed and compared in Trust Check.
- Storage: private seeds are wrapped by an Android Keystore AES-GCM key via
  `apps/mobile/modules/hushh-native` (a software seed wrapped by a hardware-backed key; Android Keystore
  does not expose non-extractable X25519 keys — see `ANDROID_NATIVE_ARCHITECTURE.md`).

### Attachment (Drop/Ping/Capsule/Wave) encryption

1. `contentKey = random(32)`.
2. `ephemeralPrivate = random(32)`; `ephemeralPublic = X25519(ephemeralPrivate)`.
3. Per recipient device bundle: `salt = ephemeralPublic || recipientIdentityPublicKey`,
   `wrapKey = HKDF-SHA256(X25519(ephemeralPrivate, recipientIdentityPublicKey), salt, info="hushh/v1/key-wrap", 32)`,
   then `wrapped = XChaCha20-Poly1305(wrapKey, wrapNonce, AAD="wrap:<deviceId>")` over `contentKey`.
4. Message `nonce = random(24)`; AAD binds version, sender fingerprint, sorted recipient device ids, ephemeral public key and nonce.
5. `ciphertext = XChaCha20-Poly1305(contentKey, nonce, AAD)(plaintext)`; the wire format stores `nonce || ciphertext`-equivalent base64 fields per `EncryptedEnvelopeSchema`.

XChaCha20-Poly1305 with 24-byte random nonces is exactly the configuration the audited library recommends for random nonces, so there is no nonce-collision pressure from key reuse (single-use content keys also mean key wear-out is not a concern within documented limits).

### Call handshake identity

- Each side signs a call handshake payload with its Ed25519 signing key.
- The DTLS-SRTP fingerprint of the PeerConnection and the verified contact fingerprint are bound in the
  signaling payload; a fingerprint mismatch ends the call with `identity_mismatch`.

### TURN credentials

- Short-lived HMAC-SHA1 time-limited credentials derived from a server-held secret
  (`deriveTurnCredentials`). The permanent TURN secret is never shipped to the client.

## What this design deliberately does NOT provide

1. **No Signal Protocol / no double ratchet.** No per-message forward secrecy, no post-compromise
   security, no deniability. Compromise of a device's identity private key at time T allows decryption
   of all ciphertext addressed to that device captured after T (this is asynchronous E2EE's normal
   posture, but it must be stated).
2. **No group E2EE.** Rooms are metadata + per-message fanout today; `FEATURE_GROUP_CALLS` stays
   disabled until a reviewed design (sender-key or MLS-style) is implemented.
3. **No independent audit.** The `@noble` libraries are audited; HUSHH's protocol composition, the
   Keystore wrapping, the app-side key handling and the backend are not audited by anyone.
4. **JavaScript constant-time caveat.** noble states that JIT/GC make constant time extremely hard in JS.
   Against a remote attacker this is not the primary risk model; against a co-located local attacker it is
   a real limitation.
5. **No metadata protection.** Sender, recipient, timestamps and sizes are visible to the server.

## Conditions under which this must be replaced

- If a supported, License-compatible, React-Native-usable binding of libsignal becomes available
  (AGPL or a commercial agreement), migrating to the double ratchet is the preferred path.
- If the app adds an SFU or server-relayed media, frame-level E2EE (and a group design) must be
  implemented before enabling `FEATURE_GROUP_CALLS`.
- If message sizes grow beyond voice attachments (documents, images), per-key content encryption should
  be re-evaluated for multi-gigabyte integrity pricing.