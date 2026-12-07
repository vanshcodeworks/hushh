/**
 * Dependency-free base64 helpers that work identically in Node, browsers and Hermes
 * (React Native has no reliable global Buffer/atob).
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const map = new Int16Array(256).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) map[ALPHABET.charCodeAt(i)] = i;
  return map;
})();

function at(bytes: Uint8Array, index: number): number {
  return bytes[index] as number;
}

function charFor(sextet: number): string {
  return ALPHABET[sextet & 63] as string;
}

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (at(bytes, i) << 16) | (at(bytes, i + 1) << 8) | at(bytes, i + 2);
    out += charFor(n >> 18) + charFor(n >> 12) + charFor(n >> 6) + charFor(n);
  }
  const remaining = bytes.length - i;
  if (remaining === 1) {
    const n = at(bytes, i) << 16;
    out += charFor(n >> 18) + charFor(n >> 12) + '==';
  } else if (remaining === 2) {
    const n = (at(bytes, i) << 16) | (at(bytes, i + 1) << 8);
    out += charFor(n >> 18) + charFor(n >> 12) + charFor(n >> 6) + '=';
  }
  return out;
}

export function fromBase64(value: string): Uint8Array {
  const clean = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) {
    throw new Error('invalid base64 input');
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const length = (clean.length * 3) / 4 - pad;
  const out = new Uint8Array(length);
  let outIndex = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length - pad; i++) {
    const v = LOOKUP[clean.charCodeAt(i)] as number;
    if (v < 0) throw new Error('invalid base64 character');
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex++] = (buffer >> bits) & 0xff;
    }
  }
  return out;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export function utf8(value: string): Uint8Array {
  return encoder.encode(value);
}
export function toUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Best-effort zeroization. JavaScript cannot guarantee copies are not retained by the engine. */
export function wipe(bytes: Uint8Array): void {
  bytes.fill(0);
}
