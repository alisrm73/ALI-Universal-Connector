package io.ali.connector

import android.test.InstrumentationTestCase

class ActivityLogStoreTest : InstrumentationTestCase() {
    fun testStoresMetadataAndReturnsNewestFirst() {
        val preferencesName = "activity_log_test_" + System.nanoTime()
        val context = instrumentation.targetContext
        val store = ActivityLogStore(context, preferencesName)
        try {
            store.record("permission_granted", "android.sample", "readStatus")
            store.record("operation_succeeded", "android.sample", "readStatus")
            val entries = store.list(2)
            assertEquals(2, entries.size)
            assertEquals("operation_succeeded", entries[0].kind)
            assertEquals("permission_granted", entries[1].kind)
        } finally {
            context.getSharedPreferences(preferencesName, android.content.Context.MODE_PRIVATE).edit().clear().commit()
        }
    }

    fun testRejectsUnrecognizedEventTypes() {
        val preferencesName = "activity_log_invalid_test_" + System.nanoTime()
        val context = instrumentation.targetContext
        val store = ActivityLogStore(context, preferencesName)
        try {
            try {
                store.record("secret_payload", "android.sample", "readStatus")
                fail("Unsupported event type must be rejected.")
            } catch (_: IllegalArgumentException) { }
            assertTrue(store.list().isEmpty())
        } finally {
            context.getSharedPreferences(preferencesName, android.content.Context.MODE_PRIVATE).edit().clear().commit()
        }
    }

    fun testHistoryIsBoundedToFiftyEntries() {
        val preferencesName = "activity_log_bound_test_" + System.nanoTime()
        val context = instrumentation.targetContext
        val store = ActivityLogStore(context, preferencesName)
        try {
            repeat(60) { index -> store.record("operation_succeeded", "android.sample", "operation" + index) }
            assertEquals(50, store.list().size)
            assertEquals("operation59", store.list(1).single().operation)
        } finally {
            context.getSharedPreferences(preferencesName, android.content.Context.MODE_PRIVATE).edit().clear().commit()
        }
    }
}
