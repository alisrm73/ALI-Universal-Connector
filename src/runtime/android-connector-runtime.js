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
import { TransportManager } from "../transports/transport-manager.js";
import { TransportRegistry } from "../transports/transport-registry.js";

export const ANDROID_HOST_MCP_TRANSPORT_ID = "android.host.mcp";
export const ANDROID_HOST_MCP_PROVIDER_ID = "android.host.mcp";
export const ANDROID_HTTP_JSON_TRANSPORT_ID = "http.json";
export const ANDROID_HTTP_JSON_PROVIDER_ID = "http.json";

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
  if ((!servers || servers.length === 0) && httpJson === undefined) {
    throw new TypeError("At least one explicitly approved Android MCP server or HTTPS JSON API is required.");
  }
  if (typeof requestApproval !== "function") {
    throw new TypeError("requestApproval must be a function.");
  }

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

  if (httpJson !== undefined) {
    const httpAdapter = new HttpJsonTransportAdapter({
      allowedHosts: httpJson.allowedHosts,
      allowedMethods: httpJson.allowedMethods ?? ["GET", "HEAD"],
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

  const provider = new McpStdioConnectorProvider({
    transportManager,
    transportId: ANDROID_HOST_MCP_TRANSPORT_ID,
    servers
  });
  discovery.registerProvider(ANDROID_HOST_MCP_PROVIDER_ID, provider);

  const credentialProvider = createAndroidKeystoreCredentialProvider({
    credentialBridge: nativeModule
  });
  const credentialVault = new CredentialVault({ provider: credentialProvider });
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

  if (httpJson !== undefined) {
    const provider = new HttpApiConnectorProvider({
      transportManager,
      transportId: ANDROID_HTTP_JSON_TRANSPORT_ID,
      apis: httpJson.apis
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
      for (const id of providers.keys()) results.push(await discovery.discover(id));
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
