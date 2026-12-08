package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject
import java.security.MessageDigest

/** Durable, deny-by-default grants for individual connector operations. */
class AndroidOperationPermissionStore(context: Context) {
    data class Grant(
        val principalId: String,
        val connectorId: String,
        val operation: String,
        val grantedAt: Long
    )

    private val preferences: SharedPreferences = context.applicationContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE
    )

    @Synchronized
    fun has(principalId: String, connectorId: String, operation: String): Boolean {
        validate(principalId, connectorId, operation)
        val raw = preferences.getString(key(principalId, connectorId, operation), null) ?: return false
        return try {
            val record = JSONObject(raw)
            record.getString(KEY_PRINCIPAL) == principalId &&
                record.getString(KEY_CONNECTOR) == connectorId &&
                record.getString(KEY_OPERATION) == operation &&
                record.getLong(KEY_GRANTED_AT) > 0L
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun grant(principalId: String, connectorId: String, operation: String) {
        validate(principalId, connectorId, operation)
        val record = JSONObject()
            .put(KEY_PRINCIPAL, principalId)
            .put(KEY_CONNECTOR, connectorId)
            .put(KEY_OPERATION, operation)
            .put(KEY_GRANTED_AT, System.currentTimeMillis())
        check(preferences.edit().putString(key(principalId, connectorId, operation), record.toString()).commit()) {
            "Could not save the operation permission."
        }
    }

    @Synchronized
    fun revoke(principalId: String, connectorId: String, operation: String) {
        validate(principalId, connectorId, operation)
        check(preferences.edit().remove(key(principalId, connectorId, operation)).commit()) {
            "Could not revoke the operation permission."
        }
    }


    @Synchronized
    fun revokeConnector(connectorId: String) {
        require(connectorId.matches(Regex("^[a-z0-9][a-z0-9._-]{1,63}$"))) {
            "Invalid connector identifier."
        }
        val matching = list().filter { it.connectorId == connectorId }
        if (matching.isEmpty()) return
        val editor = preferences.edit()
        matching.forEach { grant ->
            editor.remove(key(grant.principalId, grant.connectorId, grant.operation))
        }
        check(editor.commit()) { "Could not revoke connector operation permissions." }
    }

    @Synchronized
    fun list(): List<Grant> = preferences.all.entries.mapNotNull { (preferenceKey, value) ->
        if (!preferenceKey.startsWith(GRANT_PREFIX) || value !is String) return@mapNotNull null
        try {
            val record = JSONObject(value)
            val principalId = record.getString(KEY_PRINCIPAL)
            val connectorId = record.getString(KEY_CONNECTOR)
            val operation = record.getString(KEY_OPERATION)
            val grantedAt = record.getLong(KEY_GRANTED_AT)
            validate(principalId, connectorId, operation)
            if (grantedAt <= 0L || preferenceKey != key(principalId, connectorId, operation)) null
            else Grant(principalId, connectorId, operation, grantedAt)
        } catch (_: Exception) {
            null
        }
    }.sortedWith(compareBy<Grant>({ it.connectorId }, { it.operation }, { it.principalId }))

    private fun validate(principalId: String, connectorId: String, operation: String) {
        require(principalId.isNotBlank() && principalId.length <= 128) { "Invalid permission principal." }
        require(connectorId.matches(Regex("^[a-z0-9][a-z0-9._-]{1,63}$"))) { "Invalid connector identifier." }
        require(operation.matches(Regex("^[a-z][a-zA-Z0-9._-]{0,63}$"))) { "Invalid operation identifier." }
    }

    private fun key(principalId: String, connectorId: String, operation: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$principalId|$connectorId|$operation".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return GRANT_PREFIX + digest
    }

    companion object {
        const val PREFERENCES_NAME = "ali_connector_operation_permissions"
        private const val GRANT_PREFIX = "grant_"
        private const val KEY_PRINCIPAL = "principalId"
        private const val KEY_CONNECTOR = "connectorId"
        private const val KEY_OPERATION = "operation"
        private const val KEY_GRANTED_AT = "grantedAt"
    }
}
