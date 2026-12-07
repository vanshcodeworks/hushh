/**
 * Best-effort zeroization of Uint8Array secrets.
 *
 * IMPORTANT LIMITATION: JavaScript does not guarantee memory zeroization. The engine may
 * have copied the bytes (GC, JIT, structured clone, `await` stacks, native bridges).
 * This helper reduces the window in which our own copy is readable but is NOT a
 * hardware-grade wipe. Long-lived secrets belong in the platform keystore; see KEY_MANAGEMENT.md.
 */
export function zeroize(...arrays: readonly (Uint8Array | undefined)[]): void {
  for (const bytes of arrays) {
    if (!bytes) continue;
    try {
      bytes.fill(0);
    } catch {
      // A frozen/typed-array view we cannot write: fail closed (do not throw from cleanup).
    }
  }
}

/** Copy bytes into a fresh buffer so callers can zeroize their own copy independently. */
export function copyBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}
