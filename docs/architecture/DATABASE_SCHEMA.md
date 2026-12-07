# Database Schema (specification)

Implemented with Drizzle ORM in `packages/database`. PostgreSQL. All tables use UUID primary keys
(`crypto.randomUUID()`), `created_at timestamptz not null default now()`, and `updated_at` where mutable.
No column stores plaintext audio, transcripts, or private key material.

| Table | Key columns / constraints |
|---|---|
| `users` | id, username unique, display_name, email unique nullable, email_verified, status, availability, avatar_url, password_hash, created_at, deleted_at |
| `devices` | id (client-generated), user_id FK, name, identity_public_key, signing_public_key, signed_pre_key_public, signed_pre_key_signature, registration_id, fingerprint, verified, revoked_at, last_seen_at |
| `device_sessions` | id, device_id FK, user_id FK, refresh_token_hash, expires_at, revoked_at, created_at |
| `identity_keys` | id, user_id FK, fingerprint, rotated_at, created_at |
| `published_prekeys` | id, device_id FK, key_id, public_key, consumed_at |
| `contacts` | id, owner_id FK, peer_id FK, favourite, local_notes, notifications_muted, verified, verified_fingerprint, last_contact_at, unique(owner_id, peer_id) |
| `contact_requests` | id, from_user_id, to_user_id, fingerprint, message, status enum, created_at |
| `blocked_users` | id, owner_id, blocked_id, created_at, unique(owner_id, blocked_id) |
| `calls` | id, caller_id, callee_id, status, direction, started_at, connected_at, ended_at, duration_seconds, end_reason, peer_fingerprint, identity_verified |
| `call_events` | id, call_id FK, type, payload jsonb (no media), at |
| `voice_messages` | id (client UUID), kind, sender_id, recipient_id, room_id, reply_to_id, object_id FK, duration_ms, waveform jsonb, expires_at, play_once, delivered_at, read_at |
| `message_receipts` | id, message_id FK, user_id, type, at, dedupe_key unique |
| `encrypted_media_objects` | id, owner_id, checksum_sha256, byte_length, content_type, storage_key, status, created_at, consumed_at, expires_at |
| `capsules` | id, sender_id, recipient_id, object_id, deliver_at, timezone, status, expires_at, delivered_at |
| `wave_statuses` | id, author_id, object_id, caption, expires_at, status, view_count |
| `wave_reactions` | id, wave_id, user_id, emoji, unique(wave_id,user_id,emoji) |
| `rooms` | id, name, avatar_url, owner_id, max_members, encryption_ready |
| `room_members` | id, room_id, user_id, role, joined_at, unique(room_id,user_id) |
| `notification_devices` | id, user_id, device_id, token, platform, created_at |
| `privacy_settings` | user_id PK, read_receipts, last_seen, availability, disappearing_default_seconds, allow_address_book_discovery, transcription_enabled, play_receipts, emergency_alerts |
| `abuse_reports` | id, reporter_id, reported_id, reason, details, status, created_at |

## Indexes
- contacts(owner_id), contact_requests(to_user_id,status), voice_messages(recipient_id,created_at desc),
- voice_messages(sender_id,created_at desc), voice_messages(expires_at) for the expiry job,
- encrypted_media_objects(status,expires_at), calls(caller_id,started_at desc), calls(callee_id,started_at desc),
- capsules(deliver_at,status), wave_statuses(author_id,expires_at), room_members(user_id).

## Retention
Expiry job runs every 5 minutes: marks messages/capsules/waves expired, deletes ciphertext objects from storage
and removes metadata where policy permits. Audit rows keep opaque IDs only.
