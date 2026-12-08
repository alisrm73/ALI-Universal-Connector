package io.ali.universalconnector.androidhost

import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import android.content.Context
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AndroidHttpApiConfigStoreTest {
    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    private val store by lazy { AndroidHttpApiConfigStore(context) }

    @After
    fun cleanStore() {
        context.getSharedPreferences(
            AndroidHttpApiConfigStore.PREFERENCES_NAME,
            Context.MODE_PRIVATE
        ).edit().clear().commit()
    }

    @Test
    fun approvedDefinitionsAreHostOwnedAndExposeOnlyTheirExactHostsAndMethods() {
        val profile = store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://api.example.test"},"operations":[{"name":"read_status","method":"GET","path":"/status","inputSchema":{"type":"object","properties":{},"additionalProperties":false}},{"name":"create_item","method":"POST","path":"/items","bodyParam":"body","inputSchema":{"type":"object","properties":{"body":{"type":"object"}},"required":["body"],"additionalProperties":false}}]}"""
        )

        assertEquals("sample.api", profile.id)
        assertEquals("api.example.test", profile.host)
        val runtime = store.runtimeConfiguration()
        assertNotNull(runtime)
        assertEquals(listOf("api.example.test"), runtime!!["allowedHosts"])
        assertEquals(listOf("GET", "POST"), runtime["allowedMethods"])
        val apis = runtime["apis"] as List<*>
        assertEquals(1, apis.size)
    }

    @Test
    fun revokingProfileRemovesItFromRuntimeConfiguration() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://api.example.test"},"operations":[{"name":"read_status","method":"GET","path":"/status"}]}"""
        )
        store.revoke("sample.api")
        assertNull(store.runtimeConfiguration())
        assertTrue(store.list().isEmpty())
    }

    @Test(expected = IllegalArgumentException::class)
    fun cleartextHttpEndpointsAreRejected() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"http://api.example.test"},"operations":[{"name":"read_status","method":"GET","path":"/status"}]}"""
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun embeddedCredentialsAreRejected() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://user:pass@api.example.test"},"operations":[{"name":"read_status","method":"GET","path":"/status"}]}"""
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun unknownCredentialAndHeaderFieldsAreRejected() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://api.example.test","headers":{"Authorization":"secret"}},"operations":[{"name":"read_status","method":"GET","path":"/status"}]}"""
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun numericIpEndpointsAreRejected() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://8.8.8.8"},"operations":[{"name":"read_status","method":"GET","path":"/status"}]}"""
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun unsupportedMethodsAreRejected() {
        store.approve(
            """{"id":"sample.api","name":"Sample API","version":"1.0.0","config":{"baseUrl":"https://api.example.test"},"operations":[{"name":"run_shell","method":"CONNECT","path":"/status"}]}"""
        )
    }
}


    @Test
    fun bearerAuthStoresOnlyAnOpaqueCredentialReferenceInTheApiDefinition() {
        store.approve(
            """{"id":"secure.api","name":"Secure API","version":"1.0.0","config":{"baseUrl":"https://api.example.test"},"operations":[{"name":"read_profile","method":"GET","path":"/profile"}]}"""
        )
        store.setBearerAuth("secure.api")
        val profile = store.list().single()
        assertTrue(profile.hasBearerAuth)
        val api = (store.runtimeConfiguration()!!["apis"] as List<*>).single() as Map<*, *>
        val config = api["config"] as Map<*, *>
        val auth = config["auth"] as Map<*, *>
        assertEquals("bearer", auth["type"])
        assertEquals("http-api:secure.api", auth["credentialReference"])
        assertTrue(!auth.values.contains("secret-token"))
        store.clearBearerAuth("secure.api")
        assertTrue(!store.list().single().hasBearerAuth)
    }
