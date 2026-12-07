import { describe, expect, it } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { devices, messages, schema, users } from './schema.js';

describe('database schema', () => {
  it('exports all contract-backed tables', () => {
    expect(Object.keys(schema).length).toBeGreaterThanOrEqual(20);
    expect(getTableName(users)).toBe('users');
    expect(getTableName(devices)).toBe('devices');
    expect(getTableName(messages)).toBe('voice_messages');
  });

  it('never declares a plaintext content column', () => {
    const forbidden = ['plaintext', 'audio', 'private_key', 'secret_key'];
    // Boolean settings such as privacy_settings.transcription_enabled are
    // preferences, not stored message content.
    const allowedSettings = ['transcription_enabled'];
    for (const [name, table] of Object.entries(schema)) {
      const columns = Object.keys((table as unknown as { [key: string]: object })).filter(
        (key) => key !== 'name' && key !== 'dialect',
      );
      for (const column of columns) {
        if (allowedSettings.includes(column)) continue;
        for (const word of forbidden) {
          expect(`${name}.${column}`).not.toContain(word);
        }
      }
    }
  });

  it('never declares a transcript column', () => {
    for (const [name, table] of Object.entries(schema)) {
      const columns = Object.keys((table as unknown as { [key: string]: object })).filter(
        (key) => key !== 'name' && key !== 'dialect',
      );
      for (const column of columns) {
        expect(`${name}.${column}`).not.toBe('transcript');
        expect(`${name}.${column}`).not.toBe('transcription');
      }
    }
  });
});
