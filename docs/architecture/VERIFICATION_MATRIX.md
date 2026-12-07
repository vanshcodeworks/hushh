# Definition of Done — Verification Matrix

Each item below requires evidence (test output, device log, or deployed URL). Code existing is
not evidence. Status is updated by the orchestrator after integration.

| # | Requirement | Evidence required | Status |
|---|---|---|---|
| 1 | Two users can register | integration test with two accounts | not verified |
| 2 | Users can add each other through QR | device test + schema tests | not verified |
| 3 | Identities can be verified | Trust Check test with tampered fingerprint | not verified |
| 4 | Real encrypted 1:1 calls between two networks | two-device test, Wi-Fi ↔ mobile data | not verified |
| 5 | Encrypted Drops can be sent | two-device test + API integration test | not verified |
| 6 | Recipient decrypts and plays a Drop | device test after app restart | not verified |
| 7 | Backend never sees readable audio | storage/log/db security test | not verified |
| 8 | Widget play uses tested playback bridge | device test on launcher widget | not verified |
| 9 | Favourite contact widgets work | device test | not verified |
| 10 | Incoming call notifications within platform limits | device test, backgrounded app | not verified |
| 11 | Voice Pings work | two-device test | not verified |
| 12 | Walkie works | two-device test | not verified |
| 13 | Capsules scheduled and delivered | integration test across restart | not verified |
| 14 | Wave statuses work | two-device test | not verified |
| 15 | Voicemail works | two-device test | not verified |
| 16 | Rooms have reviewed group security | signed security review doc | not verified |
| 17 | Device identity and revocation implemented | integration test, revoked device 401 | not verified |
| 18 | Security Center works | mobile flow test | not verified |
| 19 | Backend deployable through Render CLI | `render blueprints validate` + deployment log | not verified |
| 20 | Codemagic builds signed release APK | Codemagic success + installed APK | not verified |

## Verification commands

```bash
pnpm typecheck
pnpm lint
pnpm test
render blueprints validate --file render.yaml   # if supported by installed CLI
```
