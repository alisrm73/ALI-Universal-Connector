package io.ali.universalconnector.androidhost

/**
 * Host-app supplied implementation of an authorized Android MCP session.
 *
 * Implementations own platform-specific service binding, trust decisions,
 * session lifecycle, and JSON-RPC exchange. The default implementation denies
 * all session operations until a host app explicitly supplies one.
 */
/**
 * Maps Android's declared Messenger transport identifier to the MCP protocol
 * understood by the connector trust store and session transport. The original
 * declaration remains unchanged in discovery metadata.
 */
internal object AndroidMcpProtocol {
    fun normalize(protocol: String): String = when (protocol) {
        "android-messenger-mcp" -> "mcp"
        "mcp", "ali-qx" -> protocol
        else -> throw IllegalArgumentException("Unsupported Android MCP protocol.")
    }
}

interface AndroidMcpSessionHost {
    fun openSession(serverId: String, protocol: String): Map<String, Any?>
    fun exchange(serverId: String, sessionId: String, request: Map<String, Any?>): Map<String, Any?>
    fun closeSession(serverId: String, sessionId: String)
}

object UnavailableAndroidMcpSessionHost : AndroidMcpSessionHost {
    private fun unavailable(): Nothing = throw UnsupportedOperationException(
        "No authorized Android MCP session host is configured."
    )

    override fun openSession(serverId: String, protocol: String): Map<String, Any?> = unavailable()

    override fun exchange(
        serverId: String,
        sessionId: String,
        request: Map<String, Any?>
    ): Map<String, Any?> = unavailable()

    override fun closeSession(serverId: String, sessionId: String) = unavailable()
}
