package io.ali.connector

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Stores a bounded history of security and operation metadata only. */
class ActivityLogStore(context: Context, preferencesName: String = PREFERENCES_NAME) {
    data class Entry(val kind: String, val connectorId: String, val operation: String, val timestamp: Long)

    private val preferences = context.applicationContext.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)

    @Synchronized
    fun record(kind: String, connectorId: String, operation: String) {
        require(kind in ALLOWED_KINDS) { "Unsupported activity event type." }
        val safeConnector = safeText(connectorId, 128)
        val safeOperation = safeText(operation, 120)
        require(safeConnector.isNotBlank() && safeOperation.isNotBlank()) { "Activity event metadata is incomplete." }
        val entries = readEntries().toMutableList()
        entries.add(0, Entry(kind, safeConnector, safeOperation, System.currentTimeMillis()))
        val array = JSONArray()
        entries.take(MAX_ENTRIES).forEach { entry ->
            array.put(JSONObject()
                .put("kind", entry.kind)
                .put("connectorId", entry.connectorId)
                .put("operation", entry.operation)
                .put("timestamp", entry.timestamp))
        }
        check(preferences.edit().putString(KEY_ENTRIES, array.toString()).commit()) { "Could not save activity history." }
    }

    @Synchronized
    fun list(limit: Int = MAX_ENTRIES): List<Entry> {
        require(limit in 1..MAX_ENTRIES) { "Activity history limit is invalid." }
        return readEntries().take(limit)
    }

    private fun readEntries(): List<Entry> {
        val raw = preferences.getString(KEY_ENTRIES, null) ?: return emptyList()
        return try {
            val array = JSONArray(raw)
            (0 until array.length()).mapNotNull { index ->
                try {
                    val item = array.getJSONObject(index)
                    val kind = item.getString("kind")
                    val connectorId = safeText(item.getString("connectorId"), 128)
                    val operation = safeText(item.getString("operation"), 120)
                    val timestamp = item.getLong("timestamp")
                    if (kind !in ALLOWED_KINDS || connectorId.isBlank() || operation.isBlank() || timestamp <= 0L) null
                    else Entry(kind, connectorId, operation, timestamp)
                } catch (_: Exception) { null }
            }
        } catch (_: Exception) { emptyList() }
    }

    private fun safeText(value: String, maxLength: Int): String =
        value.filterNot { it.isISOControl() }.trim().take(maxLength)

    companion object {
        const val PREFERENCES_NAME = "ali_connector_activity_history"
        private const val KEY_ENTRIES = "events"
        private const val MAX_ENTRIES = 50
        private val ALLOWED_KINDS = setOf(
            "permission_granted", "permission_revoked", "approval_approved", "approval_denied",
            "operation_succeeded", "operation_failed", "trust_approved", "trust_revoked"
        )
    }
}
