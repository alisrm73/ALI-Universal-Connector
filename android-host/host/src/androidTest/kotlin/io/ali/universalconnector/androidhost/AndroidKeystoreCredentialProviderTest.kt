package io.ali.universalconnector.androidhost

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import android.content.Context
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class AndroidKeystoreCredentialProviderTest {
    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun encryptsPersistsAndRetrievesOnlyForMatchingScope() {
        val namespace = "test-" + UUID.randomUUID().toString()
        val provider = AndroidKeystoreCredentialProvider(context, namespace)
        val secret = "device-secret-4821".toByteArray(Charsets.UTF_8)
        val reference = "credential:v1:" + UUID.randomUUID().toString()

        provider.store(reference, "principal-a", "mail.connector", secret)

        val recordDirectory = File(context.noBackupFilesDir, "ali-uc-credentials-$namespace")
        val record = recordDirectory.listFiles()?.singleOrNull()
        assertTrue("Encrypted record must be stored under noBackupFilesDir", record?.isFile == true)
        val ciphertext = record!!.readBytes()
        assertFalse("Stored record must not contain plaintext", ciphertext.toString(Charsets.UTF_8).contains("device-secret-4821"))

        val recreatedProvider = AndroidKeystoreCredentialProvider(context, namespace)
        assertArrayEquals(secret, recreatedProvider.retrieve(reference, "principal-a", "mail.connector"))
        recreatedProvider.delete(reference, "principal-b", "mail.connector")
        assertArrayEquals(secret, recreatedProvider.retrieve(reference, "principal-a", "mail.connector"))
        assertNull(recreatedProvider.retrieve(reference, "principal-b", "mail.connector"))
        assertNull(recreatedProvider.retrieve(reference, "principal-a", "calendar.connector"))
    }

    @Test
    fun deleteRemovesCiphertextAndKeystoreKey() {
        val namespace = "test-" + UUID.randomUUID().toString()
        val provider = AndroidKeystoreCredentialProvider(context, namespace)
        val reference = "credential:v1:" + UUID.randomUUID().toString()

        provider.store(reference, "principal-a", "mail.connector", byteArrayOf(1, 2, 3))
        // Deletion must authenticate the same principal and connector scope used to store the secret.
        provider.delete(reference, "principal-a", "mail.connector")

        assertNull(provider.retrieve(reference, "principal-a", "mail.connector"))
        val recordDirectory = File(context.noBackupFilesDir, "ali-uc-credentials-$namespace")
        assertTrue(recordDirectory.listFiles().isNullOrEmpty())
    }

    @Test
    fun rejectsInvalidInputAndNamespace() {
        org.junit.Assert.assertThrows(IllegalArgumentException::class.java) {
            AndroidKeystoreCredentialProvider(context, "../unsafe")
        }
        val provider = AndroidKeystoreCredentialProvider(context, "test-" + UUID.randomUUID().toString())
        org.junit.Assert.assertThrows(IllegalArgumentException::class.java) {
            provider.store("ref", "principal", "connector", byteArrayOf())
        }
        org.junit.Assert.assertThrows(IllegalArgumentException::class.java) {
            provider.store("large-ref", "principal", "connector", ByteArray(1024 * 1024 + 1))
        }
    }
}
