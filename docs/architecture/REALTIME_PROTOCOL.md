# Realtime Protocol (WebSocket)

Endpoint: `/v1/ws`. Authenticate by sending `{ type: "hello", accessToken }` as the first frame.
The server validates the token and device session, then delivers events addressed to that user's active, non-revoked devices.
If authentication is not received within 5 seconds, the socket closes with code 4401.

## Frames

- Server → client: `RealtimeEvent` (see `packages/contracts/src/realtime.ts`). Every event has `eventId`, `at`, `type`.
- Client → server: hello, ack, `call.offer`, `call.answer`, `call.ice_candidate`.
- Client must ack delivered events. Server deduplicates by `eventId`; redelivery after reconnect uses the same `eventId`.

## Event catalogue

`call.incoming`, `call.accepted`, `call.rejected`, `call.ended`, `call.offer`, `call.answer`,
`call.ice_candidate`, `call.reconnect`, `drop.sent`, `drop.delivered`, `drop.read`, `drop.played`,
`drop.expired`, `contact.requested`, `contact.accepted`, `contact.rejected`, `contact.blocked`,
`contact.unblocked`, `identity.changed`, `presence.updated`, `capsule.scheduled`, `capsule.delivered`,
`capsule.cancelled`, `room.invited`, `room.joined`, `room.left`, `room.removed`, `device.revoked`, `wave.posted`.

## Rules

1. No plaintext message content, audio, transcript, SDP with media keys, or encryption keys in signaling payloads.
2. Validate every inbound frame with Zod; reject unknown types.
3. Authorize every call offer/answer/candidate against the call record and participant list.
4. Never trust a `from` field supplied by the client — derive sender identity from the authenticated socket.
5. Ring timeout: 30 s. If no answer, server emits `call.ended` with reason `timeout`.
6. Reconnect: exponential backoff 500 ms → 8 s with jitter; replay unacked events by `eventId`.
7. WebSocket state is ephemeral; Render Key Value may be used for presence and rate limiting, not for message content.
