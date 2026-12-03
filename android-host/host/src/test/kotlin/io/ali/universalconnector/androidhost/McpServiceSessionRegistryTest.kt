package io.ali.universalconnector.androidhost

import org.junit.Assert.assertThrows
import org.junit.Test

class McpServiceSessionRegistryTest {
    @Test
    fun `session is accessible only to its opening caller and integration`() {
        val registry = McpServiceSessionRegistry()
        registry.register("session-1", 10001, "notes.app")

        registry.requireOwner("session-1", 10001, "notes.app")
        assertThrows(IllegalArgumentException::class.java) {
            registry.requireOwner("session-1", 10002, "notes.app")
        }
        assertThrows(IllegalArgumentException::class.java) {
            registry.requireOwner("session-1", 10001, "other.app")
        }
    }

    @Test
    fun `session is removed only after owner validation`() {
        val registry = McpServiceSessionRegistry()
        registry.register("session-1", 10001, "notes.app")

        assertThrows(IllegalArgumentException::class.java) {
            registry.remove("session-1", 10002, "notes.app")
        }
        registry.requireOwner("session-1", 10001, "notes.app")
        registry.remove("session-1", 10001, "notes.app")
        assertThrows(IllegalStateException::class.java) {
            registry.requireOwner("session-1", 10001, "notes.app")
        }
    }

    @Test
    fun `duplicate session IDs are rejected`() {
        val registry = McpServiceSessionRegistry()
        registry.register("session-1", 10001, "notes.app")

        assertThrows(IllegalStateException::class.java) {
            registry.register("session-1", 10001, "notes.app")
        }
    }

    @Test
    fun `invalid caller session and integration identifiers are rejected`() {
        val registry = McpServiceSessionRegistry()

        assertThrows(IllegalArgumentException::class.java) {
            registry.register("bad session", 10001, "notes.app")
        }
        assertThrows(IllegalArgumentException::class.java) {
            registry.register("session-2", -1, "notes.app")
        }
        assertThrows(IllegalArgumentException::class.java) {
            registry.register("session-3", 10001, "Bad App")
        }
    }
}
