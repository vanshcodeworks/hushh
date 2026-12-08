/** Byte/base64 helpers that work in Hermes (no Buffer / btoa dependency). */
import { sha256 } from '@noble/hashes/sha2.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += ALPHABET[b0 >> 2];
    out += ALPHABET[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];
    out += b1 === undefined ? '=' : ALPHABET[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    out += b2 === undefined ? '=' : ALPHABET[b2 & 0x3f];
  }
  return out;
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const strippedLength = clean.replace(/=+$/, '').length;
  if (strippedLength % 4 === 1) throw new Error('Invalid base64 input');
  // 6 bits per character: floor(len * 6 / 8) bytes. Allocating `len` bytes
  // here left trailing zero bytes for every input whose length % 3 !== 0.
  const out = new Uint8Array(Math.floor((strippedLength * 6) / 8));
  let acc = 0;
  let bits = 0;
  let index = 0;
  for (const char of clean) {
    if (char === '=') break;
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error('Invalid base64 input');
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

/** UTF-8 without relying on TextEncoder availability in Hermes. */
export function utf8ToBytes(input: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : -1;
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        i += 1;
      } else {
        // Lone surrogate: encode U+FFFD, exactly like TextEncoder.
        out.push(0xef, 0xbf, 0xbd);
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out.push(0xef, 0xbf, 0xbd);
    } else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}

/** UTF-8 decode without relying on TextDecoder availability in Hermes. */
export function bytesToUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i] ?? 0;
    if (lead < 0x80) {
      out += String.fromCharCode(lead);
      i += 1;
      continue;
    }
    const size = lead > 0xf4 ? 0 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
    if (size === 0) {
      out += '�';
      i += 1;
      continue;
    }
    if (i + size > bytes.length) {
      // Truncated final sequence: one replacement for the whole remainder.
      out += '�';
      break;
    }
    let cp = lead & (size === 4 ? 0x07 : size === 3 ? 0x0f : 0x1f);
    let valid = true;
    for (let j = 1; j < size; j += 1) {
      const cont = bytes[i + j] ?? 0;
      if (cont < 0x80 || cont > 0xbf) {
        valid = false;
        break;
      }
      cp = (cp << 6) | (cont & 0x3f);
    }
    const min = size === 4 ? 0x10000 : size === 3 ? 0x800 : 0x80;
    if (!valid || cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�';
      i += 1;
      continue;
    }
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    } else {
      out += String.fromCharCode(cp);
    }
    i += size;
  }
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * SHA-256 via @noble/hashes (pure JS). Hermes has no WebCrypto `subtle`,
 * so the previous subtle-only implementation threw on device whenever a
 * Drop/Ping checksum was computed.
 */
export async function sha256Base64(bytes: Uint8Array): Promise<string> {
  return bytesToBase64(sha256(bytes));
}
