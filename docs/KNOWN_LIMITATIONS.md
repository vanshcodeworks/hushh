# Known Limitations

This file is intentionally blunt. Anything not implemented or not verified belongs here.
Do not mark a limitation resolved without a test result and a date.

## Current status (2026-12-07)

The project is at the foundation stage. The following are true at this moment:

- No release APK exists. No Codemagic build has been executed.
- No physical Android device testing has been performed.
- No deployed backend exists. Render Blueprint is prepared but no resources have been created.
- No independent security audit has been performed. HUSHH must not be described as
  production-secure or audited.
- The crypto design does not implement the Signal Protocol / double ratchet and therefore does
  not provide post-compromise secrecy or deniability. See `docs/security/CRYPTOGRAPHY_DECISION.md`.
- Group calls (`FEATURE_GROUP_CALLS`) are disabled: P2P WebRTC DTLS-SRTP is not sufficient for
  media passing through an SFU.
- One-play / replay-restricted Drops cannot prevent external recording or another device
  capturing audio. This is a platform limitation, not a cryptographic guarantee.
- Android widget runtimes are isolated: they cannot decrypt or play audio themselves. Widget
  play/reply actions must deep-link into the app and its native playback service.
- Push notifications contain generic text and opaque IDs only; they cannot include message
  content.
- Incoming-call presentation via Android Telecom / full-screen intent depends on OEM battery
  optimization and Android version; it is not guaranteed on every device.
- Without TURN, calls may fail on restrictive NATs. Render web services are not a substitute
  for a UDP TURN server.

## Placeholders to replace as work lands

Each implemented milestone should move its verified items out of this list with a date and a
reference to the test evidence. Unverified items stay here even if code exists.
