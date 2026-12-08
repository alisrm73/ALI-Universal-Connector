package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject
import java.net.URI
import java.security.MessageDigest

/**
 * Host-owned approval store for explicitly approved remote MCP Streamable HTTP endpoints. Only credential references are persisted; bearer secrets remain in Android Keystore.
 * Only explicit HTTPS endpoint metadata is persisted; credentials and custom headers are rejected.
 */
class AndroidMcpHttpConfigStore(context: Context) {
    private val preferences: SharedPreferences = context.applicationContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE
    )

    data class Profile(val id: String, val name: String, val host: String, val url: String, val hasBearerAuth: Boolean)

    @Synchronized
    fun approve(rawDefinition: String): Profile {
        require(rawDefinition.isNotBlank() &&
            rawDefinition.toByteArray(Charsets.UTF_8).size <= MAX_PROFILE_BYTES) {
            "MCP definition must be between 1 byte and 64 KiB."
        }
        val definition = JSONObject(rawDefinition)
        validateKeys(definition, setOf("id", "name", "version", "config"), "MCP")
        val id = definition.getString("id")
        val name = definition.getString("name")
        val version = definition.getString("version")
        require(ID_PATTERN.matches(id)) { "Invalid MCP server identifier." }
        require(name.isNotBlank() && name.length <= 128) { "Invalid MCP server display name." }
        require(version.isNotBlank() && version.length <= 32) { "Invalid MCP server version." }

        val config = definition.getJSONObject("config")
        validateKeys(config, setOf("url"), "MCP config")
        val url = config.getString("url")
        val uri = URI(url)
        require(uri.scheme == "https" && uri.isAbsolute && uri.rawAuthority != null &&
            uri.userInfo == null && uri.query == null && uri.fragment == null &&
            (uri.port == -1 || uri.port == 443) &&
            !uri.rawPath.isNullOrEmpty() && uri.rawPath.startsWith("/") &&
            !uri.rawPath.startsWith("//") && !uri.rawPath.contains("\\") &&
            !uri.rawPath.contains("\u0000")
        ) { "MCP endpoint must be an HTTPS URL on the standard port without credentials, query, or fragment." }
        val host = uri.host?.lowercase()
            ?: throw IllegalArgumentException("MCP endpoint must contain a valid DNS hostname.")
        require(HOST_PATTERN.matches(host) && host.contains('.') &&
            !Regex("^[0-9.]+$").matches(host) &&
            host != "localhost" && !host.endsWith(".local") &&
            !host.endsWith(".localhost") && !host.endsWith(".internal")
        ) { "MCP hostname must be a public DNS name, not a local host." }

        val normalized = JSONObject()
            .put("id", id)
            .put("name", name)
            .put("version", version)
            .put("config", JSONObject().put("url", uri.toASCIIString()))
        val existingRaw = preferences.getString(profileKey(id), null)
        if (id in preferences.getStringSet(KEY_IDS, emptySet()).orEmpty() && existingRaw != null) {
            val existingDefinition = JSONObject(existingRaw)
            val existingUrl = existingDefinition.optJSONObject("config")?.optString("url")
            require(existingUrl == uri.toASCIIString()) {
                "An approved MCP profile cannot change its endpoint while credentials may be attached. Revoke the old profile first, then approve the new endpoint."
            }
            val existingAuth = existingDefinition.optJSONObject("config")?.optJSONObject("auth")
            if (existingAuth != null) normalized.getJSONObject("config").put("auth", existingAuth)
        }
        val ids = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty()
        require(id in ids || ids.size < MAX_PROFILES) { "The approved MCP server limit has been reached." }
        check(preferences.edit()
            .putString(profileKey(id), normalized.toString())
            .putStringSet(KEY_IDS, ids + id)
            .commit()
        ) { "Could not save the approved MCP server." }
        return Profile(id, name, host, uri.toASCIIString(), normalized.getJSONObject("config").has("auth"))
    }

    @Synchronized
    fun setBearerAuth(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid MCP server identifier." }
        val raw = preferences.getString(profileKey(id), null)
            ?: throw IllegalArgumentException("Approved MCP server was not found.")
        val definition = JSONObject(raw)
        definition.getJSONObject("config").put(
            "auth",
            JSONObject().put("type", "bearer").put("credentialReference", "mcp-http:" + id)
        )
        check(preferences.edit().putString(profileKey(id), definition.toString()).commit()) {
            "Could not enable bearer authentication for this MCP server."
        }
    }

    @Synchronized
    fun clearBearerAuth(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid MCP server identifier." }
        val raw = preferences.getString(profileKey(id), null) ?: return
        val definition = JSONObject(raw)
        definition.getJSONObject("config").remove("auth")
        check(preferences.edit().putString(profileKey(id), definition.toString()).commit()) {
            "Could not disable bearer authentication for this MCP server."
        }
    }

    @Synchronized
    fun revoke(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid MCP server identifier." }
        val ids = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty()
        if (id !in ids) return
        check(preferences.edit()
            .remove(profileKey(id))
            .putStringSet(KEY_IDS, ids - id)
            .commit()
        ) { "Could not revoke the approved MCP server." }
    }

    @Synchronized
    fun list(): List<Profile> = readDefinitions().map(::toProfile).sortedBy { it.id }

    /** Returns only explicitly approved definitions and their exact host allowlist. */
    @Synchronized
    fun runtimeConfiguration(): Map<String, Any?>? {
        val definitions = readDefinitions()
        if (definitions.isEmpty()) return null
        val hosts = definitions.map { URI(it.getJSONObject("config").getString("url")).host.lowercase() }
            .distinct().sorted()
        return mapOf(
            "allowedHosts" to hosts,
            "servers" to definitions.map { definition ->
                mapOf(
                    "id" to definition.getString("id"),
                    "name" to definition.getString("name"),
                    "version" to definition.getString("version"),
                    "config" to buildMap<String, Any?> {
                        put("url", definition.getJSONObject("config").getString("url"))
                        val auth = definition.getJSONObject("config").optJSONObject("auth")
                        if (auth != null) {
                            put("auth", mapOf(
                                "type" to auth.getString("type"),
                                "credentialReference" to auth.getString("credentialReference")
                            ))
                        }
                    }
                )
            }
        )
    }

    private fun toProfile(definition: JSONObject): Profile {
        val url = definition.getJSONObject("config").getString("url")
        return Profile(
            definition.getString("id"), definition.getString("name"),
            URI(url).host.lowercase(), url,
            definition.getJSONObject("config").has("auth")
        )
    }

    private fun readDefinitions(): List<JSONObject> {
        val ids = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty().toList().sorted()
        require(ids.size <= MAX_PROFILES) { "Stored MCP server count exceeds its limit." }
        return ids.map { id ->
            require(ID_PATTERN.matches(id)) { "Stored MCP server identifier is invalid." }
            val raw = preferences.getString(profileKey(id), null)
                ?: throw IllegalStateException("Approved MCP server record is missing.")
            require(raw.toByteArray(Charsets.UTF_8).size <= MAX_PROFILE_BYTES) {
                "Stored MCP server definition exceeds its size limit."
            }
            JSONObject(raw).also { require(it.getString("id") == id) { "Approved MCP server identity mismatch." } }
        }
    }

    private fun profileKey(id: String): String = KEY_PROFILE_PREFIX + MessageDigest.getInstance("SHA-256")
        .digest(id.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    private fun validateKeys(json: JSONObject, allowed: Set<String>, label: String) {
        require(json.keys().asSequence().all { it in allowed }) {
            "$label contains an unsupported field; credentials and custom headers are never accepted in definitions."
        }
    }

    companion object {
        const val PREFERENCES_NAME = "ali_connector_approved_mcp_http"
        private const val KEY_IDS = "profile_ids"
        private const val KEY_PROFILE_PREFIX = "profile_"
        private const val MAX_PROFILE_BYTES = 64 * 1024
        private const val MAX_PROFILES = 50
        private val ID_PATTERN = Regex("^[a-z0-9][a-z0-9._-]{1,63}$")
        private val HOST_PATTERN = Regex("^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")
    }
}
