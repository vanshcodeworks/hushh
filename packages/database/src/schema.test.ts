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
    const forbidden = ['plaintext', 'audio', 'transcript', 'private_key', 'secret_key'];
    for (const [name, table] of Object.entries(schema)) {
      const columns = Object.keys((table as unknown as { [key: string]: object })).filter(
        (key) => key !== 'name' && key !== 'dialect',
      );
      for (const column of columns) {
        for (const word of forbidden) {
          expect(`${name}.${column}`).not.toContain(word);
        }
      }
    }
  });
});
