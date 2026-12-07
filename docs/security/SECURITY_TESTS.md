# Security Tests

Status legend: ✅ passing now · 🔧 implemented but requires infra · ⛔ required, not yet written.

All tests live in `packages/crypto/src/bundle.test.ts` (pure crypto), `apps/api/tests/` (server), and
`tests/security/` (contract invariants). Run with `pnpm test`.

## Cryptographic tests — ✅ all passing (20)

| Test | Threat covered | Result |
|---|---|---|
| Base64 roundtrip, malformed rejection | parsing of attacker-supplied blobs | ✅ |
| Device identity returns public-only bundle; JSON contains no "private" | T7, T8 | ✅ |
| Identity stable across reloads | T9 key churn behaviour | ✅ |
| `destroyIdentity` deletes material | T7 | ✅ |
| Envelope roundtrip (recipient) | T1, T2 | ✅ |
| Sender decrypts own message | as designed | ✅ |
| Tampered ciphertext rejected | T13 | ✅ |
| Wrong sender fingerprint in AAD rejected | T5 | ✅ |
| No wrapped key for uninvolved device | T14 | ✅ |
| Fresh ciphertext/nonce per message (no reuse) | nonce-reuse class | ✅ |
| Envelope JSON contains no plaintext | T1, T11 | ✅ |
| Handshake signature verify/reject | T5 | ✅ |
| Safety numbers deterministic, symmetric, per-pair | T9 | ✅ |
| TURN credential derivation (server-side only) | T3 | ✅ |
| QR strict parsing (v/kind/fingerprint shape/case) | T9, T10 | ✅ |
| Identity substitution detection via `fingerprintMatches` | T10 | ✅ |

## Server-side tests — 🔧 require the API test harness (`pnpm --filter @hushh/api test`)

| Test | Threat | Note |
|---|---|---|
| Register → login → refresh (rotation) → logout | T6 | implemented |
| Revoked device receives 401 on an authenticated route | T6, T10 | implemented |
| Prekey bundle requires an accepted contact relationship | T10 | implemented |
| Drop creation is idempotent by client UUID (duplicate send does not duplicate) | T12 | implemented |
| Media download-url rejects a non-participant | T14 | implemented |
| Media upload records byteLength + checksum only; no audio columns exist | T1, T2 | schema-level |
| WSS frame validation rejects unknown events; `from` is server-derived | T4 | implemented |
| Ring timeout ends calls in terminal state | stuck-call class | implemented |
| Push payload accepted by `PushPayloadSchema` contains only generic text + opaque id | T11 | contract-level |
| No stack traces in production error responses | info leak | implemented |

## Contract invariant tests — `tests/security/contracts.test.ts`

Run without infrastructure; ⛔ to be written next (raise immediately if a schema gains a plaintext field).

## Not yet covered (acknowledged)

- Physical device testing on two Android devices (calls, widgets, notifications).
- TURN-relay packet capture proving no plaintext media at the relay.
- Independent cryptographic audit of the protocol composition.
- Penetration test of the deployed API.