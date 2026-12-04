package io.ali.universalconnector.androidhost

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * OS-backed credential provider for CredentialVault.
 * AES-256-GCM keys remain in Android Keystore; ciphertext is stored atomically
 * under noBackupFilesDir and is therefore excluded from Android Auto Backup.
 */
class AndroidKeystoreCredentialProvider(
    context: Context,
    namespace: String = DEFAULT_NAMESPACE
) {
    private val appContext = context.applicationContext
    private val namespace = namespace.also {
        require(it.matches(Regex("^[A-Za-z0-9._-]{1,80}$"))) { "Invalid credential namespace." }
    }
    private val recordsDirectory = File(appContext.noBackupFilesDir, "ali-uc-credentials-$namespace")
    private val lock = Any()

    init {
        check(recordsDirectory.isDirectory || recordsDirectory.mkdirs()) {
            "Unable to initialize secure credential storage."
        }
    }

    fun store(reference: String, principalId: String, connectorId: String, secret: ByteArray) {
        requireText(reference, "reference")
        requireText(principalId, "principalId")
        requireText(connectorId, "connectorId")
        require(secret.isNotEmpty() && secret.size <= MAX_SECRET_BYTES) {
            "Credential secret must be between 1 byte and 1 MiB."
        }

        synchronized(lock) {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(keyAlias(reference)))
            val aad = scopeAad(reference, principalId, connectorId)
            try {
                cipher.updateAAD(aad)
                val encrypted = cipher.doFinal(secret)
                val iv = cipher.iv
                require(iv.size == GCM_IV_LENGTH) { "Unexpected Android Keystore IV length." }
                val record = ByteBuffer.allocate(1 + 1 + iv.size + encrypted.size)
                    .put(RECORD_VERSION)
                    .put(iv.size.toByte())
                    .put(iv)
                    .put(encrypted)
                    .array()
                try {
                    val file = atomicFile(reference)
                    var stream: java.io.FileOutputStream? = null
                    try {
                        stream = file.startWrite()
                        stream.write(record)
                        file.finishWrite(stream)
                    } catch (error: Throwable) {
                        if (stream != null) file.failWrite(stream)
                        throw error
                    }
                } finally {
                    record.fill(0)
                    encrypted.fill(0)
                    iv.fill(0)
                }
            } finally {
                aad.fill(0)
            }
        }
    }

    /** Returns null for a missing record or a principal/connector scope mismatch. */
    fun retrieve(reference: String, principalId: String, connectorId: String): ByteArray? {
        requireText(reference, "reference")
        requireText(principalId, "principalId")
        requireText(connectorId, "connectorId")

        synchronized(lock) {
            val file = atomicFile(reference)
            if (!file.baseFile.exists()) return null
            require(file.baseFile.length() <= MAX_RECORD_BYTES) { "Credential record exceeds the 1 MiB limit." }
            val record = file.openRead().use { it.readBytes() }
            try {
                require(record.size <= MAX_RECORD_BYTES) { "Credential record exceeds the 1 MiB limit." }
                require(record.size > 1 + GCM_IV_LENGTH + GCM_TAG_LENGTH) {
                    "Credential record is invalid."
                }
                val buffer = ByteBuffer.wrap(record)
                require(buffer.get() == RECORD_VERSION) { "Unsupported credential record version." }
                val ivLength = buffer.get().toInt() and 0xff
                require(ivLength == GCM_IV_LENGTH && buffer.remaining() > ivLength + GCM_TAG_LENGTH) {
                    "Credential record is invalid."
                }
                val iv = ByteArray(ivLength).also(buffer::get)
                val ciphertext = ByteArray(buffer.remaining()).also(buffer::get)
                val aad = scopeAad(reference, principalId, connectorId)
                try {
                    val cipher = Cipher.getInstance(TRANSFORMATION)
                    cipher.init(
                        Cipher.DECRYPT_MODE,
                        getExistingKey(keyAlias(reference)),
                        GCMParameterSpec(GCM_TAG_LENGTH * 8, iv)
                    )
                    cipher.updateAAD(aad)
                    return try {
                        cipher.doFinal(ciphertext)
                    } catch (_: AEADBadTagException) {
                        null
                    }
                } finally {
                    iv.fill(0)
                    ciphertext.fill(0)
                    aad.fill(0)
                }
            } finally {
                record.fill(0)
            }
        }
    }

    /** Deletes only when the caller can authenticate the stored scope. */
    fun delete(reference: String, principalId: String, connectorId: String) {
        requireText(reference, "reference")
        requireText(principalId, "principalId")
        requireText(connectorId, "connectorId")
        synchronized(lock) {
            val verifiedSecret = retrieve(reference, principalId, connectorId) ?: return
            verifiedSecret.fill(0)
            atomicFile(reference).delete()
            val keyStore = loadKeyStore()
            val alias = keyAlias(reference)
            if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias)
        }
    }

    private fun atomicFile(reference: String): AtomicFile =
        AtomicFile(File(recordsDirectory, sha256(reference) + ".bin"))

    private fun keyAlias(reference: String): String =
        KEY_ALIAS_PREFIX + sha256(namespace + ":" + reference)

    private fun getOrCreateKey(alias: String): SecretKey {
        val keyStore = loadKeyStore()
        (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEY_STORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    private fun getExistingKey(alias: String): SecretKey =
        (loadKeyStore().getKey(alias, null) as? SecretKey)
            ?: throw IllegalStateException("Credential encryption key is unavailable.")

    private fun loadKeyStore(): KeyStore =
        KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }

    private fun scopeAad(reference: String, principalId: String, connectorId: String): ByteArray {
        val output = ByteArrayOutputStream()
        listOf(namespace, reference, principalId, connectorId).forEach { part ->
            val bytes = part.toByteArray(Charsets.UTF_8)
            output.write(ByteBuffer.allocate(4).putInt(bytes.size).array())
            output.write(bytes)
            bytes.fill(0)
        }
        return output.toByteArray()
    }

    private fun sha256(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private fun requireText(value: String, label: String) {
        require(value.isNotBlank()) { label + " is required." }
    }

    companion object {
        const val DEFAULT_NAMESPACE = "default"
        private const val ANDROID_KEY_STORE = "AndroidKeyStore"
        private const val KEY_ALIAS_PREFIX = "ali.uc.credential.v1."
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_IV_LENGTH = 12
        private const val GCM_TAG_LENGTH = 16
        private const val MAX_SECRET_BYTES = 1024 * 1024
        private const val MAX_RECORD_BYTES = MAX_SECRET_BYTES + 1 + 1 + GCM_IV_LENGTH + GCM_TAG_LENGTH
        private const val RECORD_VERSION: Byte = 1
    }
}
