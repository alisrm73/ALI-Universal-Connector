import { ConnectorRegistry } from "../core/connector-registry.js";
import { ConnectorDiscovery } from "../core/connector-discovery.js";
import { ConnectorManager } from "../core/connector-manager.js";
import { PermissionPolicy } from "../core/permission-policy.js";
import { TransportRegistry } from "../transports/transport-registry.js";
import { TransportManager } from "../transports/transport-manager.js";
import { McpStdioTransportAdapter } from "../transports/mcp-stdio-adapter.js";
import { AliQxStdioTransportAdapter } from "../transports/ali-qx-stdio-adapter.js";
import { McpRequestOnceStdioTransportAdapter } from "../transports/mcp-request-once-stdio-adapter.js";
import { McpStatelessRequestOnceStdioTransportAdapter } from "../transports/mcp-stateless-request-once-stdio-adapter.js";
import { McpStreamableHttpTransportAdapter } from "../transports/mcp-streamable-http-adapter.js";
import { HttpJsonTransportAdapter } from "../transports/http-json-adapter.js";
import { AndroidHostMcpTransportAdapter } from "../transports/android-host-mcp-transport-adapter.js";
import { McpStdioConnectorProvider } from "../providers/mcp-stdio-connector-provider.js";
import { McpStreamableHttpConnectorProvider } from "../providers/mcp-streamable-http-connector-provider.js";
import { HttpApiConnectorProvider } from "../providers/http-api-connector-provider.js";
import { MCP_STREAMABLE_HTTP_TRANSPORT_ID, MCP_STREAMABLE_HTTP_PROVIDER_ID } from "./mcp-streamable-http-runtime.js";

export const MCP_STDIO_TRANSPORT_ID = "mcp.stdio";
export const ALI_QX_STDIO_TRANSPORT_ID = "ali-qx.stdio";
export const MCP_REQUEST_ONCE_STDIO_TRANSPORT_ID = "mcp.stdio.request-once";
export const MCP_STATELESS_REQUEST_ONCE_STDIO_TRANSPORT_ID = "mcp.stdio.stateless-request-once";
export const HTTP_JSON_TRANSPORT_ID = "http.json";
export const ANDROID_HOST_MCP_TRANSPORT_ID = "android.host.mcp";

export const MCP_STDIO_PROVIDER_ID = "mcp.stdio";
export const ALI_QX_STDIO_PROVIDER_ID = "ali-qx.stdio";

// ALI-QX currently omits access annotations. Keep its known operations classified
// conservatively until the ALI-QX server publishes authoritative metadata.
export const ALI_QX_DEFAULT_ACCESS_OVERRIDES = Object.freeze({
  qx_environment_list: "read",
  qx_project_select: "read",
  qx_project_manifest_validate: "read",
  qx_project_diagnose: "read",
  qx_repair_propose: "read",
  qx_repair_preview: "read",
  qx_project_draft_create: "write",
  qx_project_review_submit: "write",
  qx_project_approve: "write",
  // qx_project_list also performs temporary-file cleanup in the current ALI-QX provider.
  qx_project_list: "write",
  qx_smart_test: "write",
  qx_repair_execute: "admin"
});
export const MCP_REQUEST_ONCE_STDIO_PROVIDER_ID = "mcp.stdio.request-once";
export const MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID = "mcp.stdio.stateless-request-once";
export const HTTP_API_PROVIDER_ID = "http.json";
export const ANDROID_HOST_MCP_PROVIDER_ID = "android.host.mcp";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Creates one permission-first runtime for all currently implemented protocol
 * providers. Each provider is optional, but at least one must be configured.
 * Discovery is explicit; no endpoint or process is contacted during creation.
 */
export function createUniversalConnectorRuntime({
  mcpStdio,
  aliQxStdio,
  mcpStdioRequestOnce,
  mcpStatelessRequestOnce,
  mcpStreamableHttp,
  httpJson,
  androidHostMcp,
  requestApproval = async () => false
} = {}) {
  if (typeof requestApproval !== "function") {
    throw new TypeError("requestApproval must be a function.");
  }
  for (const [name, config] of Object.entries({
    mcpStdio, aliQxStdio, mcpStdioRequestOnce, mcpStatelessRequestOnce, mcpStreamableHttp, httpJson, androidHostMcp
  })) {
    if (config !== undefined && !isPlainObject(config)) {
      throw new TypeError(`${name} configuration must be a plain object.`);
    }
  }
  if (mcpStdio === undefined && aliQxStdio === undefined &&
      mcpStdioRequestOnce === undefined && mcpStatelessRequestOnce === undefined &&
      mcpStreamableHttp === undefined && httpJson === undefined && androidHostMcp === undefined) {
    throw new TypeError("Configure at least one supported protocol provider.");
  }

  const transportRegistry = new TransportRegistry();
  const providers = new Map();

  if (androidHostMcp) {
    const host = androidHostMcp.host;
    if (!isPlainObject(host) || typeof host.openSession !== "function" ||
        typeof host.exchange !== "function" || typeof host.closeSession !== "function") {
      throw new TypeError("androidHostMcp.host must provide openSession(), exchange(), and closeSession().");
    }
    const adapter = new AndroidHostMcpTransportAdapter({
      openSession: host.openSession,
      exchange: host.exchange,
      closeSession: host.closeSession,
      ...(androidHostMcp.maxTools === undefined ? {} : { maxTools: androidHostMcp.maxTools }),
      ...(androidHostMcp.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: androidHostMcp.requestTimeoutMs })
    });
    transportRegistry.register(ANDROID_HOST_MCP_TRANSPORT_ID, adapter);
  }

  if (mcpStdio) {
    const adapter = new McpStdioTransportAdapter({
      allowedCommands: mcpStdio.allowedCommands,
      allowedEnvironmentKeys: mcpStdio.allowedEnvironmentKeys ?? [],
      ...(mcpStdio.maxTools === undefined ? {} : { maxTools: mcpStdio.maxTools })
    });
    transportRegistry.register(MCP_STDIO_TRANSPORT_ID, adapter);
  }

  if (aliQxStdio) {
    const adapter = new AliQxStdioTransportAdapter({
      allowedCommands: aliQxStdio.allowedCommands,
      allowedEnvironmentKeys: aliQxStdio.allowedEnvironmentKeys ?? [],
      ...(aliQxStdio.maxTools === undefined ? {} : { maxTools: aliQxStdio.maxTools }),
      ...(aliQxStdio.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: aliQxStdio.requestTimeoutMs })
    });
    transportRegistry.register(ALI_QX_STDIO_TRANSPORT_ID, adapter);
  }

  if (mcpStdioRequestOnce) {
    const adapter = new McpRequestOnceStdioTransportAdapter({
      allowedCommands: mcpStdioRequestOnce.allowedCommands,
      allowedEnvironmentKeys: mcpStdioRequestOnce.allowedEnvironmentKeys ?? [],
      ...(mcpStdioRequestOnce.maxTools === undefined ? {} : { maxTools: mcpStdioRequestOnce.maxTools })
    });
    transportRegistry.register(MCP_REQUEST_ONCE_STDIO_TRANSPORT_ID, adapter);
  }

  if (mcpStatelessRequestOnce) {
    const adapter = new McpStatelessRequestOnceStdioTransportAdapter({
      allowedCommands: mcpStatelessRequestOnce.allowedCommands,
      allowedEnvironmentKeys: mcpStatelessRequestOnce.allowedEnvironmentKeys ?? [],
      ...(mcpStatelessRequestOnce.maxTools === undefined ? {} : { maxTools: mcpStatelessRequestOnce.maxTools }),
      ...(mcpStatelessRequestOnce.timeoutMs === undefined ? {} : { timeoutMs: mcpStatelessRequestOnce.timeoutMs }),
      ...(mcpStatelessRequestOnce.maxMessageBytes === undefined ? {} : { maxMessageBytes: mcpStatelessRequestOnce.maxMessageBytes })
    });
    transportRegistry.register(MCP_STATELESS_REQUEST_ONCE_STDIO_TRANSPORT_ID, adapter);
  }

  if (mcpStreamableHttp) {
    const adapter = new McpStreamableHttpTransportAdapter({
      allowedHosts: mcpStreamableHttp.allowedHosts,
      ...(mcpStreamableHttp.timeoutMs === undefined ? {} : { timeoutMs: mcpStreamableHttp.timeoutMs }),
      ...(mcpStreamableHttp.maxMessageBytes === undefined ? {} : { maxMessageBytes: mcpStreamableHttp.maxMessageBytes }),
      ...(mcpStreamableHttp.maxTools === undefined ? {} : { maxTools: mcpStreamableHttp.maxTools }),
      ...(mcpStreamableHttp.fetchImpl === undefined ? {} : { fetchImpl: mcpStreamableHttp.fetchImpl })
    });
    transportRegistry.register(MCP_STREAMABLE_HTTP_TRANSPORT_ID, adapter);
  }

  if (httpJson) {
    const adapter = new HttpJsonTransportAdapter({
      allowedHosts: httpJson.allowedHosts,
      allowedMethods: httpJson.allowedMethods ?? ["GET", "HEAD"],
      ...(httpJson.timeoutMs === undefined ? {} : { timeoutMs: httpJson.timeoutMs }),
      ...(httpJson.maxResponseBytes === undefined ? {} : { maxResponseBytes: httpJson.maxResponseBytes }),
      ...(httpJson.maxRequestBytes === undefined ? {} : { maxRequestBytes: httpJson.maxRequestBytes }),
      ...(httpJson.fetchImpl === undefined ? {} : { fetchImpl: httpJson.fetchImpl })
    });
    transportRegistry.register(HTTP_JSON_TRANSPORT_ID, adapter);
  }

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

  if (androidHostMcp) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: ANDROID_HOST_MCP_TRANSPORT_ID,
      servers: androidHostMcp.servers
    });
    discovery.registerProvider(ANDROID_HOST_MCP_PROVIDER_ID, provider);
    providers.set(ANDROID_HOST_MCP_PROVIDER_ID, provider);
  }

  if (mcpStdio) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: MCP_STDIO_TRANSPORT_ID,
      servers: mcpStdio.servers
    });
    discovery.registerProvider(MCP_STDIO_PROVIDER_ID, provider);
    providers.set(MCP_STDIO_PROVIDER_ID, provider);
  }

  if (aliQxStdio) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: ALI_QX_STDIO_TRANSPORT_ID,
      servers: aliQxStdio.servers.map(server => ({
        ...server,
        // Apply the reviewed ALI-QX policy only to matching tools. The provider
        // still validates any explicit per-server overrides against discovered tools.
        defaultAccessOverrides: ALI_QX_DEFAULT_ACCESS_OVERRIDES
      }))
    });
    discovery.registerProvider(ALI_QX_STDIO_PROVIDER_ID, provider);
    providers.set(ALI_QX_STDIO_PROVIDER_ID, provider);
  }

  if (mcpStdioRequestOnce) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: MCP_REQUEST_ONCE_STDIO_TRANSPORT_ID,
      servers: mcpStdioRequestOnce.servers
    });
    discovery.registerProvider(MCP_REQUEST_ONCE_STDIO_PROVIDER_ID, provider);
    providers.set(MCP_REQUEST_ONCE_STDIO_PROVIDER_ID, provider);
  }

  if (mcpStatelessRequestOnce) {
    const provider = new McpStdioConnectorProvider({
      transportManager,
      transportId: MCP_STATELESS_REQUEST_ONCE_STDIO_TRANSPORT_ID,
      servers: mcpStatelessRequestOnce.servers
    });
    discovery.registerProvider(MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID, provider);
    providers.set(MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID, provider);
  }

  if (mcpStreamableHttp) {
    const provider = new McpStreamableHttpConnectorProvider({
      transportManager,
      transportId: MCP_STREAMABLE_HTTP_TRANSPORT_ID,
      servers: mcpStreamableHttp.servers
    });
    discovery.registerProvider(MCP_STREAMABLE_HTTP_PROVIDER_ID, provider);
    providers.set(MCP_STREAMABLE_HTTP_PROVIDER_ID, provider);
  }

  if (httpJson) {
    const provider = new HttpApiConnectorProvider({
      transportManager,
      transportId: HTTP_JSON_TRANSPORT_ID,
      apis: httpJson.apis
    });
    discovery.registerProvider(HTTP_API_PROVIDER_ID, provider);
    providers.set(HTTP_API_PROVIDER_ID, provider);
  }

  let closed = false;
  return Object.freeze({
    transportRegistry,
    transportManager,
    connectorRegistry,
    discovery,
    policy,
    connectorManager,
    providerIds: Object.freeze([...providers.keys()]),
    discover(providerId) {
      if (closed) return Promise.reject(new Error("Universal connector runtime is closed."));
      if (providerId !== undefined) return discovery.discover(providerId);
      return (async () => {
        const results = [];
        for (const id of providers.keys()) results.push(await discovery.discover(id));
        return results;
      })();
    },
    async close() {
      if (closed) return false;
      closed = true;
      const results = await Promise.allSettled(
        [...providers.values()].map(provider => provider.close())
      );
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw new Error("One or more connector providers failed to close.");
      return true;
    }
  });
}
