package io.ali.universalconnector.androidhost

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AndroidMcpHttpConfigStoreTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val store by lazy { AndroidMcpHttpConfigStore(context) }

    @Before
    fun clearStore() {
        context.getSharedPreferences(
            AndroidMcpHttpConfigStore.PREFERENCES_NAME,
            Context.MODE_PRIVATE
        ).edit().clear().commit()
    }

    @After
    fun clearAfter() {
        context.getSharedPreferences(
            AndroidMcpHttpConfigStore.PREFERENCES_NAME,
            Context.MODE_PRIVATE
        ).edit().clear().commit()
    }

    @Test
    fun persistsOnlyExplicitlyApprovedHttpsEndpoint() {
        val profile = store.approve(
            """{"id":"docs.mcp","name":"Docs MCP","version":"1.0.0","config":{"url":"https://mcp.example.com/mcp"}}"""
        )

        assertEquals("docs.mcp", profile.id)
        assertEquals("mcp.example.com", profile.host)
        val runtime = store.runtimeConfiguration()!!
        assertEquals(listOf("mcp.example.com"), runtime["allowedHosts"])
        val servers = runtime["servers"] as List<*>
        assertEquals(1, servers.size)
        assertEquals("https://mcp.example.com/mcp", ((servers[0] as Map<*, *>)["config"] as Map<*, *>)["url"])
    }

    @Test
    fun bearerAuthStoresOnlyScopedCredentialReferenceAndCanBeCleared() {
        store.approve(
            """{"id":"docs.mcp","name":"Docs MCP","version":"1.0.0","config":{"url":"https://mcp.example.com/mcp"}}"""
        )
        store.setBearerAuth("docs.mcp")
        assertThrows(IllegalArgumentException::class.java) {
            store.approve(
                """{"id":"docs.mcp","name":"Docs MCP","version":"1.0.1","config":{"url":"https://other.example.net/mcp"}}"""
            )
        }
        val profile = store.list().single()
        assertEquals(true, profile.hasBearerAuth)
        val runtime = store.runtimeConfiguration()!!
        val servers = runtime["servers"] as List<*>
        val config = (servers.single() as Map<*, *>)["config"] as Map<*, *>
        val auth = config["auth"] as Map<*, *>
        assertEquals("bearer", auth["type"])
        assertEquals("mcp-http:docs.mcp", auth["credentialReference"])
        assertEquals(false, runtime.toString().contains("secret"))

        store.approve(
            """{"id":"docs.mcp","name":"Docs MCP","version":"1.0.0","config":{"url":"https://mcp.example.com/mcp"}}"""
        )
        assertEquals(true, store.list().single().hasBearerAuth)

        store.clearBearerAuth("docs.mcp")
        assertEquals(false, store.list().single().hasBearerAuth)
    }

    @Test
    fun rejectsCredentialsCustomHeadersAndUnsafeDestinations() {
        val invalid = listOf(
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"http://mcp.example.com/mcp"}}""",
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"https://user:pass@mcp.example.com/mcp"}}""",
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"https://mcp.example.com/mcp?token=x"}}""",
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"https://127.0.0.1/mcp"}}""",
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"https://localhost/mcp"}}""",
            """{"id":"docs.mcp","name":"Docs","version":"1","config":{"url":"https://mcp.example.com/mcp","headers":{"Authorization":"Bearer secret"}}}"""
        )
        invalid.forEach { definition ->
            assertThrows(IllegalArgumentException::class.java) { store.approve(definition) }
        }
        assertNull(store.runtimeConfiguration())
    }

    @Test
    fun revocationRemovesEndpointFromRuntimeConfiguration() {
        store.approve(
            """{"id":"docs.mcp","name":"Docs MCP","version":"1.0.0","config":{"url":"https://mcp.example.com/mcp"}}"""
        )
        store.revoke("docs.mcp")
        assertNull(store.runtimeConfiguration())
    }
}
