package io.ali.universalconnector.androidhost

/**
 * In-memory ownership registry for the target application's Messenger MCP
 * sessions. Every session is bound to the real sender UID and connector ID.
 */
internal class McpServiceSessionRegistry {
    private data class Owner(val uid: Int, val serverId: String)
    private val sessions = LinkedHashMap<String, Owner>()

    fun register(sessionId: String, uid: Int, serverId: String) {
        require(SESSION_ID_PATTERN.matches(sessionId)) { "Invalid application session ID." }
        require(uid >= 0) { "Invalid caller UID." }
        require(SERVER_ID_PATTERN.matches(serverId)) { "Invalid server ID." }
        check(!sessions.containsKey(sessionId)) { "Application returned a duplicate session ID." }
        sessions[sessionId] = Owner(uid, serverId)
    }

    fun requireOwner(sessionId: String, uid: Int, serverId: String) {
        require(SESSION_ID_PATTERN.matches(sessionId)) { "Invalid session ID." }
        val owner = sessions[sessionId] ?: throw IllegalStateException("MCP session is not open.")
        require(owner.uid == uid && owner.serverId == serverId) {
            "MCP session belongs to a different caller or integration."
        }
    }

    fun remove(sessionId: String, uid: Int, serverId: String) {
        requireOwner(sessionId, uid, serverId)
        sessions.remove(sessionId)
    }

    companion object {
        private val SESSION_ID_PATTERN = Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$")
        private val SERVER_ID_PATTERN = Regex("^[a-z0-9][a-z0-9._-]{1,127}$")
    }
}
