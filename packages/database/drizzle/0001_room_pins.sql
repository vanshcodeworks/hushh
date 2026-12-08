-- Room Drop pins (v2). Per-member receipts already live in message_receipts
-- (one row per user/type) and need no schema change; this only adds the pin.
-- IF NOT EXISTS keeps re-running migrate.ts (which applies every file) a no-op.
ALTER TABLE voice_messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE voice_messages ADD COLUMN IF NOT EXISTS pinned_by uuid REFERENCES users(id) ON DELETE SET NULL;
