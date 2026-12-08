package io.ali.universalconnector.androidhost

import org.json.JSONArray
import org.json.JSONObject

internal object IntegrationInterfaceDeclarationParser {
    const val METADATA_KEY = "io.ali.universalconnector.interfaces"
    private const val MAX_METADATA_CHARS = 16 * 1024
    private const val MAX_INTERFACES = 20
    private val idPattern = Regex("^[a-z0-9][a-z0-9._-]{1,127}$")
    private val serviceClassPattern = Regex("^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)+$")
    private val supportedProtocols = setOf(
        "mcp-stdio",
        "mcp-streamable-http",
        "https-json",
        "android-messenger-mcp"
    )

    fun parse(
        packageName: String,
        rawMetadata: String?,
        isTrusted: (packageName: String, interfaceId: String, protocol: String) -> Boolean
    ): List<Map<String, Any?>> {
        if (rawMetadata.isNullOrBlank()) return emptyList()
        require(rawMetadata.length <= MAX_METADATA_CHARS) {
            "Integration metadata exceeds $MAX_METADATA_CHARS characters."
        }

        val declarations = JSONArray(rawMetadata)
        require(declarations.length() <= MAX_INTERFACES) {
            "An application may declare at most $MAX_INTERFACES integration interfaces."
        }

        val seen = mutableSetOf<String>()
        return (0 until declarations.length()).map { index ->
            val item = declarations.optJSONObject(index)
                ?: throw IllegalArgumentException("Integration interface at index $index must be an object.")

            val allowedKeys = setOf("id", "protocol", "detail", "serviceClass")
            val keys = item.keys().asSequence().toSet()
            require(keys.all { it in allowedKeys }) {
                "Integration interface at index $index contains an unsupported field."
            }

            val id = item.optString("id", "").trim()
            val protocol = item.optString("protocol", "").trim()
            require(idPattern.matches(id)) { "Integration interface id is invalid." }
            require(seen.add(id)) { "Duplicate integration interface id: $id" }
            require(protocol in supportedProtocols) {
                "Unsupported integration protocol: $protocol"
            }

            val serviceClass = item.optString("serviceClass", "").trim()
            if (protocol == "android-messenger-mcp") {
                require(serviceClassPattern.matches(serviceClass)) {
                    "android-messenger-mcp requires a fully qualified serviceClass."
                }
            } else {
                require(serviceClass.isEmpty()) {
                    "serviceClass is only valid for android-messenger-mcp."
                }
            }

            val detail = item.optString("detail", "").trim()
            require(detail.length <= 512) { "Integration interface detail is too long." }

            // Metadata alone cannot activate a transport without a concrete Android adapter.
            val supportedByAndroidHost = trustStoreProtocolForDeclaration(protocol) != null
            val verifiedByHostPolicy = supportedByAndroidHost &&
                isTrusted(packageName, id, protocol)
            buildMap<String, Any?> {
                put("id", id)
                put("protocol", protocol)
                put("supported", supportedByAndroidHost)
                put("verified", verifiedByHostPolicy)
                if (serviceClass.isNotEmpty()) put("serviceClass", serviceClass)
                if (detail.isNotEmpty()) put("detail", detail)
            }
        }
    }
}
