/** UUID generation. Uses a CSPRNG when the runtime exposes one. */

type CryptoLike = { getRandomValues?: (array: Uint8Array) => Uint8Array };

function randomBytes(length: number): Uint8Array {
  const crypto = (globalThis as unknown as { crypto?: CryptoLike }).crypto;
  if (crypto?.getRandomValues) return crypto.getRandomValues(new Uint8Array(length));
  // Shape-only fallback for devices without a WebCrypto binding. Never used for keys.
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = Math.floor(Math.random() * 256);
  return out;
}

export function uuid(): string {
  const b = randomBytes(16);
  const byte = (index: number): number => b[index] ?? 0;
  b[6] = (byte(6) & 0x0f) | 0x40;
  b[8] = (byte(8) & 0x3f) | 0x80;
  const hex = Array.from(b, (v) => v.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

/** Stable client-generated device id (opaque, never a secret). */
export function newDeviceId(): string {
  return `dev_${uuid().replace(/-/g, '').slice(0, 24)}`;
}
