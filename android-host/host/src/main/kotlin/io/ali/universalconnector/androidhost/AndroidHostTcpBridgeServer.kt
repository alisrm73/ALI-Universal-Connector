package io.ali.universalconnector.androidhost

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.LinkedBlockingQueue
import java.util.UUID
import java.util.concurrent.Semaphore

/**
 * Authenticated, app-local TCP boundary between the embedded Node runtime and
 * the native Android host. It binds only to 127.0.0.1 and accepts one active
 * peer at a time. Discovery, sessions, trust and credentials remain owned by
 * the existing Android host classes.
 */
class AndroidHostTcpBridgeServer(
    context: Context,
    private val onActivityEvent: (Map<String, Any?>) -> Unit = {},
    private val onOperationApprovalRequested: (Map<String, Any?>, (Boolean) -> Unit) -> Unit = { _, respond -> respond(false) },
    private val onRuntimeStatusChanged: (Map<String, Any?>) -> Unit = {}
) : Closeable {
    data class Endpoint(val port: Int, val token: String)

    private data class SessionKey(val serverId: String, val sessionId: String)

    private class PendingToolInvocation(
        val requestId: String,
        val connectorId: String,
        val operation: String,
        val principalId: String,
        val input: Map<String, Any?>
    ) {
        val completed = CountDownLatch(1)
        @Volatile var result: Any? = null
        @Volatile var failure: String? = null
    }

    private val appContext = context.applicationContext
    private val trustStore = AndroidMcpServiceTrustStore(appContext)
    private val discoveryHost = AndroidDiscoveryHost(appContext) { packageName, interfaceId, protocol ->
        val hostProtocol = trustStoreProtocolForDeclaration(protocol)
        hostProtocol != null &&
            trustStore.resolve(interfaceId, hostProtocol)?.packageName == packageName
    }
    private val credentialProvider = AndroidKeystoreCredentialProvider(appContext)
    private val httpApiConfigStore = AndroidHttpApiConfigStore(appContext)
    private val mcpHttpConfigStore = AndroidMcpHttpConfigStore(appContext)
    private val operationPermissions = AndroidOperationPermissionStore(appContext)
    private val sessionHost = AndroidMessengerMcpSessionHost(appContext, trustStore)
    private val sessions = ConcurrentHashMap.newKeySet<SessionKey>()
    private val toolInvocationQueue = LinkedBlockingQueue<PendingToolInvocation>()
    private val pendingToolInvocations = ConcurrentHashMap<String, PendingToolInvocation>()
    private val pendingToolSlots = Semaphore(MAX_PENDING_TOOL_INVOCATIONS)
    private val started = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)

    @Volatile private var listener: ServerSocket? = null
    @Volatile private var activeSocket: Socket? = null
    @Volatile private var bridgeToken: ByteArray? = null

    /**
     * Opens an ephemeral loopback port and returns a fresh 256-bit bearer token.
     * The caller must pass the token only to the in-process Node runtime.
     */
    fun start(): Endpoint {
        check(!closed.get()) { "Android host bridge is closed." }
        check(started.compareAndSet(false, true)) { "Android host bridge was already started." }

        val tokenBytes = ByteArray(TOKEN_BYTES).also(SecureRandom()::nextBytes)
        val token = Base64.encodeToString(
            tokenBytes,
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
        )
        val server = ServerSocket()
        try {
            server.reuseAddress = false
            server.bind(
                InetSocketAddress(InetAddress.getByName(LOOPBACK_HOST), 0),
                1
            )
            listener = server
            bridgeToken = tokenBytes
            Thread({ acceptLoop(server) }, "ali-android-host-tcp").apply {
                isDaemon = true
                start()
            }
            return Endpoint(server.localPort, token)
        } catch (failure: Throwable) {
            tokenBytes.fill(0)
            server.close()
            throw failure
        }
    }

    private fun acceptLoop(server: ServerSocket) {
        while (!closed.get()) {
            val client = try {
                server.accept()
            } catch (failure: SocketException) {
                if (closed.get()) return
                continue
            } catch (_: Throwable) {
                if (closed.get()) return
                continue
            }

            activeSocket = client
            try {
                client.use { handlePeer(it) }
            } catch (_: Throwable) {
                // Transport errors are intentionally not logged; frames may contain credentials.
            } finally {
                activeSocket = null
                closeOpenSessions()
            }
        }
    }

    private fun handlePeer(socket: Socket) {
        socket.tcpNoDelay = true
        socket.soTimeout = HANDSHAKE_TIMEOUT_MS
        // Buffer single-byte frame reads to avoid one socket read syscall per byte.
        val input = BufferedInputStream(socket.getInputStream(), 16 * 1024)
        val output = socket.getOutputStream()

        val hello = readFrame(input) ?: throw EOFException("Node bridge closed before authentication.")
        val suppliedToken = hello.optString("token", "")
        if (hello.optString("type") != "hello" || !authenticate(suppliedToken)) {
            writeFrame(output, JSONObject().put("type", "denied"))
            throw SecurityException("Node bridge authentication failed.")
        }

        socket.soTimeout = 0
        writeFrame(output, JSONObject().put("type", "ready"))

        while (!closed.get() && !socket.isClosed) {
            val frame = readFrame(input) ?: return
            require(frame.optString("type") == "message") { "Invalid Android host bridge frame." }
            require(frame.optString("event") == REQUEST_EVENT) { "Unsupported Android host bridge event." }

            val message = frame.optJSONObject("message")
                ?: throw IllegalArgumentException("Android host bridge request is missing a message.")
            val id = requireRequestId(message.opt("id"))
            val operation = message.optString("operation", "")
            require(operation.matches(Regex("^[A-Za-z][A-Za-z0-9]{0,63}$"))) {
                "Invalid Android host bridge operation."
            }
            val payload = message.optJSONObject("payload") ?: JSONObject()

            val response = try {
                val result = dispatch(operation, payload)
                JSONObject()
                    .put("id", id)
                    .put("ok", true)
                    .put("result", toJsonValue(result))
            } catch (failure: Throwable) {
                JSONObject()
                    .put("id", id)
                    .put("ok", false)
                    .put("error", safeError(failure))
            }

            writeFrame(
                output,
                JSONObject()
                    .put("type", "message")
                    .put("event", RESPONSE_EVENT)
                    .put("message", response)
            )
        }
    }


    /**
     * Queues one user-approved UI invocation for the embedded Node runtime.
     * The Node side polls the queue and executes through ConnectorManager, so
     * the existing permission and per-call approval gates remain authoritative.
     */
    fun invokeTool(
        connectorId: String,
        operation: String,
        principalId: String,
        input: Map<String, Any?>
    ): Any? {
        require(connectorId.matches(Regex("^[a-z0-9][a-z0-9._-]{1,63}$"))) { "Invalid connector identifier." }
        require(operation.matches(Regex("^[a-z][a-zA-Z0-9._-]{0,63}$"))) { "Invalid operation identifier." }
        require(principalId.isNotBlank() && principalId.length <= 128) { "Invalid principal identifier." }
        check(!closed.get()) { "Android host bridge is closed." }
        val encoded = JSONObject(input).toString().toByteArray(Charsets.UTF_8)
        require(isToolInputWithinSafeLimit(encoded.size)) {
            "Tool input exceeds the safe 2 MiB request limit."
        }
        check(pendingToolSlots.tryAcquire()) { "Too many tool invocations are already pending." }
        val requestId = UUID.randomUUID().toString()
        val pending = PendingToolInvocation(requestId, connectorId, operation, principalId, input)
        check(pendingToolInvocations.putIfAbsent(requestId, pending) == null)
        if (!toolInvocationQueue.offer(pending)) {
            pendingToolInvocations.remove(requestId)
            pendingToolSlots.release()
            throw IllegalStateException("Unable to queue the tool invocation.")
        }
        try {
            if (!pending.completed.await(TOOL_INVOCATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                throw IllegalStateException("Tool execution timed out.")
            }
            pending.failure?.let { throw IllegalStateException(it) }
            return pending.result
        } finally {
            pendingToolInvocations.remove(requestId)
            toolInvocationQueue.remove(pending)
            pendingToolSlots.release()
        }
    }

    private fun pollToolCommands(): List<Map<String, Any?>> {
        val commands = ArrayList<Map<String, Any?>>(MAX_PENDING_TOOL_BATCH)
        while (commands.size < MAX_PENDING_TOOL_BATCH) {
            val pending = toolInvocationQueue.peek() ?: break
            if (!pendingToolInvocations.containsKey(pending.requestId)) {
                toolInvocationQueue.poll()
                continue
            }
            val command = mapOf(
                "requestId" to pending.requestId,
                "connectorId" to pending.connectorId,
                "operation" to pending.operation,
                "principalId" to pending.principalId,
                "input" to pending.input
            )
            if (!isToolCommandBatchWithinSafeLimit(commands + command)) {
                if (commands.isNotEmpty()) break
                if (toolInvocationQueue.poll() === pending) {
                    pending.failure = "Tool input exceeds the safe 2 MiB request limit."
                    pending.completed.countDown()
                }
                continue
            }
            if (toolInvocationQueue.poll() === pending) commands.add(command)
        }
        return commands
    }

    private fun reportToolResult(payload: JSONObject): Map<String, Any?> {
        val requestId = payload.getString("requestId")
        require(requestId.length in 1..64) { "Invalid tool result request identifier." }
        val pending = pendingToolInvocations[requestId]
            ?: return mapOf("accepted" to false)
        if (payload.optBoolean("ok", false)) {
            val result = payload.opt("result")
            val resultBytes = JSONObject(mapOf("result" to result)).toString().toByteArray(Charsets.UTF_8)
            if (resultBytes.size > MAX_MESSAGE_BYTES - 1024) {
                pending.failure = "Tool result exceeds the safe 2 MiB response limit."
                pending.completed.countDown()
                return mapOf("accepted" to true)
            }
            pending.result = fromJsonValue(result)
        } else {
            pending.failure = payload.optString("error", "Tool execution failed.").take(MAX_ERROR_LENGTH)
        }
        pending.completed.countDown()
        return mapOf("accepted" to true)
    }

    private fun authenticate(suppliedToken: String): Boolean {
        if (suppliedToken.isBlank() || suppliedToken.length > MAX_TOKEN_CHARS) return false
        val expected = bridgeToken ?: return false
        val supplied = try {
            Base64.decode(
                suppliedToken,
                Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
            )
        } catch (_: IllegalArgumentException) {
            return false
        }
        return try {
            supplied.size == TOKEN_BYTES && MessageDigest.isEqual(expected, supplied)
        } finally {
            supplied.fill(0)
        }
    }

    private fun dispatch(operation: String, payload: JSONObject): Any? {
        return when (operation) {
            "listInstalledApplications" -> discoveryHost.listInstalledApplications()
            "inspectIntegrationInterfaces" -> discoveryHost.inspectIntegrationInterfaces()
            "openSession" -> {
                val serverId = payload.getString("serverId")
                val protocol = payload.optString("protocol", "mcp")
                val opened = sessionHost.openSession(serverId, protocol)
                val sessionId = opened["sessionId"] as? String
                    ?: throw IllegalStateException("Android host returned an invalid session.")
                check(sessions.add(SessionKey(serverId, sessionId))) {
                    "Android host returned a duplicate session."
                }
                opened
            }
            "exchange" -> {
                val serverId = payload.getString("serverId")
                val sessionId = payload.getString("sessionId")
                val request = payload.optJSONObject("request")
                    ?: throw IllegalArgumentException("Android MCP request must be a JSON object.")
                val method = request.optString("method", "")
                val toolName = request.optJSONObject("params")
                    ?.optString("name")
                    ?.takeIf { method == "tools/call" && it.matches(Regex("^[a-z][a-zA-Z0-9._-]{0,119}$")) }
                try {
                    val response = sessionHost.exchange(serverId, sessionId, jsonObjectToMap(request))
                    if (toolName != null) {
                        val responseMap = response as? Map<*, *>
                        val resultMap = responseMap?.get("result") as? Map<*, *>
                        val failed = responseMap?.containsKey("error") == true || resultMap?.get("isError") == true
                        publishActivityEvent(serverId, toolName, if (failed) "operation_failed" else "operation_succeeded")
                    }
                    response
                } catch (failure: Exception) {
                    if (toolName != null) publishActivityEvent(serverId, toolName, "operation_failed")
                    throw failure
                }
            }
            "closeSession" -> {
                val serverId = payload.getString("serverId")
                val sessionId = payload.getString("sessionId")
                sessionHost.closeSession(serverId, sessionId)
                sessions.remove(SessionKey(serverId, sessionId))
                mapOf("closed" to true)
            }
            "listApprovedHttpApis" -> httpApiConfigStore.runtimeConfiguration()
            "listApprovedMcpHttpServers" -> mcpHttpConfigStore.runtimeConfiguration()
            "approveMcpHttpServer" -> {
                val profile = mcpHttpConfigStore.approve(payload.getString("definition"))
                mapOf("id" to profile.id, "name" to profile.name, "host" to profile.host)
            }
            "revokeMcpHttpServer" -> {
                mcpHttpConfigStore.revoke(payload.getString("id"))
                mapOf("revoked" to true)
            }
            "approveHttpApiProfile" -> {
                val profile = httpApiConfigStore.approve(payload.getString("definition"))
                mapOf("id" to profile.id, "name" to profile.name, "host" to profile.host)
            }
            "revokeHttpApiProfile" -> {
                httpApiConfigStore.revoke(payload.getString("id"))
                mapOf("revoked" to true)
            }
            "storeCredential" -> storeCredential(payload)
            "retrieveCredential" -> retrieveCredential(payload)
            "deleteCredential" -> {
                credentialProvider.delete(
                    payload.getString("reference"),
                    payload.getString("principalId"),
                    payload.getString("connectorId")
                )
                mapOf("deleted" to true)
            }
            "hasOperationPermission" -> operationPermissions.has(
                payload.getString("principalId"), payload.getString("connectorId"), payload.getString("operation")
            )
            "requestOperationApproval" -> requestOperationApproval(payload)
            "reportRuntimeStatus" -> reportRuntimeStatus(payload)
            "pollToolCommands" -> pollToolCommands()
            "reportToolResult" -> reportToolResult(payload)
            else -> throw IllegalArgumentException("Unsupported Android host operation.")
        }
    }



    private fun publishActivityEvent(connectorId: String, operation: String, kind: String) {
        try {
            onActivityEvent(mapOf(
                "kind" to kind,
                "connectorId" to connectorId.take(128),
                "operation" to operation.take(120)
            ))
        } catch (_: Exception) {
            // Activity history must never change connector operation results.
        }
    }

    private fun requestOperationApproval(payload: JSONObject): Boolean {
        val requestId = payload.getString("requestId")
        val principalId = payload.getString("principalId")
        val connectorId = payload.getString("connectorId")
        val operation = payload.getString("operation")
        val access = payload.getString("access")
        require(requestId.isNotBlank() && requestId.length <= 128) { "Invalid approval request identifier." }
        require(access == "read" || access == "write" || access == "admin") { "Invalid operation access classification." }
        require(operationPermissions.has(principalId, connectorId, operation)) {
            "Operation permission was revoked before approval."
        }
        val approval = linkedMapOf<String, Any?>(
            "requestId" to requestId,
            "principalId" to principalId,
            "connectorId" to connectorId,
            "connectorName" to payload.optString("connectorName", connectorId).take(128),
            "operation" to operation,
            "access" to access,
            "expiresAt" to (System.currentTimeMillis() + APPROVAL_TIMEOUT_SECONDS * 1000L)
        )
        payload.optJSONObject("resourceScope")?.let { approval["resourceScope"] = jsonObjectToMap(it) }
        val decision = AtomicReference<Boolean?>(null)
        val completed = CountDownLatch(1)
        try {
            onOperationApprovalRequested(approval) { approved ->
                if (decision.compareAndSet(null, approved)) completed.countDown()
            }
        } catch (_: Exception) {
            decision.set(false)
            completed.countDown()
        }
        val approved = try {
            completed.await(APPROVAL_TIMEOUT_SECONDS, TimeUnit.SECONDS) && decision.get() == true
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
        val authorized = approved && operationPermissions.has(principalId, connectorId, operation)
        publishActivityEvent(
            connectorId,
            operation,
            if (authorized) "approval_approved" else "approval_denied"
        )
        return authorized
    }

    private fun reportRuntimeStatus(payload: JSONObject): Map<String, Any?> {
        val state = payload.getString("state")
        require(state == "connected" || state == "degraded") {
            "Invalid Node runtime status."
        }
        fun count(key: String): Int {
            val value = payload.getInt(key)
            require(value in 0..1000) { "Invalid Node runtime status count." }
            return value
        }
        val toolCatalog = parseToolCatalog(payload.optJSONArray("toolCatalog") ?: JSONArray())
        val diagnostic = payload.opt("diagnostic") as? String ?: ""
        val allowedDiagnostics = setOf(
            "network_error", "http_error", "protocol_error", "invalid_config",
            "host_bridge_error", "provider_discovery_error", "runtime_sync_error"
        )
        require(diagnostic.isEmpty() || diagnostic in allowedDiagnostics) {
            "Invalid Node runtime diagnostic code."
        }
        val status = mapOf(
            "state" to state,
            "approvedServices" to count("approvedServices"),
            "connectors" to count("connectors"),
            "tools" to count("tools"),
            "toolCatalog" to toolCatalog,
            "diagnostic" to diagnostic.ifEmpty { null }
        )
        onRuntimeStatusChanged(status)
        return mapOf("accepted" to true)
    }


    private fun parseToolCatalog(json: JSONArray): List<Map<String, Any?>> {
        require(json.length() <= MAX_CONNECTORS) { "Runtime tool catalog exceeds its connector limit." }
        var totalOperations = 0
        return (0 until json.length()).map { index ->
            val connector = json.optJSONObject(index)
                ?: throw IllegalArgumentException("Invalid runtime connector catalog entry.")
            val connectorId = connector.getString("connectorId")
            val name = connector.getString("name")
            require(connectorId.matches(Regex("^[a-z0-9][a-z0-9._-]{1,63}$"))) { "Invalid runtime connector identifier." }
            require(name.isNotBlank() && name.length <= 128) { "Invalid runtime connector name." }
            val operationsJson = connector.optJSONArray("operations") ?: JSONArray()
            require(operationsJson.length() <= MAX_OPERATIONS_PER_CONNECTOR) { "Runtime connector operation list exceeds its limit." }
            totalOperations += operationsJson.length()
            require(totalOperations <= MAX_TOTAL_OPERATIONS) { "Runtime tool catalog exceeds its operation limit." }
            val operations = (0 until operationsJson.length()).map { operationIndex ->
                val item = operationsJson.optJSONObject(operationIndex)
                    ?: throw IllegalArgumentException("Invalid runtime operation catalog entry.")
                val id = item.getString("id")
                val access = item.getString("access")
                require(id.matches(Regex("^[a-z][a-zA-Z0-9._-]{0,63}$"))) { "Invalid runtime operation identifier." }
                require(access == "read" || access == "write" || access == "admin") { "Invalid runtime operation access classification." }
                val description = item.optString("description", "").take(2048)
                val schema = item.optJSONObject("inputSchema")
                    ?: throw IllegalArgumentException("Runtime operation is missing its input schema.")
                require(schema.toString().toByteArray(Charsets.UTF_8).size <= MAX_SCHEMA_BYTES) {
                    "Runtime operation input schema exceeds its limit."
                }
                mapOf(
                    "id" to id,
                    "access" to access,
                    "description" to description,
                    "inputSchema" to jsonObjectToMap(schema)
                )
            }
            mapOf("connectorId" to connectorId, "name" to name, "operations" to operations)
        }
    }

    private fun storeCredential(payload: JSONObject): Map<String, Any?> {
        val encoded = payload.getString("secretBase64")
        require(encoded.length in 4..MAX_BASE64_LENGTH) {
            "Credential payload exceeds the 1 MiB limit."
        }
        val secret = Base64.decode(encoded, Base64.NO_WRAP)
        try {
            require(secret.isNotEmpty() && secret.size <= MAX_CREDENTIAL_BYTES) {
                "Credential secret must be between 1 byte and 1 MiB."
            }
            require(Base64.encodeToString(secret, Base64.NO_WRAP) == encoded) {
                "Credential payload must use canonical Base64 encoding."
            }
            credentialProvider.store(
                payload.getString("reference"),
                payload.getString("principalId"),
                payload.getString("connectorId"),
                secret
            )
            return mapOf("stored" to true)
        } finally {
            secret.fill(0)
        }
    }

    private fun retrieveCredential(payload: JSONObject): String? {
        val secret = credentialProvider.retrieve(
            payload.getString("reference"),
            payload.getString("principalId"),
            payload.getString("connectorId")
        ) ?: return null
        return try {
            Base64.encodeToString(secret, Base64.NO_WRAP)
        } finally {
            secret.fill(0)
        }
    }

    private fun closeOpenSessions() {
        val active = sessions.toList()
        sessions.clear()
        active.forEach { session ->
            try {
                sessionHost.closeSession(session.serverId, session.sessionId)
            } catch (_: Throwable) {
                // Closing a lost peer must never restore or retain a callable session.
            }
        }
    }

    private fun readFrame(input: InputStream): JSONObject? {
        val bytes = ByteArrayOutputStream()
        while (true) {
            val value = input.read()
            if (value == -1) {
                if (bytes.size() == 0) return null
                throw EOFException("Incomplete Android host bridge frame.")
            }
            if (value == NEWLINE) break
            if (bytes.size() >= MAX_MESSAGE_BYTES) {
                throw IllegalArgumentException("Android host bridge frame exceeds 2 MiB.")
            }
            bytes.write(value)
        }
        if (bytes.size() == 0) throw IllegalArgumentException("Empty Android host bridge frame.")
        return JSONObject(bytes.toByteArray().toString(Charsets.UTF_8))
    }

    private fun writeFrame(output: OutputStream, frame: JSONObject) {
        val bytes = frame.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= MAX_MESSAGE_BYTES) {
            "Android host bridge response exceeds 2 MiB."
        }
        output.write(bytes)
        output.write(NEWLINE)
        output.flush()
    }

    private fun requireRequestId(value: Any?): Long {
        val number = value as? Number
            ?: throw IllegalArgumentException("Android host bridge request ID must be an integer.")
        val longValue = number.toLong()
        require(longValue in 1..MAX_SAFE_INTEGER && number.toDouble() == longValue.toDouble()) {
            "Android host bridge request ID is outside the safe integer range."
        }
        return longValue
    }

    private fun jsonObjectToMap(json: JSONObject): Map<String, Any?> {
        val result = linkedMapOf<String, Any?>()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            result[key] = fromJsonValue(json.get(key))
        }
        return result
    }

    private fun fromJsonValue(value: Any?): Any? = when (value) {
        JSONObject.NULL -> null
        is JSONObject -> jsonObjectToMap(value)
        is JSONArray -> (0 until value.length()).map { fromJsonValue(value.get(it)) }
        else -> value
    }

    private fun toJsonValue(value: Any?): Any? = when (value) {
        null -> JSONObject.NULL
        is JSONObject, is JSONArray, is String, is Number, is Boolean -> value
        is Map<*, *> -> JSONObject().apply {
            value.forEach { (key, item) ->
                require(key is String) { "Android host response contains a non-string key." }
                put(key, toJsonValue(item))
            }
        }
        is Iterable<*> -> JSONArray().apply {
            value.forEach { put(toJsonValue(it)) }
        }
        is Array<*> -> JSONArray().apply {
            value.forEach { put(toJsonValue(it)) }
        }
        else -> throw IllegalArgumentException("Android host returned an unsupported bridge value.")
    }

    private fun safeError(failure: Throwable): String =
        (failure.message?.takeIf { it.isNotBlank() } ?: "Android host operation failed.")
            .take(MAX_ERROR_LENGTH)

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        pendingToolInvocations.values.forEach { pending ->
            pending.failure = "Android host bridge closed."
            pending.completed.countDown()
        }
        pendingToolInvocations.clear()
        toolInvocationQueue.clear()
        bridgeToken?.fill(0)
        bridgeToken = null
        try {
            activeSocket?.close()
        } catch (_: Throwable) {
            // Best-effort socket close.
        }
        try {
            listener?.close()
        } catch (_: Throwable) {
            // Best-effort listener close.
        }
        closeOpenSessions()
    }

    companion object {
        const val LOOPBACK_HOST = "127.0.0.1"
        const val MAX_MESSAGE_BYTES = 2 * 1024 * 1024
        const val REQUEST_EVENT = "ali-android-host-request"
        const val RESPONSE_EVENT = "ali-android-host-response"

        private const val TOOL_INPUT_ENVELOPE_RESERVE_BYTES = 4096
        private const val TOOL_COMMAND_BATCH_ENVELOPE_RESERVE_BYTES = 1024
        internal const val MAX_TOOL_INPUT_BYTES =
            MAX_MESSAGE_BYTES - TOOL_INPUT_ENVELOPE_RESERVE_BYTES

        internal fun isToolInputWithinSafeLimit(encodedBytes: Int): Boolean =
            encodedBytes in 0..MAX_TOOL_INPUT_BYTES

        internal fun isToolCommandBatchWithinSafeLimit(
            commands: List<Map<String, Any?>>
        ): Boolean {
            val encoded = JSONArray().apply {
                commands.forEach { put(JSONObject(it)) }
            }.toString().toByteArray(Charsets.UTF_8)
            return encoded.size <= MAX_MESSAGE_BYTES - TOOL_COMMAND_BATCH_ENVELOPE_RESERVE_BYTES
        }

        private const val TOKEN_BYTES = 32
        private const val MAX_TOKEN_CHARS = 256
        private const val MAX_CREDENTIAL_BYTES = 1024 * 1024
        private const val MAX_BASE64_LENGTH = ((MAX_CREDENTIAL_BYTES + 2) / 3) * 4
        private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991L
        private const val MAX_ERROR_LENGTH = 256
        private const val HANDSHAKE_TIMEOUT_MS = 10_000
        private const val APPROVAL_TIMEOUT_SECONDS = 60L
        private const val TOOL_INVOCATION_TIMEOUT_SECONDS = 120L
        private const val MAX_PENDING_TOOL_BATCH = 8
        private const val MAX_PENDING_TOOL_INVOCATIONS = 32
        private const val MAX_CONNECTORS = 100
        private const val MAX_OPERATIONS_PER_CONNECTOR = 100
        private const val MAX_TOTAL_OPERATIONS = 1000
        private const val MAX_SCHEMA_BYTES = 65536
        private const val NEWLINE = 10
    }
}
