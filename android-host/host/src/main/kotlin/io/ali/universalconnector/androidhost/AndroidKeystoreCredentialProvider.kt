package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Durable credential storage backed by an AES-256 key held by AndroidKeyStore.
 *
 * Ciphertext and non-secret scope metadata are stored in app-private
 * SharedPreferences. Plaintext credential bytes are never persisted.
 */
class AndroidKeystoreCredentialProvider(
    context: Context,
    preferencesName: String = DEFAULT_PREFERENCES_NAME,
    private val keyAlias: String = DEFAULT_KEY_ALIAS
) {
    private val preferences: SharedPreferences =
        context.applicationContext.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)

    @Synchronized
    fun store(
        reference: String,
        principalId: String,
        connectorId: String,
        name: String,
        secret: ByteArray
    ) {
        validateReference(reference)
        validateScope(principalId, connectorId, name)
        require(secret.isNotEmpty()) { "Credential secret must not be empty." }

        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val aad = associatedData(reference, principalId, connectorId, name)
        cipher.updateAAD(aad)
        val ciphertext = cipher.doFinal(secret)

        val record = JSONObject()
            .put("version", RECORD_VERSION)
            .put("principalId", principalId)
            .put("connectorId", connectorId)
            .put("name", name)
            .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("ciphertext", Base64.encodeToString(ciphertext, Base64.NO_WRAP))

        check(preferences.edit().putString(storageKey(reference), record.toString()).commit()) {
            "Secure credential persistence failed."
        }
    }

    @Synchronized
    fun retrieve(reference: String, principalId: String, connectorId: String): ByteArray? {
        validateReference(reference)
        validateScope(principalId, connectorId)

        val encoded = preferences.getString(storageKey(reference), null) ?: return null
        val record = try {
            JSONObject(encoded)
        } catch (_: Exception) {
            throw IllegalStateException("Stored credential record is invalid.")
        }

        if (record.optInt("version", -1) != RECORD_VERSION) return null
        if (record.optString("principalId") != principalId ||
            record.optString("connectorId") != connectorId
        ) return null

        val name = record.optString("name")
        if (name.isBlank()) throw IllegalStateException("Stored credential scope is invalid.")

        return try {
            val iv = Base64.decode(record.getString("iv"), Base64.NO_WRAP)
            val ciphertext = Base64.decode(record.getString("ciphertext"), Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv))
            cipher.updateAAD(associatedData(reference, principalId, connectorId, name))
            cipher.doFinal(ciphertext)
        } catch (_: Exception) {
            throw IllegalStateException("Secure credential decryption failed.")
        }
    }

    @Synchronized
    fun delete(reference: String, principalId: String, connectorId: String) {
        validateReference(reference)
        validateScope(principalId, connectorId)

        val encoded = preferences.getString(storageKey(reference), null) ?: return
        val record = try {
            JSONObject(encoded)
        } catch (_: Exception) {
            throw IllegalStateException("Stored credential record is invalid.")
        }
        if (record.optString("principalId") != principalId ||
            record.optString("connectorId") != connectorId
        ) return

        check(preferences.edit().remove(storageKey(reference)).commit()) {
            "Secure credential deletion failed."
        }
    }

    private fun getOrCreateKey(): SecretKey = synchronized(KEY_LOCK) {
        val keyStore = KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }
        (keyStore.getKey(keyAlias, null) as? SecretKey)?.let { return@synchronized it }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEY_STORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                keyAlias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setKeySize(KEY_SIZE_BITS)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        generator.generateKey()
    }

    private fun associatedData(
        reference: String,
        principalId: String,
        connectorId: String,
        name: String
    ): ByteArray = listOf(RECORD_VERSION.toString(), reference, principalId, connectorId, name)
        .joinToString("\u0000")
        .toByteArray(StandardCharsets.UTF_8)

    private fun storageKey(reference: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(reference.toByteArray(StandardCharsets.UTF_8))
        return STORAGE_PREFIX + digest.joinToString("") { "%02x".format(it) }
    }

    private fun validateReference(reference: String) {
        require(REFERENCE_PATTERN.matches(reference)) { "Invalid credential reference." }
    }

    private fun validateScope(principalId: String, connectorId: String, name: String? = null) {
        require(principalId.isNotBlank() && principalId.length <= MAX_SCOPE_LENGTH) {
            "Invalid credential principal scope."
        }
        require(connectorId.isNotBlank() && connectorId.length <= MAX_SCOPE_LENGTH) {
            "Invalid credential connector scope."
        }
        if (name != null) {
            require(name.isNotBlank() && name.length <= MAX_SCOPE_LENGTH) {
                "Invalid credential name."
            }
        }
    }

    companion object {
        const val DEFAULT_PREFERENCES_NAME = "ali_universal_connector_credentials_v1"
        const val DEFAULT_KEY_ALIAS = "io.ali.universalconnector.credentials.v1"
        private const val ANDROID_KEY_STORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val KEY_SIZE_BITS = 256
        private const val GCM_TAG_LENGTH_BITS = 128
        private const val RECORD_VERSION = 1
        private const val STORAGE_PREFIX = "credential.v1."
        private const val MAX_SCOPE_LENGTH = 256
        private val REFERENCE_PATTERN = Regex("^credential:v1:[A-Za-z0-9-]{16,80}$")
        private val KEY_LOCK = Any()
    }
}
