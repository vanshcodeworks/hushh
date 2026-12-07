import { describe, it } from 'vitest';

// Exact gate requested for infrastructure-dependent suites.
const describeDb = describe.skipIf(!process.env.DATABASE_URL);

describeDb('Database security invariants (requires DATABASE_URL)', () => {
  // Deliberately left as todos: verifying these needs a SQL client in the root
  // devDependencies (none is declared there yet) and a migrated database.
  it.todo('no column in users, devices, voice_messages or encrypted_media_objects stores plaintext audio or transcripts');
  it.todo('no column stores private key material; only public keys and fingerprints are persisted');
  it.todo('device_sessions with revoked_at are rejected on the next authenticated request');
  it.todo('expired voice_messages and encrypted_media_objects are removed by the five-minute expiry job');
  it.todo('message_receipts.dedupe_key is unique and duplicate receipts do not create duplicate rows');
});
