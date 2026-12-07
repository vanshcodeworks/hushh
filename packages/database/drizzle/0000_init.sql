-- HUSHH initial schema. Ciphertext is stored only as opaque objects; no column holds plaintext audio.
DO $$ BEGIN
 CREATE TYPE message_kind AS ENUM ('drop','ping','voicemail','capsule','wave','room_drop');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE call_status AS ENUM ('ringing','connecting','connected','reconnecting','ended','missed','declined','busy','failed');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE call_end_reason AS ENUM ('normal','rejected','busy','timeout','network','identity_mismatch','revoked','error');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE contact_request_status AS ENUM ('pending','accepted','rejected','cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE capsule_status AS ENUM ('scheduled','delivered','cancelled','expired','failed');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE wave_status AS ENUM ('active','expired','deleted');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE receipt_type AS ENUM ('delivered','read','played');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE last_seen AS ENUM ('everyone','contacts','nobody');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
 CREATE TYPE availability AS ENUM ('available','busy','offline','hidden');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username varchar(32) NOT NULL,
  display_name varchar(64) NOT NULL,
  email varchar(254),
  email_verified boolean NOT NULL DEFAULT false,
  status varchar(120),
  availability availability NOT NULL DEFAULT 'available',
  avatar_url text,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (username);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS identities (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fingerprint varchar(64) NOT NULL,
  rotated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  id varchar(128) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name varchar(64) NOT NULL,
  platform varchar(16) NOT NULL DEFAULT 'android',
  identity_public_key text NOT NULL,
  signing_public_key text NOT NULL,
  signed_pre_key_public text NOT NULL,
  signed_pre_key_signature text NOT NULL,
  registration_id integer NOT NULL,
  fingerprint varchar(64) NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS devices_user_id_idx ON devices (user_id);

CREATE TABLE IF NOT EXISTS device_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id varchar(128) NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_sessions_device_id_idx ON device_sessions (device_id);

CREATE TABLE IF NOT EXISTS pre_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id varchar(128) NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  key_id integer NOT NULL,
  public_key text NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pre_keys_device_key_idx ON pre_keys (device_id, key_id);

CREATE TABLE IF NOT EXISTS privacy_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  read_receipts boolean NOT NULL DEFAULT false,
  last_seen last_seen NOT NULL DEFAULT 'contacts',
  availability availability NOT NULL DEFAULT 'available',
  disappearing_default_seconds integer NOT NULL DEFAULT 0,
  allow_address_book_discovery boolean NOT NULL DEFAULT false,
  transcription_enabled boolean NOT NULL DEFAULT false,
  play_receipts boolean NOT NULL DEFAULT false,
  emergency_alerts boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  favourite boolean NOT NULL DEFAULT false,
  local_notes text,
  notifications_muted boolean NOT NULL DEFAULT false,
  verified boolean NOT NULL DEFAULT false,
  verified_fingerprint varchar(64),
  last_contact_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_owner_peer_key ON contacts (owner_id, peer_id);
CREATE INDEX IF NOT EXISTS contacts_owner_id_idx ON contacts (owner_id);

CREATE TABLE IF NOT EXISTS contact_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint varchar(64) NOT NULL,
  message varchar(200),
  status contact_request_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_requests_to_user_idx ON contact_requests (to_user_id, status);

CREATE TABLE IF NOT EXISTS blocked_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS blocked_users_owner_blocked_key ON blocked_users (owner_id, blocked_id);

CREATE TABLE IF NOT EXISTS calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status call_status NOT NULL DEFAULT 'ringing',
  direction varchar(16) NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0,
  end_reason call_end_reason,
  peer_fingerprint varchar(64),
  identity_verified boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS calls_caller_id_idx ON calls (caller_id, started_at);
CREATE INDEX IF NOT EXISTS calls_callee_id_idx ON calls (callee_id, started_at);

CREATE TABLE IF NOT EXISTS call_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  type varchar(32) NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  payload jsonb
);
CREATE INDEX IF NOT EXISTS call_events_call_id_idx ON call_events (call_id, at);

CREATE TABLE IF NOT EXISTS encrypted_media_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  byte_length integer NOT NULL,
  checksum_sha256 varchar(64) NOT NULL,
  storage_key text NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  expires_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS media_objects_owner_key_idx ON encrypted_media_objects (owner_id, storage_key);
CREATE INDEX IF NOT EXISTS media_objects_status_idx ON encrypted_media_objects (status, expires_at);

CREATE TABLE IF NOT EXISTS voice_messages (
  id uuid PRIMARY KEY,
  kind message_kind NOT NULL,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES users(id) ON DELETE CASCADE,
  room_id uuid,
  reply_to_id uuid,
  object_id uuid NOT NULL REFERENCES encrypted_media_objects(id) ON DELETE RESTRICT,
  duration_ms integer NOT NULL,
  waveform jsonb NOT NULL,
  play_once boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  read_at timestamptz,
  expires_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS messages_recipient_idx ON voice_messages (recipient_id, created_at);
CREATE INDEX IF NOT EXISTS messages_sender_idx ON voice_messages (sender_id, created_at);
CREATE INDEX IF NOT EXISTS messages_room_idx ON voice_messages (room_id, created_at);
CREATE INDEX IF NOT EXISTS messages_expires_idx ON voice_messages (expires_at);
CREATE INDEX IF NOT EXISTS messages_kind_idx ON voice_messages (kind);

CREATE TABLE IF NOT EXISTS message_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES voice_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type receipt_type NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS message_receipts_dedupe_idx ON message_receipts (message_id, user_id, type);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id uuid NOT NULL REFERENCES voice_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji varchar(8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS capsules (
  id uuid PRIMARY KEY,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_id uuid NOT NULL REFERENCES encrypted_media_objects(id) ON DELETE RESTRICT,
  deliver_at timestamptz NOT NULL,
  timezone varchar(64) NOT NULL DEFAULT 'UTC',
  status capsule_status NOT NULL DEFAULT 'scheduled',
  duration_ms integer NOT NULL,
  waveform jsonb NOT NULL,
  note varchar(120),
  expires_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS capsules_deliver_idx ON capsules (deliver_at, status);

CREATE TABLE IF NOT EXISTS wave_statuses (
  id uuid PRIMARY KEY,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_id uuid NOT NULL REFERENCES encrypted_media_objects(id) ON DELETE RESTRICT,
  caption varchar(120),
  duration_ms integer NOT NULL,
  waveform jsonb NOT NULL,
  status wave_status NOT NULL DEFAULT 'active',
  view_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);
CREATE INDEX IF NOT EXISTS wave_author_idx ON wave_statuses (author_id, expires_at);

CREATE TABLE IF NOT EXISTS wave_recipients (
  wave_id uuid NOT NULL REFERENCES wave_statuses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wave_id, user_id)
);

CREATE TABLE IF NOT EXISTS wave_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wave_id uuid NOT NULL REFERENCES wave_statuses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji varchar(8) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS wave_reactions_unique_idx ON wave_reactions (wave_id, user_id, emoji);

CREATE TABLE IF NOT EXISTS rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(64) NOT NULL,
  avatar_url text,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  max_members integer NOT NULL DEFAULT 8,
  encryption_ready boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role varchar(8) NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS room_members_unique_idx ON room_members (room_id, user_id);

CREATE TABLE IF NOT EXISTS notification_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id varchar(128) NOT NULL,
  token text NOT NULL,
  platform varchar(16) NOT NULL DEFAULT 'android',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_devices_token_idx ON notification_devices (token);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason varchar(32) NOT NULL,
  details varchar(500),
  status varchar(16) NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now()
);