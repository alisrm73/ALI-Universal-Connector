package io.ali.universalconnector.androidhost

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class AndroidKeystoreCredentialProviderTest {
    @Test
    fun encryptsRetrievesScopesAndDeletesCredentialOnAndroidRuntime() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val suffix = UUID.randomUUID().toString()
        val preferencesName = "keystore-instrumentation-$suffix"
        val keyAlias = "io.ali.universalconnector.test.$suffix"
        val provider = AndroidKeystoreCredentialProvider(context, preferencesName, keyAlias)
        val reference = "credential:v1:$suffix"
        val secret = byteArrayOf(0, 1, 2, 127, -128, -1)

        try {
            provider.store(reference, "principal:test", "connector:test", "token", secret)
            assertArrayEquals(
                secret,
                provider.retrieve(reference, "principal:test", "connector:test")
            )
            assertNull(provider.retrieve(reference, "principal:other", "connector:test"))
            assertNull(provider.retrieve(reference, "principal:test", "connector:other"))

            provider.delete(reference, "principal:other", "connector:test")
            assertArrayEquals(
                secret,
                provider.retrieve(reference, "principal:test", "connector:test")
            )

            provider.delete(reference, "principal:test", "connector:test")
            assertNull(provider.retrieve(reference, "principal:test", "connector:test"))
        } finally {
            context.getSharedPreferences(preferencesName, android.content.Context.MODE_PRIVATE)
                .edit().clear().commit()
            val keyStore = java.security.KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            keyStore.deleteEntry(keyAlias)
        }
    }
}
