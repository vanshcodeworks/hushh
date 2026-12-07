/**
 * Stable, non-secret error codes for @hushh/crypto.
 *
 * Error messages are deliberately fixed strings: they never interpolate key bytes,
 * plaintext, envelope contents or user-supplied identifiers. Callers may show or log
 * the code/message safely; they must not attempt to include the failing input.
 */
export type CryptoErrorCode =
  | 'INVALID_ARGUMENT'
  | 'MISSING_KEY'
  | 'KEY_ALREADY_EXISTS'
  | 'IDENTITY_MISMATCH'
  | 'UNSUPPORTED_ALGORITHM'
  | 'DECRYPTION_FAILED'
  | 'SIGNATURE_INVALID'
  | 'STORE_ERROR'
  | 'NOT_FOUND';

export class HushhCryptoError extends Error {
  readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = 'HushhCryptoError';
    this.code = code;
  }

  /** Safe for logging/serialization: contains only the code and a fixed message. */
  toJSON(): { name: string; code: CryptoErrorCode; message: string } {
    return { name: this.name, code: this.code, message: this.message };
  }
}

/** Throw a fixed-message error. Never pass secret material as `message`. */
export function fail(code: CryptoErrorCode, message: string): never {
  throw new HushhCryptoError(code, message);
}
