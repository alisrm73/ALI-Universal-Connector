import { ConnectorRegistry } from "../core/connector-registry.js";
import { ConnectorDiscovery } from "../core/connector-discovery.js";
import { ConnectorManager } from "../core/connector-manager.js";
import { CredentialVault } from "../core/credential-vault.js";
import { PermissionPolicy } from "../core/permission-policy.js";
import { createAndroidKeystoreCredentialProvider } from "../providers/android-keystore-provider.js";
import { McpStdioConnectorProvider } from "../providers/mcp-stdio-connector-provider.js";
import { AndroidHostMcpTransportAdapter } from "../transports/android-host-mcp-transport-adapter.js";
import { HttpJsonTransportAdapter } from "../transports/http-json-adapter.js";
import { HttpApiConnectorProvider } from "../providers/http-api-connector-provider.js";
import { McpStreamableHttpTransportAdapter } from "../transports/mcp-streamable-http-adapter.js";
import { McpStreamableHttpConnectorProvider } from "../providers/mcp-streamable-http-connector-provider.js";
import { TransportManager } from "../transports/transport-manager.js";
import { TransportRegistry } from "../transports/transport-registry.js";

export const ANDROID_HOST_MCP_TRANSPORT_ID = "android.host.mcp";
export const ANDROID_HOST_MCP_PROVIDER_ID = "android.host.mcp";
export const ANDROID_HTTP_JSON_TRANSPORT_ID = "http.json";
export const ANDROID_HTTP_JSON_PROVIDER_ID = "http.json";
export const ANDROID_MCP_STREAMABLE_HTTP_TRANSPORT_ID = "mcp.streamable-http";
export const ANDROID_MCP_STREAMABLE_HTTP_PROVIDER_ID = "mcp.streamable-http";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function requireNativeModule(nativeModule) {
  const methods = [
    "openSession", "exchange", "closeSession",
    "storeCredential", "retrieveCredential", "deleteCredential",
    "hasOperationPermission"
  ];
  if (!nativeModule || typeof nativeModule !== "object" ||
      methods.some(method => typeof nativeModule[method] !== "function")) {
    throw new TypeError("A complete Android host bridge is required.");
  }
}

/**
 * Creates the embedded Android connector runtime without React Native,
 * Node MCP SDK packages, or remote code loading. The native host owns
 * application authorization, Messenger sessions, and Keystore operations.
 */
export function createAndroidConnectorRuntime({
  nativeModule,
  servers,
  httpJson,
  mcpStreamableHttp,
  requestApproval = async () => false,
  maxTools,
  requestTimeoutMs
} = {}) {
  requireNativeModule(nativeModule);
  if (servers !== undefined && (!Array.isArray(servers) || servers.length > 100 ||
      servers.some(server => !isPlainObject(server)))) {
    throw new TypeError("Android MCP server definitions must be a bounded array of objects.");
  }
  if (httpJson !== undefined && !isPlainObject(httpJson)) {
    throw new TypeError("HTTP JSON configuration must be a plain object.");
  }
  if (mcpStreamableHttp !== undefined && (!isPlainObject(mcpStreamableHttp) ||
      !Array.isArray(mcpStreamableHttp.allowedHosts) ||
      !Array.isArray(mcpStreamableHttp.servers) ||
      mcpStreamableHttp.servers.length < 1 || mcpStreamableHttp.servers.length > 100)) {
    throw new TypeError("MCP Streamable HTTP configuration must contain bounded approved hosts and server definitions.");
  }
  if ((!servers || servers.length === 0) && httpJson === undefined && mcpStreamableHttp === undefined) {
    throw new TypeError("At least one explicitly approved Android MCP server, remote MCP server, or HTTPS JSON API is required.");
  }
  if (typeof requestApproval !== "function") {
    throw new TypeError("requestApproval must be a function.");
  }

  const credentialProvider = createAndroidKeystoreCredentialProvider({
    credentialBridge: nativeModule
  });
  const credentialVault = new CredentialVault({ provider: credentialProvider });

  const transportRegistry = new TransportRegistry();
  const adapter = new AndroidHostMcpTransportAdapter({
    openSession: ({ serverId, protocol }) => nativeModule.openSession(serverId, protocol),
    exchange: ({ serverId, sessionId, request }) =>
      nativeModule.exchange(serverId, sessionId, request),
    closeSession: ({ serverId, sessionId }) =>
      nativeModule.closeSession(serverId, sessionId),
    ...(maxTools === undefined ? {} : { maxTools }),
    ...(requestTimeoutMs === undefined ? {} : { requestTimeoutMs })
  });
  if (servers?.length) transportRegistry.register(ANDROID_HOST_MCP_TRANSPORT_ID, adapter);

  if (mcpStreamableHttp !== undefined) {
    const remoteMcpAdapter = new McpStreamableHttpTransportAdapter({
      allowedHosts: mcpStreamableHttp.allowedHosts,
      ...(mcpStreamableHttp.timeoutMs === undefined ? {} : { timeoutMs: mcpStreamableHttp.timeoutMs }),
      ...(mcpStreamableHttp.maxMessageBytes === undefined ? {} : { maxMessageBytes: mcpStreamableHttp.maxMessageBytes }),
      ...(mcpStreamableHttp.maxTools === undefined ? {} : { maxTools: mcpStreamableHttp.maxTools }),
      ...(mcpStreamableHttp.fetchImpl === undefined ? {} : { fetchImpl: mcpStreamableHttp.fetchImpl }),
      credentialVault
    });
    transportRegistry.register(ANDROID_MCP_STREAMABLE_HTTP_TRANSPORT_ID, remoteMcpAdapter);
  }

  if (httpJson !== undefined) {
    const httpAdapter = new HttpJsonTransportAdapter({
      allowedHosts: httpJson.allowedHosts,
      allowedMethods: httpJson.allowedMethods ?? ["GET", "HEAD"],
      allowAuthorizationHeader: httpJson.apis.some(api => api.config?.auth?.type === "bearer"),
      ...(httpJson.timeoutMs === undefined ? {} : { timeoutMs: httpJson.timeoutMs }),
      ...(httpJson.maxResponseBytes === undefined ? {} : { maxResponseBytes: httpJson.maxResponseBytes }),
      ...(httpJson.maxRequestBytes === undefined ? {} : { maxRequestBytes: httpJson.maxRequestBytes }),
      ...(httpJson.fetchImpl === undefined ? {} : { fetchImpl: httpJson.fetchImpl })
    });
    transportRegistry.register(ANDROID_HTTP_JSON_TRANSPORT_ID, httpAdapter);
  }

  const transportManager = new TransportManager({ registry: transportRegistry });
  const connectorRegistry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry: connectorRegistry });
  const policy = new PermissionPolicy();
  const connectorManager = new ConnectorManager({
    registry: connectorRegistry,
    policy,
    transportManager,
    requestApproval,
    authorize: async ({ principalId, connectorId, operation }) => {
      const granted = await nativeModule.hasOperationPermission(principalId, connectorId, operation);
      if (granted) policy.grant({ principalId, connectorId, operations: [operation] });
      else policy.revoke({ principalId, connectorId, operations: [operation] });
      return granted;
    }
  });
 
  const providers = new Map();

  if (servers?.length) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: ANDROID_HOST_MCP_TRANSPORT_ID,
      servers
    });
    discovery.registerProvider(ANDROID_HOST_MCP_PROVIDER_ID, provider);
    providers.set(ANDROID_HOST_MCP_PROVIDER_ID, provider);
  }

  if (mcpStreamableHttp !== undefined) {
    const provider = new McpStreamableHttpConnectorProvider({
      transportManager,
      transportId: ANDROID_MCP_STREAMABLE_HTTP_TRANSPORT_ID,
      servers: mcpStreamableHttp.servers
    });
    discovery.registerProvider(ANDROID_MCP_STREAMABLE_HTTP_PROVIDER_ID, provider);
    providers.set(ANDROID_MCP_STREAMABLE_HTTP_PROVIDER_ID, provider);
  }

  if (httpJson !== undefined) {
    const provider = new HttpApiConnectorProvider({
      transportManager,
      transportId: ANDROID_HTTP_JSON_TRANSPORT_ID,
      apis: httpJson.apis,
      credentialVault
    });
    discovery.registerProvider(ANDROID_HTTP_JSON_PROVIDER_ID, provider);
    providers.set(ANDROID_HTTP_JSON_PROVIDER_ID, provider);
  }

  let closed = false;
  return Object.freeze({
    providerIds: Object.freeze([...providers.keys()]),
    connectorRegistry,
    discovery,
    policy,
    connectorManager,
    transportManager,
    credentialProvider,
    credentialVault,
    async discover(providerId) {
      if (closed) throw new Error("Android connector runtime is closed.");
      if (providerId !== undefined) return discovery.discover(providerId);
      const results = [];
      for (const id of providers.keys()) {
        try {
          results.push(await discovery.discover(id));
        } catch (failure) {
          results.push({
            providerId: id,
            error: (failure instanceof Error ? failure.message : "Provider discovery failed.").slice(0, 256)
          });
        }
      }
      return results.length === 1 ? results[0] : results;
    },
    async close() {
      if (closed) return;
      closed = true;
      const results = await Promise.allSettled([...providers.values()].map(provider => provider.close()));
      if (results.some(result => result.status === "rejected")) {
        throw new Error("One or more Android connector providers failed to close.");
      }
    }
  });
}
