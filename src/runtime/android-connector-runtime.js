import { ConnectorRegistry } from "../core/connector-registry.js";
import { ConnectorDiscovery } from "../core/connector-discovery.js";
import { ConnectorManager } from "../core/connector-manager.js";
import { CredentialVault } from "../core/credential-vault.js";
import { PermissionPolicy } from "../core/permission-policy.js";
import { createRuntimeId } from "../core/runtime-compat.js";
import { createAndroidKeystoreCredentialProvider } from "../providers/android-keystore-provider.js";
import { McpStdioConnectorProvider } from "../providers/mcp-stdio-connector-provider.js";
import { AndroidHostMcpTransportAdapter } from "../transports/android-host-mcp-transport-adapter.js";
import { TransportManager } from "../transports/transport-manager.js";
import { TransportRegistry } from "../transports/transport-registry.js";

export const ANDROID_HOST_MCP_TRANSPORT_ID = "android.host.mcp";
export const ANDROID_HOST_MCP_PROVIDER_ID = "android.host.mcp";

function requireNativeModule(nativeModule) {
  const methods = [
    "openSession", "exchange", "closeSession",
    "storeCredential", "retrieveCredential", "deleteCredential"
  ];
  if (!nativeModule || typeof nativeModule !== "object" ||
      methods.some(method => typeof nativeModule[method] !== "function")) {
    throw new TypeError("A complete AliUniversalConnectorAndroidHost native module is required.");
  }
}

/**
 * Creates the Hermes-safe Android runtime without importing the Node.js
 * universal runtime, Node transports, or MCP SDK packages.
 *
 * The native module owns Android application authorization, Messenger sessions,
 * and Keystore operations. Tool execution remains behind ConnectorManager.
 */
export function createAndroidConnectorRuntime({
  nativeModule,
  servers,
  requestApproval = async () => false,
  createId = createRuntimeId,
  maxTools,
  requestTimeoutMs
} = {}) {
  requireNativeModule(nativeModule);
  if (!Array.isArray(servers) || servers.length === 0) {
    throw new TypeError("At least one explicitly configured Android MCP server is required.");
  }
  if (typeof requestApproval !== "function") {
    throw new TypeError("requestApproval must be a function.");
  }
  if (typeof createId !== "function") {
    throw new TypeError("createId must be a function.");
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
  transportRegistry.register(ANDROID_HOST_MCP_TRANSPORT_ID, adapter);

  const transportManager = new TransportManager({
    registry: transportRegistry,
    createId
  });
  const connectorRegistry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry: connectorRegistry });
  const policy = new PermissionPolicy();
  const connectorManager = new ConnectorManager({
    registry: connectorRegistry,
    policy,
    transportManager,
    requestApproval,
    createId
  });

  const provider = new McpStdioConnectorProvider({
    transportManager,
    transportId: ANDROID_HOST_MCP_TRANSPORT_ID,
    servers
  });
  discovery.registerProvider(ANDROID_HOST_MCP_PROVIDER_ID, provider);

  const credentialProvider = createAndroidKeystoreCredentialProvider({ credentialBridge: nativeModule });
  const credentialVault = new CredentialVault({
    provider: credentialProvider,
    createId
  });

  let closed = false;
  return Object.freeze({
    providerIds: Object.freeze([ANDROID_HOST_MCP_PROVIDER_ID]),
    connectorRegistry,
    discovery,
    policy,
    connectorManager,
    transportManager,
    credentialProvider,
    credentialVault,
    async discover() {
      if (closed) throw new Error("Android connector runtime is closed.");
      return discovery.discover(ANDROID_HOST_MCP_PROVIDER_ID);
    },
    async close() {
      if (closed) return;
      closed = true;
      await provider.close();
    }
  });
}
