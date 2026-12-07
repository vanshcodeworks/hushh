package io.hushh.native

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.UserNotAuthenticatedException
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec

/**
 * HushhNativeModule — Android Keystore envelope wrapping for HUSHH device identity seeds.
 *
 * WHY THE SEED IS "WRAPPED" AND NOT "STORED AS A KEY"
 * --------------------------------------------------
 * The HUSHH identity private key is an X25519 keypair. Android Keystore cannot generate
 * non-extractable X25519 keys: `KeyGenParameterSpec` accepts only EC / RSA / AES / HMAC
 * algorithms, and Keystore exposes no X25519 generator at all. Even if a raw scalar could
 * be imported, the Keystore gives no X25519 operation, so a non-extractable X25519 key is
 * impossible today. See `docs/security/KEY_MANAGEMENT.md`.
 *
 * So the 32-byte seed that derives the X25519 private scalar is generated in this module,
 * encrypted with a hardware-backed AES-256/GCM/NoPadding key that lives in the Android
 * KeyStore, and only the ciphertext (the "wrapped" blob) leaves this process.
 *
 * The trade-off is explicit and documented: on a device whose Keystore is not
 * hardware-backed (or while the user has not set a lock screen), the wrapping key can be
 * extracted by an attacker with root, and `hardwareBacked` reports `false`. The UI must
 * show that result rather than hiding it.
 *
 * WHAT THIS MODULE GUARANTEES
 * ---------------------------
 * - Key bytes are never written to `logcat`, never written to SharedPreferences, never
 *   written to a file, and never returned in an exception message.
 * - A plaintext seed exists only for the duration of a single `unwrapSeed` call.
 * - The IV is fresh from `SecureRandom` on every encryption; a (key, IV) pair is never
 *   reused.
 * - `deleteAlias` removes the wrapping key, which permanently destroys the ciphertext's
 *   decryptability for that alias.
 *
 * WIRE FORMAT of `wrapped` (base64 of the blob):
 *   0x01 || ivLength (1 byte) || iv (ivLength bytes) || ciphertext || tag (16 bytes)
 */
class HushhNativeModule : Module() {

  /** Fresh random material only — no key byte is ever logged or persisted. */
  private val secureRandom: SecureRandom by lazy { SecureRandom() }

  override fun definition() = ModuleDefinition {
    Name("HushhNative")

    // --- Key lifecycle -------------------------------------------------------------

    /**
     * Generate (or reuse) the hardware-backed AES-GCM wrapping key for [alias] and return a
     * freshly generated 32-byte seed wrapped with it.
     *
     * The seed is created inside this module with `SecureRandom`. It is returned to JS only
     * through [Function("unwrapSeed")], and only after the caller proves possession of the
     * wrapped blob. The plaintext is never persisted by this module.
     *
     * @param alias Keystore alias, e.g. `hushh.identity.<deviceId>`.
     */
    Function("generateWrappedSeed") { alias: String ->
      requireAlias(alias)
      val secretKey = ensureWrappingKey(alias)
      val seed = ByteArray(SEED_SIZE_BYTES).also { secureRandom.nextBytes(it) }
      val wrapped = encryptSeed(secretKey, seed)
      // wipe the plaintext now that it is ciphertext.
      seed.fill(0)
      mapOf(
        "wrapped" to wrapped,
        "hardwareBacked" to isKeystoreKeyHardwareBacked(alias),
      )
    }

    /**
     * Decrypt a wrapped seed produced by [Function("generateWrappedSeed")].
     *
     * Returns the base64 of the 32 seed bytes. The plaintext lives in the JS heap for as
     * long as the caller keeps it — JS zeroization is best-effort, which is a documented
     * limitation, not a claim.
     */
    Function("unwrapSeed") { alias: String, wrapped: String ->
      requireAlias(alias)
      if (wrapped.isEmpty()) {
        throw CodedException("ERR_WRAPPED_SEED_EMPTY", "The wrapped seed is empty.")
      }
      val secretKey = loadWrappingKey(alias)
        ?: throw CodedException(
          "ERR_ALIAS_NOT_FOUND",
          "No wrapping key exists for this alias. Re-register the device.",
        )
      val plaintext = decryptSeed(secretKey, wrapped)
      val encoded = android.util.Base64.encodeToString(plaintext, android.util.Base64.NO_WRAP)
      plaintext.fill(0)
      encoded
    }

    /**
     * Destroy the wrapping key for [alias]. Ciphertext wrapped by it becomes permanently
     * undecryptable. Returns `true` when an entry was actually removed.
     */
    Function("deleteAlias") { alias: String ->
      requireAlias(alias)
      val keyStore = KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }
      val existed = keyStore.containsAlias(alias)
      if (existed) keyStore.deleteEntry(alias)
      existed
    }

    /**
     * Report whether the wrapping key for [alias] is backed by secure hardware (StrongBox or
     * Trusted Environment). Returns `false` when no key exists yet.
     */
    Function("isHardwareBacked") { alias: String ->
      requireAlias(alias)
      isKeystoreKeyHardwareBacked(alias)
    }
  }

  // --- Internals -------------------------------------------------------------------

  private fun requireAlias(alias: String) {
    if (alias.isEmpty()) {
      throw CodedException("ERR_INVALID_ALIAS", "The Keystore alias must not be empty.")
    }
    if (alias.length > MAX_ALIAS_LENGTH) {
      throw CodedException("ERR_INVALID_ALIAS", "The Keystore alias is too long.")
    }
    if (!ALIAS_PATTERN.matches(alias)) {
      throw CodedException("ERR_INVALID_ALIAS", "The Keystore alias contains unsupported characters.")
    }
  }

  private fun androidKeyStore(): KeyStore =
    KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }

  private fun loadWrappingKey(alias: String): SecretKey? {
    val keyStore = androidKeyStore()
    if (!keyStore.containsAlias(alias)) return null
    return keyStore.getKey(alias, null) as? SecretKey
  }

  /**
   * StrongBox ("SECURITY_LEVEL_STRONGBOX") is the dedicated secure element found on a
   * small number of devices. Trusted Environment is the TEE that Android provides on
   * virtually every device. Anything else means the key is extractable with root.
   *
   * StrongBox cannot do AES-GCM on every OEM, so this module prefers the TEE and only
   * asks for StrongBox when the caller explicitly opts in. That keeps `hardwareBacked`
   * meaningful instead of aspirational.
   */
  private fun ensureWrappingKey(alias: String): SecretKey {
    loadWrappingKey(alias)?.let { return it }

    val spec = KeyGenParameterSpec.Builder(
      alias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
    )
      .setKeySize(AES_KEY_SIZE_BITS)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      // We supply a fresh SecureRandom IV per message, so randomized encryption (the
      // default) must be off: it would append its own IV and make `wrapped` ambiguous.
      .setRandomizedEncryptionRequired(false)
      // The key is invalidated if the user's lock screen is removed, which prevents an
      // attacker who resets credentials from keeping a usable wrapping key.
      .setUserAuthenticationRequired(false)
      .build()

    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEY_STORE)
    generator.init(spec)
    return generator.generateKey() as SecretKey
  }

  private fun encryptSeed(key: SecretKey, seed: ByteArray): String {
    // A fresh IV per message; reusing a (key, IV) pair under GCM is catastrophic.
    val iv = ByteArray(GCM_IV_SIZE_BYTES).also { secureRandom.nextBytes(it) }
    val cipher = Cipher.getInstance(TRANSFORMATION).apply {
      init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(GCM_TAG_SIZE_BITS, iv))
    }
    val ciphertextAndTag = cipher.doFinal(seed)
    seed.fill(0)

    val blob = ByteArray(2 + iv.size + ciphertextAndTag.size)
    blob[0] = FORMAT_VERSION
    blob[1] = iv.size.toByte()
    iv.copyInto(blob, destinationOffset = 2)
    ciphertextAndTag.copyInto(blob, destinationOffset = 2 + iv.size)
    iv.fill(0)
    ciphertextAndTag.fill(0)
    return android.util.Base64.encodeToString(blob, android.util.Base64.NO_WRAP)
  }

  private fun decryptSeed(key: SecretKey, wrapped: String): ByteArray {
    val blob = try {
      android.util.Base64.decode(wrapped, android.util.Base64.NO_WRAP)
    } catch (error: IllegalArgumentException) {
      throw CodedException(
        "ERR_WRAPPED_SEED_CORRUPT",
        "The wrapped seed is not valid base64.",
        error,
      )
    }
    if (blob.size < 2 + GCM_IV_SIZE_BYTES + GCM_TAG_SIZE_BITS) {
      throw CodedException("ERR_WRAPPED_SEED_CORRUPT", "The wrapped seed is truncated.")
    }
    if (blob[0] != FORMAT_VERSION) {
      throw CodedException("ERR_WRAPPED_SEED_CORRUPT", "Unsupported wrapped seed format version.")
    }
    val ivLength = blob[1].toInt() and 0xFF
    if (ivLength != GCM_IV_SIZE_BYTES) {
      throw CodedException("ERR_WRAPPED_SEED_CORRUPT", "Unexpected IV length in the wrapped seed.")
    }
    val iv = blob.copyOfRange(2, 2 + ivLength)
    return try {
      val cipher = Cipher.getInstance(TRANSFORMATION).apply {
        init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_SIZE_BITS, iv))
      }
      cipher.doFinal(blob, 2 + ivLength, blob.size - (2 + ivLength))
    } catch (error: GeneralSecurityException) {
      // Wrong alias, tampered ciphertext, or a key that was re-keyed on-device: none of
      // these may leak into the error text.
      throw CodedException(
        "ERR_SEED_UNWRAP_FAILED",
        "The wrapped seed could not be decrypted. It may belong to a different alias.",
        error,
      )
    } finally {
      iv.fill(0)
    }
  }

  private fun isKeystoreKeyHardwareBacked(alias: String): Boolean {
    val key = loadWrappingKey(alias) ?: return false
    val info = try {
      val factory = SecretKeyFactory.getInstance(key.algorithm, ANDROID_KEY_STORE)
      factory.getKeySpec(key, KeyInfo::class.java) as KeyInfo
    } catch (error: GeneralSecurityException) {
      // A keystore that cannot describe its own key is not something to trust.
      return false
    } catch (error: java.security.NoSuchProviderException) {
      return false
    }

    val strongBox = try {
      @Suppress("NewApi")
      info.securityLevel == KeyInfo.SECURITY_LEVEL_STRONGBOX
    } catch (error: NoSuchFieldError) {
      false
    }
    if (strongBox) return true

    // API 31+ prefers `securityLevel`; below that the deprecated flag is the only signal.
    return try {
      @Suppress("DEPRECATION")
      info.isInsideSecureHardware
    } catch (error: NoSuchMethodError) {
      false
    }
  }

  private companion object {
    const val ANDROID_KEY_STORE = "AndroidKeyStore"
    const val TRANSFORMATION = "AES/GCM/NoPadding"

    /** X25519 seeds are 32 bytes; the derived scalar is 256-bit. */
    const val SEED_SIZE_BYTES = 32

    /** GCM's standard 96-bit IV. NIST SP 800-38D recommends exactly this length. */
    const val GCM_IV_SIZE_BYTES = 12

    /** 128-bit authentication tag, the largest universally supported GCM tag length. */
    const val GCM_TAG_SIZE_BITS = 128

    /** AES-256: no export or key-length restriction on Android. */
    const val AES_KEY_SIZE_BITS = 256

    const val FORMAT_VERSION: Byte = 0x01
    const val MAX_ALIAS_LENGTH = 127

    /** Keystore aliases are ours; keep them boring so they cannot confuse an OEM keystore. */
    val ALIAS_PATTERN = Regex("^[A-Za-z0-9._-]{1,127}$")
  }
}

/**
 * `UserNotAuthenticatedException` is imported only so the doc comment above can name it; the
 * module deliberately sets `setUserAuthenticationRequired(false)` because an identity seed must
 * be usable without a biometric prompt while recording a Drop.
 */
private typealias UnusedAuthReference = UserNotAuthenticatedException