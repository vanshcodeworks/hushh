import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { fail } from './errors.js';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const HEX_RE = /^[0-9a-fA-F]+$/;

/**
 * Encode bytes as canonical standard base64 (RFC 4648, with padding).
 * No Buffer / atob dependency: safe in Node, browsers and React Native/Hermes.
 */
export function toBase64(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) fail('INVALID_ARGUMENT', 'Expected Uint8Array for base64 encoding');
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64_ALPHABET[b0 >>> 2];
    out += BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >>> 4)];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >>> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64_ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

const B64_VALUES = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i++) B64_VALUES[BASE64_ALPHABET.charCodeAt(i)] = i;

/**
 * Decode strictly canonical standard base64. Rejects whitespace, URL-safe characters,
 * bad padding, non-zero trailing bits and non-canonical encodings.
 */
export function fromBase64(value: unknown): Uint8Array {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0 || !BASE64_RE.test(value)) {
    fail('INVALID_ARGUMENT', 'Invalid base64 input');
  }
  const text = value as string;
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const outLength = (text.length / 4) * 3 - padding;
  const out = new Uint8Array(outLength);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const c0 = text.charCodeAt(i);
    const c1 = text.charCodeAt(i + 1);
    const c2 = text.charCodeAt(i + 2);
    const c3 = text.charCodeAt(i + 3);
    const v0 = B64_VALUES[c0] ?? -1;
    const v1 = B64_VALUES[c1] ?? -1;
    if (v0 < 0 || v1 < 0) fail('INVALID_ARGUMENT', 'Invalid base64 input');
    const last = i + 4 === text.length;
    if (last && padding === 2) {
      if (c2 !== 0x3d || c3 !== 0x3d) fail('INVALID_ARGUMENT', 'Invalid base64 input');
      out[o++] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
    } else if (last && padding === 1) {
      const v2 = B64_VALUES[c2] ?? -1;
      if (v2 < 0 || c3 !== 0x3d) fail('INVALID_ARGUMENT', 'Invalid base64 input');
      out[o++] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
      out[o++] = (((v1 & 0x0f) << 4) | (v2 >>> 2)) & 0xff;
    } else {
      const v2 = B64_VALUES[c2] ?? -1;
      const v3 = B64_VALUES[c3] ?? -1;
      if (v2 < 0 || v3 < 0) fail('INVALID_ARGUMENT', 'Invalid base64 input');
      out[o++] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
      out[o++] = (((v1 & 0x0f) << 4) | (v2 >>> 2)) & 0xff;
      out[o++] = (((v2 & 0x03) << 6) | v3) & 0xff;
    }
  }
  if (toBase64(out) !== text) fail('INVALID_ARGUMENT', 'Non-canonical base64 input');
  return out;
}

/** Unpadded base64url, used only for short-lived TURN credentials. */
export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: unknown): Uint8Array {
  if (typeof value !== 'string' || value.length === 0 || !BASE64URL_RE.test(value) || value.length % 4 === 1) {
    fail('INVALID_ARGUMENT', 'Invalid base64url input');
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const bytes = fromBase64(padded);
  if (toBase64Url(bytes) !== value) fail('INVALID_ARGUMENT', 'Non-canonical base64url input');
  return bytes;
}

/**
 * Length-prefixed, unambiguous encoding of heterogeneous fields. Used for every
 * canonical AAD/fingerprint/signature input so that delimiter injection is impossible.
 */
export function encodeFields(parts: readonly (string | Uint8Array)[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const part of parts) {
    const bytes = typeof part === 'string' ? utf8ToBytes(part) : part;
    if (!(bytes instanceof Uint8Array)) fail('INVALID_ARGUMENT', 'Invalid canonical field');
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, bytes.length, false);
    chunks.push(header, bytes);
  }
  return concatBytes(...chunks);
}

/** SHA-256 of a canonical, sorted map; binds the complete wrappedKeys set into AAD. */
export function canonicalMapDigest(record: Readonly<Record<string, string>>): Uint8Array {
  const keys = Object.keys(record).sort();
  const parts: (string | Uint8Array)[] = ['hushh-map-v1', String(keys.length)];
  for (const key of keys) {
    parts.push(key, record[key] ?? '');
  }
  return sha256(encodeFields(parts));
}

/** Uppercase hex grouped in 4-character blocks for out-of-band comparison. */
export function formatSafetyDigits(bytes: Uint8Array, groups = 10): string {
  const hex = bytesToHex(bytes).toUpperCase();
  const wanted = groups * 4;
  if (hex.length < wanted) fail('INVALID_ARGUMENT', 'Insufficient digest material');
  const trimmed = hex.slice(0, wanted);
  return trimmed.match(/.{1,4}/g)!.join(' ');
}

/** Normalize a displayed safety number/fingerprint to bytes for deterministic hashing. */
export function parseSafetyDigits(display: unknown): Uint8Array {
  if (typeof display !== 'string') fail('INVALID_ARGUMENT', 'Invalid safety number');
  const hex = display.replace(/[\s-]/g, '');
  if (!HEX_RE.test(hex) || hex.length % 2 !== 0 || hex.length === 0) {
    fail('INVALID_ARGUMENT', 'Invalid safety number');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
