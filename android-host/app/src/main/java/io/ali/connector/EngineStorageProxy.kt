package io.ali.connector

import io.ali.universalconnector.androidhost.AndroidHttpApiConfigStore
import io.ali.universalconnector.androidhost.AndroidMcpHttpConfigStore
import io.ali.universalconnector.androidhost.AndroidOperationPermissionStore

internal class EngineHttpApiConfigStoreProxy(private val app: AliConnectorApplication) {
    fun approve(rawDefinition: String): AndroidHttpApiConfigStore.Profile =
        apiProfile(app.callEngineStorage("http_api.approve", mapOf("definition" to rawDefinition)))
    fun list(): List<AndroidHttpApiConfigStore.Profile> =
        (app.callEngineStorage("http_api.list") as? List<*>)?.map(::apiProfile) ?: emptyList()
    fun revoke(id: String) { app.callEngineStorage("http_api.revoke", mapOf("id" to id)) }
    fun setBearerAuth(id: String) { app.callEngineStorage("http_api.set_bearer", mapOf("id" to id)) }
    fun clearBearerAuth(id: String) { app.callEngineStorage("http_api.clear_bearer", mapOf("id" to id)) }

    private fun apiProfile(value: Any?): AndroidHttpApiConfigStore.Profile {
        val map = value as? Map<*, *> ?: throw IllegalStateException("Invalid HTTP API storage response.")
        return AndroidHttpApiConfigStore.Profile(
            map["id"] as? String ?: error("Missing API id"),
            map["name"] as? String ?: error("Missing API name"),
            map["host"] as? String ?: error("Missing API host"),
            map["hasBearerAuth"] as? Boolean ?: false
        )
    }
}

internal class EngineMcpHttpConfigStoreProxy(private val app: AliConnectorApplication) {
    fun approve(rawDefinition: String): AndroidMcpHttpConfigStore.Profile =
        mcpProfile(app.callEngineStorage("mcp_http.approve", mapOf("definition" to rawDefinition)))
    fun list(): List<AndroidMcpHttpConfigStore.Profile> =
        (app.callEngineStorage("mcp_http.list") as? List<*>)?.map(::mcpProfile) ?: emptyList()
    fun revoke(id: String) { app.callEngineStorage("mcp_http.revoke", mapOf("id" to id)) }
    fun setBearerAuth(id: String) { app.callEngineStorage("mcp_http.set_bearer", mapOf("id" to id)) }
    fun clearBearerAuth(id: String) { app.callEngineStorage("mcp_http.clear_bearer", mapOf("id" to id)) }

    private fun mcpProfile(value: Any?): AndroidMcpHttpConfigStore.Profile {
        val map = value as? Map<*, *> ?: throw IllegalStateException("Invalid MCP storage response.")
        return AndroidMcpHttpConfigStore.Profile(
            map["id"] as? String ?: error("Missing MCP id"),
            map["name"] as? String ?: error("Missing MCP name"),
            map["host"] as? String ?: error("Missing MCP host"),
            map["url"] as? String ?: error("Missing MCP URL"),
            map["hasBearerAuth"] as? Boolean ?: false
        )
    }
}

internal class EngineOperationPermissionStoreProxy(private val app: AliConnectorApplication) {
    fun has(principalId: String, connectorId: String, operation: String): Boolean =
        app.callEngineStorage("permission.has", permissionArgs(principalId, connectorId, operation)) as? Boolean ?: false
    fun grant(principalId: String, connectorId: String, operation: String) {
        app.callEngineStorage("permission.grant", permissionArgs(principalId, connectorId, operation))
    }
    fun revoke(principalId: String, connectorId: String, operation: String) {
        app.callEngineStorage("permission.revoke", permissionArgs(principalId, connectorId, operation))
    }
    fun revokeConnector(connectorId: String) {
        app.callEngineStorage("permission.revoke_connector", mapOf("connectorId" to connectorId))
    }
    fun list(): List<AndroidOperationPermissionStore.Grant> =
        (app.callEngineStorage("permission.list") as? List<*>)?.mapNotNull { raw ->
            val map = raw as? Map<*, *> ?: return@mapNotNull null
            val principal = map["principalId"] as? String ?: return@mapNotNull null
            val connector = map["connectorId"] as? String ?: return@mapNotNull null
            val operation = map["operation"] as? String ?: return@mapNotNull null
            val grantedAt = (map["grantedAt"] as? Number)?.toLong() ?: return@mapNotNull null
            AndroidOperationPermissionStore.Grant(principal, connector, operation, grantedAt)
        } ?: emptyList()

    private fun permissionArgs(principalId: String, connectorId: String, operation: String) =
        mapOf("principalId" to principalId, "connectorId" to connectorId, "operation" to operation)
}

internal class EngineCredentialProviderProxy(private val app: AliConnectorApplication) {
    fun store(reference: String, principalId: String, connectorId: String, secret: ByteArray) {
        app.callEngineStorage(
            "credential.store",
            mapOf("reference" to reference, "principalId" to principalId, "connectorId" to connectorId),
            secret
        )
    }
    fun delete(reference: String, principalId: String, connectorId: String) {
        app.callEngineStorage(
            "credential.delete",
            mapOf("reference" to reference, "principalId" to principalId, "connectorId" to connectorId)
        )
    }
}


internal class EngineActivityLogStoreProxy(private val app: AliConnectorApplication) {
    fun record(kind: String, connectorId: String, operation: String) {
        app.callEngineStorage(
            "activity.record",
            mapOf("kind" to kind, "connectorId" to connectorId, "operation" to operation)
        )
    }

    fun list(limit: Int = 50): List<ActivityLogStore.Entry> =
        (app.callEngineStorage("activity.list", mapOf("limit" to limit)) as? List<*>)?.mapNotNull { raw ->
            val map = raw as? Map<*, *> ?: return@mapNotNull null
            val kind = map["kind"] as? String ?: return@mapNotNull null
            val connector = map["connectorId"] as? String ?: return@mapNotNull null
            val operation = map["operation"] as? String ?: return@mapNotNull null
            val timestamp = (map["timestamp"] as? Number)?.toLong() ?: return@mapNotNull null
            ActivityLogStore.Entry(kind, connector, operation, timestamp)
        } ?: emptyList()
}


internal class EngineMcpServiceTrustStoreProxy(private val app: AliConnectorApplication) {
    fun inspectCandidate(
        serverId: String,
        protocol: String,
        packageName: String,
        serviceClassName: String
    ): io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore.ApprovalCandidate {
        val value = app.callEngineStorage(
            "mcp_trust.inspect",
            mapOf(
                "serverId" to serverId, "protocol" to protocol,
                "packageName" to packageName, "serviceClassName" to serviceClassName
            )
        ) as? Map<*, *> ?: throw IllegalStateException("Invalid Android MCP trust response.")
        return io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore.ApprovalCandidate(
            value["serverId"] as? String ?: error("Missing server id"),
            value["protocol"] as? String ?: error("Missing protocol"),
            value["packageName"] as? String ?: error("Missing package name"),
            value["serviceClassName"] as? String ?: error("Missing service class"),
            value["signingCertificateSha256"] as? String ?: error("Missing signing certificate")
        )
    }

    fun approve(candidate: io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore.ApprovalCandidate) {
        app.callEngineStorage(
            "mcp_trust.approve",
            mapOf(
                "serverId" to candidate.serverId,
                "protocol" to candidate.protocol,
                "packageName" to candidate.packageName,
                "serviceClassName" to candidate.serviceClassName,
                "signingCertificateSha256" to candidate.signingCertificateSha256
            )
        )
    }

    fun revoke(serverId: String, protocol: String) {
        app.callEngineStorage("mcp_trust.revoke", mapOf("serverId" to serverId, "protocol" to protocol))
    }

    fun resolve(
        serverId: String,
        protocol: String
    ): io.ali.universalconnector.androidhost.AndroidMcpServiceTarget? {
        val value = app.callEngineStorage(
            "mcp_trust.resolve",
            mapOf("serverId" to serverId, "protocol" to protocol)
        ) as? Map<*, *> ?: return null
        return io.ali.universalconnector.androidhost.AndroidMcpServiceTarget(
            value["packageName"] as? String ?: return null,
            value["serviceClassName"] as? String ?: return null,
            value["signingCertificateSha256"] as? String ?: return null
        )
    }
}
