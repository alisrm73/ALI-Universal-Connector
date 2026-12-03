import { ConnectorRegistry } from "../core/connector-registry.js";
import { ConnectorDiscovery } from "../core/connector-discovery.js";
import { ConnectorManager } from "../core/connector-manager.js";
import { PermissionPolicy } from "../core/permission-policy.js";
import { TransportRegistry } from "../transports/transport-registry.js";
import { TransportManager } from "../transports/transport-manager.js";
import { McpStreamableHttpTransportAdapter } from "../transports/mcp-streamable-http-adapter.js";
import { McpStreamableHttpConnectorProvider } from "../providers/mcp-streamable-http-connector-provider.js";

export const MCP_STREAMABLE_HTTP_TRANSPORT_ID = "mcp.streamable-http";
export const MCP_STREAMABLE_HTTP_PROVIDER_ID = "mcp.streamable-http";

/**
 * Creates a fully wired remote MCP runtime.
 *
 * The caller must explicitly allowlist destination hosts, configure server
 * endpoints, grant each required connector operation, and approve each
 * write/admin invocation. No connector is discovered or permission granted
 * until the caller explicitly requests it.
 */
export function createMcpStreamableHttpRuntime({
  allowedHosts,
  servers,
  requestApproval = async () => false,
  timeoutMs,
  maxMessageBytes,
  maxTools,
  fetchImpl
} = {}) {
  if (typeof requestApproval !== "function") {
    throw new TypeError("An explicit requestApproval callback is required.");
  }

  const transportRegistry = new TransportRegistry();
  const transportAdapter = new McpStreamableHttpTransportAdapter({
    allowedHosts,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(maxMessageBytes === undefined ? {} : { maxMessageBytes }),
    ...(maxTools === undefined ? {} : { maxTools }),
    ...(fetchImpl === undefined ? {} : { fetchImpl })
  });
  transportRegistry.register(MCP_STREAMABLE_HTTP_TRANSPORT_ID, transportAdapter);

  const transportManager = new TransportManager({ registry: transportRegistry });
  const connectorRegistry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry: connectorRegistry });
  const policy = new PermissionPolicy();
  const connectorManager = new ConnectorManager({
    registry: connectorRegistry,
    policy,
    transportManager,
    requestApproval
  });
  const provider = new McpStreamableHttpConnectorProvider({
    transportManager,
    transportId: MCP_STREAMABLE_HTTP_TRANSPORT_ID,
    servers
  });

  discovery.registerProvider(MCP_STREAMABLE_HTTP_PROVIDER_ID, provider);

  let closed = false;
  return Object.freeze({
    transportRegistry,
    transportManager,
    connectorRegistry,
    discovery,
    policy,
    connectorManager,
    provider,
    discover() {
      if (closed) throw new Error("MCP Streamable HTTP runtime is closed.");
      return discovery.discover(MCP_STREAMABLE_HTTP_PROVIDER_ID);
    },
    async close() {
      if (closed) return false;
      closed = true;
      await provider.close();
      return true;
    }
  });
}
