package io.hushh.native

import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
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
 * algorithms, and there is no X25519 generator at all. A raw scalar cannot be imported as a
 * usable X25519 key either, because the Keystore exposes no X25519 operation. So a
 * non-extractable X25519 key is not possible on Android today.
 * See `docs/security/KEY_MANAGEMENT.md` ("What is not implemented").
 *
 * The 32-byte seed that derives the X25519 private scalar is therefore generated here and
 * encrypted with an AES-256/GCM/NoPadding key that lives in the Android Keystore. Only the
 * ciphertext (the "wrapped" blob) ever leaves this process.
 *
 * The trade-off is explicit: on a device whose Keystore is not hardware-backed, or while the
 * wrapping key is software-emulated, an attacker with root can extract the wrapping key.
 * `hardwareBacked` reports that honestly so the UI can show it instead of hiding it.
 *
 * WHAT THIS MODULE GUARANTEES
 * ---------------------------
 * - Key bytes are never written to `logcat`, SharedPreferences, a file, or an exception
 *   message.
 * - A plaintext seed exists only for the duration of a single `unwrapSeed` call.
 * - The IV is fresh from `SecureRandom` on every encryption; a (key, IV) pair is never
 *   reused.
 * - `deleteAlias` removes the wrapping key, which permanently destroys the decryptability
 *   of anything it wrapped.
 *
 * WIRE FORMAT of `wrapped` (base64 of the blob):
 *
 *     0x01 || ivLength (1 byte) || iv (ivLength bytes) || ciphertext || tag (16 bytes)
 */
class HushhNativeModule : Module() {

  /** Fresh random material. Never logged, never persisted. */
  private val secureRandom: SecureRandom by lazy { SecureRandom() }

  override fun definition() = ModuleDefinition {
    Name("HushhNative")

    /**
     * Generate (or reuse) the AES-GCM wrapping key for [alias] and return a freshly
     * generated 32-byte seed wrapped with it.
     *
     * The seed is created inside this module with `SecureRandom` and is never persisted in
     * plaintext by it. It reaches JavaScript only through `unwrapSeed`.
     *
     * @param alias Keystore alias, e.g. `hushh.identity.<deviceId>`.
     * @returns `{ wrapped: string, hardwareBacked: boolean }`
     */
    Function("generateWrappedSeed") { alias: String ->
      requireAlias(alias)
      val secretKey = ensureWrappingKey(alias)
      val seed = ByteArray(SEED_SIZE_BYTES).also { secureRandom.nextBytes(it) }
      val wrapped = encryptSeed(secretKey, seed)
      seed.fill(0)
      mapOf(
        "wrapped" to wrapped,
        "hardwareBacked" to isKeystoreKeyHardwareBacked(alias),
      )
    }

    /**
     * Decrypt a wrapped seed produced by `generateWrappedSeed`.
     *
     * The returned base64 is the plaintext seed. It lives in the JS heap for as long as the
     * caller keeps it: JS zeroization is best-effort, which is a documented limitation and
     * not a claim. No copy is kept by this module.
     */
    Function("unwrapSeed") { alias: String, wrapped: String ->
      requireAlias(alias)
      if (wrapped.isEmpty()) {
        throw CodedException("ERR_WRAPPED_SEED_EMPTY", "The wrapped seed is empty.")
      }
      val secretKey = loadWrappingKey(alias) ?: throw CodedException(
        "ERR_ALIAS_NOT_FOUND",
        "No wrapping key exists for this alias. Re-register the device.",
      )
      val plaintext = decryptSeed(secretKey, wrapped)
      val encoded = Base64.encodeToString(plaintext, Base64.NO_WRAP)
      plaintext.fill(0)
      encoded
    }

    /**
     * Destroy the wrapping key for [alias]. Ciphertext wrapped by it becomes permanently
     * undecryptable. Returns `true` when an entry was actually removed.
     */
    Function("deleteAlias") { alias: String ->
      requireAlias(alias)
      val keyStore = androidKeyStore()
      val existed = keyStore.containsAlias(alias)
      if (existed) keyStore.deleteEntry(alias)
      existed
    }

    /**
     * Whether the wrapping key for [alias] is backed by secure hardware (StrongBox or the
     * Trusted Environment). Returns `false` when no key exists yet.
     */
    Function("isHardwareBacked") { alias: String ->
      requireAlias(alias)
      isKeystoreKeyHardwareBacked(alias)
    }

    /**
     * Call audio routing. WebRTC owns the ADM; the app-level AudioManager
     * speaker flag is how Android selects loudspeaker vs earpiece during a
     * MODE_IN_COMMUNICATION session, so JS flips it here and reads it back.
     */
    Function("setSpeakerphoneOn") { on: Boolean ->
      val audio = audioManager()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        audio.setCommunicationDevice(
          if (on) {
            audio.availableCommunicationDevices.firstOrNull { it.type == AudioManager.GET_DEVICE_TYPE_SPEAKER }
          } else {
            audio.availableCommunicationDevices.firstOrNull { it.type == AudioManager.GET_DEVICE_TYPE_BUILTIN_EARPIECE }
          },
        )
      } else {
        @Suppress("DEPRECATION")
        audio.isSpeakerphoneOn = on
      }
      audio.isSpeakerphoneOn
    }

    Function("isSpeakerphoneOn") { ->
      audioManager().isSpeakerphoneOn
    }

    Function("getAudioRoutes") { ->
      val audio = audioManager()
      val routes = mutableListOf<String>()
      if (audio.isSpeakerphoneOn) routes.add("speaker") else routes.add("earpiece")
      if (audio.isBluetoothScoOn || audio.isBluetoothA2dpOn) routes.add("bluetooth")
      routes
    }

    Function("setAudioRoute") { route: String ->
      val audio = audioManager()
      when (route) {
        "speaker" -> {
          @Suppress("DEPRECATION")
          audio.isBluetoothScoOn = false
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.setCommunicationDevice(
              audio.availableCommunicationDevices.firstOrNull { it.type == AudioManager.GET_DEVICE_TYPE_SPEAKER },
            )
          } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = true
          }
        }
        "bluetooth" -> {
          @Suppress("DEPRECATION")
          audio.startBluetoothSco()
          @Suppress("DEPRECATION")
          audio.isBluetoothScoOn = true
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val bt = audio.availableCommunicationDevices.firstOrNull {
              it.type == AudioManager.GET_DEVICE_TYPE_BLE_HEADSET ||
                it.type == AudioManager.GET_DEVICE_TYPE_BLUETOOTH_SCO
            }
            if (bt != null) audio.setCommunicationDevice(bt)
          } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = false
          }
        }
        else -> {
          @Suppress("DEPRECATION")
          audio.isBluetoothScoOn = false
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.setCommunicationDevice(
              audio.availableCommunicationDevices.firstOrNull { it.type == AudioManager.GET_DEVICE_TYPE_BUILTIN_EARPIECE },
            )
          } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = false
          }
        }
      }
      true
    }
  }

  private fun audioManager(): AudioManager =
    appContext.reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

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
   * StrongBox ("SECURITY_LEVEL_STRONGBOX") is the dedicated secure element found on a small
   * number of devices. Trusted Environment is the TEE available on virtually every Android
   * device. Anything else means the key is extractable with root.
   *
   * StrongBox is not requested explicitly: it does not support AES-GCM on every OEM, so
   * asking for it would silently break `generateWrappedSeed` on those devices. Preferring
   * the TEE keeps `hardwareBacked` meaningful instead of aspirational.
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
      // No auth-bound keys: an identity seed must be usable without a biometric prompt
      // while the user is recording a Drop. Auth binding is a plan, not a claim.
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
    return Base64.encodeToString(blob, Base64.NO_WRAP)
  }

  private fun decryptSeed(key: SecretKey, wrapped: String): ByteArray {
    val blob = try {
      Base64.decode(wrapped, Base64.NO_WRAP)
    } catch (error: IllegalArgumentException) {
      throw CodedException(
        "ERR_WRAPPED_SEED_CORRUPT",
        "The wrapped seed is not valid base64.",
        error,
      )
    }
    if (blob.size < 2 + GCM_IV_SIZE_BYTES + GCM_TAG_SIZE_BYTES) {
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
      // Wrong alias, tampered ciphertext, or a re-keyed device: none of these details may
      // reach the error text or the logs.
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
    val info: KeyInfo = try {
      val factory = SecretKeyFactory.getInstance(key.algorithm, ANDROID_KEY_STORE)
      factory.getKeySpec(key, KeyInfo::class.java) as KeyInfo
    } catch (error: GeneralSecurityException) {
      // A keystore that cannot describe its own key is not something to trust.
      return false
    }

    val strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      info.securityLevel == KeyInfo.SECURITY_LEVEL_STRONGBOX
    if (strongBox) return true

    val trustedEnvironment = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      info.securityLevel == KeyInfo.SECURITY_LEVEL_TRUSTED_ENVIRONMENT
    if (trustedEnvironment) return true

    // Below API 31 the deprecated flag is the only signal available.
    @Suppress("DEPRECATION")
    return try {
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

    /** Keystore aliases are ours; keep them boring so no OEM keystore can be confused. */
    val ALIAS_PATTERN = Regex("^[A-Za-z0-9._-]{1,127}$")
  }
}