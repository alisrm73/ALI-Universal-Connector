package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.security.MessageDigest

/**
 * Host-owned approval store for explicit HTTPS JSON API contracts.
 * Only endpoint metadata and operation definitions are stored; secrets are forbidden.
 */
class AndroidHttpApiConfigStore(context: Context) {
    private val preferences: SharedPreferences = context.applicationContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE
    )

    data class Profile(val id: String, val name: String, val host: String, val hasBearerAuth: Boolean)

    @Synchronized
    fun approve(rawDefinition: String): Profile {
        require(rawDefinition.isNotBlank() && rawDefinition.toByteArray(Charsets.UTF_8).size <= MAX_PROFILE_BYTES) {
            "API definition must be between 1 byte and 64 KiB."
        }
        val definition = JSONObject(rawDefinition)
        validateKeys(definition, setOf("id", "name", "version", "config", "operations"), "API")
        val id = definition.getString("id")
        val name = definition.getString("name")
        val version = definition.getString("version")
        require(ID_PATTERN.matches(id)) { "Invalid API identifier." }
        require(name.isNotBlank() && name.length <= 128) { "Invalid API display name." }
        require(version.isNotBlank() && version.length <= 32) { "Invalid API version." }

        val config = definition.getJSONObject("config")
        validateKeys(config, setOf("baseUrl"), "API config")
        val baseUrl = config.getString("baseUrl")
        val uri = URI(baseUrl)
        require(uri.scheme == "https" && uri.isAbsolute && uri.rawAuthority != null &&
            uri.userInfo == null && uri.query == null && uri.fragment == null &&
            (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/") &&
            (uri.port == -1 || uri.port == 443)
        ) { "API base URL must use HTTPS on the standard port without embedded credentials, query, or fragment." }
        val host = uri.host?.lowercase()
            ?: throw IllegalArgumentException("API base URL must contain a valid DNS hostname.")
        require(HOST_PATTERN.matches(host) && host.contains('.') &&
            !Regex("^[0-9.]+$").matches(host) &&
            host != "localhost" && !host.endsWith(".local") &&
            !host.endsWith(".localhost") && !host.endsWith(".internal")
        ) { "API hostname must be a public DNS name, not a local host." }

        val operations = definition.getJSONArray("operations")
        require(operations.length() in 1..MAX_OPERATIONS) { "API must define between 1 and $MAX_OPERATIONS operations." }
        val operationIds = mutableSetOf<String>()
        for (index in 0 until operations.length()) {
            val operation = operations.getJSONObject(index)
            validateKeys(
                operation,
                setOf("name", "method", "path", "pathParams", "queryParams", "bodyParam", "inputSchema", "outputSchema", "description"),
                "operation"
            )
            val operationId = operation.getString("name")
            val method = operation.getString("method")
            val path = operation.getString("path")
            require(OPERATION_PATTERN.matches(operationId) && operationIds.add(operationId)) {
                "API operation names must be valid and unique."
            }
            require(method in ALLOWED_METHODS) { "Unsupported HTTP method." }
            require(path.startsWith("/") && !path.startsWith("//") &&
                path.indexOf('\\') < 0 && path.indexOf(0.toChar()) < 0 &&
                !path.contains('#') && !path.contains("://") && !path.contains('?') &&
                path.length <= 2048
            ) { "API operation path is invalid." }
            val pathParams = operation.optJSONArray("pathParams")?.let { params ->
                (0 until params.length()).map { params.getString(it) }
            }.orEmpty()
            val queryParams = operation.optJSONArray("queryParams")?.let { params ->
                (0 until params.length()).map { params.getString(it) }
            }.orEmpty()
            require(pathParams.all { path.contains("{$it}") } &&
                Regex("\\{([A-Za-z][A-Za-z0-9_]*)\\}").findAll(path).map { it.groupValues[1] }.toSet() == pathParams.toSet()
            ) { "API operation path parameters do not match the path template." }
            if (operation.has("bodyParam")) {
                val bodyParam = operation.getString("bodyParam")
                val schema = operation.optJSONObject("inputSchema")
                val bodyType = schema?.optJSONObject("properties")?.optJSONObject(bodyParam)?.optString("type")
                require(PARAMETER_PATTERN.matches(bodyParam) &&
                    method !in setOf("GET", "HEAD", "DELETE") &&
                    bodyParam !in pathParams && bodyParam !in queryParams &&
                    schema?.optString("type") == "object" &&
                    bodyType in setOf("object", "array")
                ) { "API operation bodyParam must reference an object/array input property on a write method." }
            }
            if (operation.has("description")) {
                val description = operation.getString("description")
                require(description.length <= 2048) { "API operation description is too long." }
            }
            if (operation.has("outputSchema")) {
                require(operation.getJSONObject("outputSchema").toString().toByteArray(Charsets.UTF_8).size <= MAX_SCHEMA_BYTES) {
                    "API operation output schema exceeds 16 KiB."
                }
            }
            for (field in listOf("pathParams", "queryParams")) {
                if (operation.has(field)) {
                    val params = operation.getJSONArray(field)
                    val names = mutableSetOf<String>()
                    for (paramIndex in 0 until params.length()) {
                        val param = params.getString(paramIndex)
                        require(PARAMETER_PATTERN.matches(param) && names.add(param)) {
                            "API operation contains an invalid or duplicate $field entry."
                        }
                    }
                }
            }
            if (operation.has("inputSchema")) {
                val schema = operation.getJSONObject("inputSchema")
                require(schema.optString("type") == "object") {
                    "API operation inputSchema must describe a JSON object."
                }
                require(schema.toString().toByteArray(Charsets.UTF_8).size <= MAX_SCHEMA_BYTES) {
                    "API operation input schema exceeds 16 KiB."
                }
            }
        }

        val normalized = JSONObject(definition.toString())
        val existingRaw = preferences.getString(profileKey(id), null)
        if (id in preferences.getStringSet(KEY_IDS, emptySet()).orEmpty() && existingRaw != null) {
            val existingAuth = JSONObject(existingRaw).optJSONObject("config")?.optJSONObject("auth")
            if (existingAuth != null) normalized.getJSONObject("config").put("auth", existingAuth)
        }
        val serialized = normalized.toString()
        val current = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty()
        require(id in current || current.size < MAX_PROFILES) { "The approved API profile limit has been reached." }
        val key = profileKey(id)
        check(preferences.edit()
            .putString(key, serialized)
            .putStringSet(KEY_IDS, current + id)
            .commit()
        ) { "Could not save the approved API profile." }
        return Profile(id, name, host, normalized.getJSONObject("config").has("auth"))
    }

    @Synchronized
    fun setBearerAuth(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid API identifier." }
        val raw = preferences.getString(profileKey(id), null)
            ?: throw IllegalArgumentException("Approved API profile was not found.")
        val definition = JSONObject(raw)
        val reference = "http-api:" + id
        definition.getJSONObject("config").put(
            "auth",
            JSONObject().put("type", "bearer").put("credentialReference", reference)
        )
        check(preferences.edit().putString(profileKey(id), definition.toString()).commit()) {
            "Could not enable bearer authentication for this API."
        }
    }

    @Synchronized
    fun clearBearerAuth(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid API identifier." }
        val raw = preferences.getString(profileKey(id), null) ?: return
        val definition = JSONObject(raw)
        definition.getJSONObject("config").remove("auth")
        check(preferences.edit().putString(profileKey(id), definition.toString()).commit()) {
            "Could not disable bearer authentication for this API."
        }
    }

    @Synchronized
    fun revoke(id: String) {
        require(ID_PATTERN.matches(id)) { "Invalid API identifier." }
        val current = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty()
        if (id !in current) return
        check(preferences.edit()
            .remove(profileKey(id))
            .putStringSet(KEY_IDS, current - id)
            .commit()
        ) { "Could not revoke the approved API profile." }
    }

    @Synchronized
    fun list(): List<Profile> = readDefinitions().map { definition ->
        val uri = URI(definition.getJSONObject("config").getString("baseUrl"))
        Profile(definition.getString("id"), definition.getString("name"), uri.host.lowercase(),
            definition.getJSONObject("config").has("auth"))
    }.sortedBy { it.id }

    /** Returns the exact host-owned definitions consumed by the embedded runtime. */
    @Synchronized
    fun runtimeConfiguration(): Map<String, Any?>? {
        val definitions = readDefinitions()
        if (definitions.isEmpty()) return null
        val hosts = definitions.map {
            URI(it.getJSONObject("config").getString("baseUrl")).host.lowercase()
        }.distinct().sorted()
        val methods = definitions.flatMap { definition ->
            val operations = definition.getJSONArray("operations")
            (0 until operations.length()).map { operations.getJSONObject(it).getString("method") }
        }.distinct().sorted()
        return mapOf(
            "allowedHosts" to hosts,
            "allowedMethods" to methods,
            "apis" to definitions.map { jsonToNative(it) }
        )
    }

    private fun readDefinitions(): List<JSONObject> {
        val ids = preferences.getStringSet(KEY_IDS, emptySet()).orEmpty().toList().sorted()
        require(ids.size <= MAX_PROFILES) { "Stored API profile count exceeds its limit." }
        return ids.map { id ->
            require(ID_PATTERN.matches(id)) { "Stored API profile identifier is invalid." }
            val raw = preferences.getString(profileKey(id), null)
                ?: throw IllegalStateException("Approved API profile record is missing.")
            require(raw.toByteArray(Charsets.UTF_8).size <= MAX_PROFILE_BYTES) {
                "Stored API profile exceeds its size limit."
            }
            JSONObject(raw).also { require(it.getString("id") == id) { "Stored API profile identity mismatch." } }
        }
    }

    private fun profileKey(id: String): String = KEY_PROFILE_PREFIX + MessageDigest.getInstance("SHA-256")
        .digest(id.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    private fun validateKeys(json: JSONObject, allowed: Set<String>, label: String) {
        val keys = json.keys().asSequence().toSet()
        require(keys.all { it in allowed }) { "$label contains an unsupported field; credentials and custom headers are not accepted here." }
    }

    private fun jsonToNative(value: Any?): Any? = when (value) {
        JSONObject.NULL -> null
        is JSONObject -> value.keys().asSequence().associateWith { key -> jsonToNative(value.get(key)) }
        is JSONArray -> (0 until value.length()).map { jsonToNative(value.get(it)) }
        else -> value
    }

    companion object {
        const val PREFERENCES_NAME = "ali_connector_approved_http_apis"
        private const val KEY_IDS = "profile_ids"
        private const val KEY_PROFILE_PREFIX = "profile_"
        private const val MAX_PROFILE_BYTES = 64 * 1024
        private const val MAX_SCHEMA_BYTES = 16 * 1024
        private const val MAX_OPERATIONS = 100
        private const val MAX_PROFILES = 50
        private val ID_PATTERN = Regex("^[a-z0-9][a-z0-9._-]{1,63}$")
        private val OPERATION_PATTERN = Regex("^[a-z][a-zA-Z0-9._-]{0,63}$")
        private val PARAMETER_PATTERN = Regex("^[A-Za-z][A-Za-z0-9_]{0,63}$")
        private val HOST_PATTERN = Regex("^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$", RegexOption.IGNORE_CASE)
        private val ALLOWED_METHODS = setOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE")
    }
}
