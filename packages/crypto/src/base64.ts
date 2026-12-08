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

// No module-load TextEncoder/TextDecoder: Hermes builds have thrown on
// `new TextEncoder()` before any key was generated, so encode/decode by hand
// (lone surrogates become U+FFFD, exactly like TextEncoder).
export function utf8(value: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : -1;
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        i += 1;
      } else out.push(0xef, 0xbf, 0xbd);
    } else if (code >= 0xdc00 && code <= 0xdfff) out.push(0xef, 0xbf, 0xbd);
    else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}
export function toUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const lead = bytes[i] as number;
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
      out += '�';
      break;
    }
    let cp = lead & (size === 4 ? 0x07 : size === 3 ? 0x0f : 0x1f);
    let valid = true;
    for (let j = 1; j < size; j += 1) {
      const cont = bytes[i + j] as number;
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
