# Multi-protocol connector providers

The universal connector supports explicitly configured provider implementations. Providers translate a protocol's discovered capabilities into ordinary connector manifests and handlers. They do not bypass the registry, permission policy, schema validation, approval flow, or transport manager.

## MCP STDIO provider

`McpStdioConnectorProvider` accepts a `transportManager` and a list of trusted local MCP server definitions:

- Each server has a unique connector `id`, display `name`, `version`, and transport `config`.
- Discovery opens the configured MCP STDIO transport, reads the server's declared tools, and creates one connector operation per tool.
- A tool is classified as `read` only when the server explicitly supplies `annotations.readOnlyHint: true`. All other tools default to `write`; explicitly destructive tools are classified as `admin`.
- Tool calls use the invocation context supplied by `ConnectorManager`, so grants and write/admin approval remain mandatory.
- The provider does not install servers or run arbitrary descriptors. The executable and working directory must already be allowlisted by the MCP transport adapter.

Call `provider.close()` when the provider session is no longer needed. Closing it invalidates the discovered handlers.

### Explicit access overrides for MCP servers without annotations

Some MCP servers do not publish tool annotations. In that case, tools still default to `write` so missing metadata never silently grants read-only treatment. A trusted server definition may provide an optional top-level `accessOverrides` map keyed by exact tool name, with values `read`, `write`, or `admin`. This is intended for integrations whose tool behavior has been reviewed independently of the MCP metadata.

```js
{
  id: "local.tools",
  name: "Local tools",
  version: "1.0.0",
  config: { command: "node", args: ["/opt/tools/server.js"], cwd: "/opt/tools" },
  accessOverrides: {
    listItems: "read",
    inspectItem: "read",
    updateItem: "write"
  }
}
```

Overrides must reference tools actually returned by discovery; unknown names and invalid access values fail discovery/configuration rather than being ignored. An explicit MCP `destructiveHint: true` remains `admin` even if an override attempts to lower it. All non-overridden tools retain annotation-based classification and the safe default of `write`. This setting classifies operations; it does not automatically grant them. Every operation still requires a principal permission grant, and write/admin calls still require successful per-call approval.

Verification record (2026-12-03): PR #27 merged as `78c964d2a22f1012fbcaf316cac4c978190b0a13`. GitHub Actions run #193 passed all 114 unit tests and all 5 live read-only integration tests. The checks cover explicit read/write overrides, rejection of invalid or unknown override entries, and preservation of `admin` for destructive tools.


## HTTP JSON API provider

`HttpApiConnectorProvider` accepts explicitly described APIs. Each API definition contains a connector identity, an HTTP transport config, and operation definitions.

Operations support `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, and `DELETE`. GET/HEAD are classified as `read`; POST/PUT/PATCH are classified as `write`; DELETE is classified as `admin`. The classification is fixed by method and cannot be lowered by an API definition. A path may contain named placeholders such as `/items/{itemId}`; list those names in `pathParams`. Optional `queryParams` select input fields to encode into the query string. Path and query values must be scalar strings, numbers, or booleans. For POST/PUT/PATCH, optional `bodyParam` names one validated input property whose object/array value becomes the JSON request body.

The provider delegates requests through the HTTP transport's internal invocation context. The transport continues to enforce HTTPS, host allowlisting, same-origin paths, redirect rejection, JSON response validation, timeouts, and bounded request/response sizes. JSON request bodies are accepted only for POST/PUT/PATCH, are limited by `maxRequestBytes`, and use a fixed `application/json` content type. Arbitrary per-request headers are not supported.

All write/admin operations still require an explicit principal grant and per-invocation approval from `ConnectorManager`. The HTTP provider does not implement authenticated account APIs or credential acquisition; those remain outside this milestone.

## Common discovery lifecycle

```js
const provider = new McpStdioConnectorProvider({
  transportManager,
  servers: [{
    id: "sample.mcp",
    name: "Sample MCP",
    version: "1.0.0",
    config: { command: "node", args: ["/opt/sample/server.js"], cwd: "/opt/sample" }
  }]
});

const discovery = new ConnectorDiscovery({ registry: connectorRegistry });
discovery.registerProvider("mcp.local", provider);
await discovery.discover("mcp.local");
```

Discovery registers the complete provider batch atomically. New connectors receive no permission grants automatically. Callers must explicitly grant the required operations to a principal. Provider implementations are executable trusted code and must be configured out of band.

## MCP Streamable HTTP provider

`McpStreamableHttpConnectorProvider` discovers tools from explicitly configured remote MCP servers over the official Streamable HTTP transport:

- Each server definition supplies a unique connector `id`, display `name`, `version`, and `config: { url }`.
- The URL must use HTTPS, its hostname must be in the adapter's explicit lowercase `allowedHosts` list, and it cannot contain user information, a non-default port, query, or fragment.
- The adapter rejects cross-origin requests and redirects, applies per-request timeouts, and bounds request and response messages (2 MiB by default; configurable up to 10 MiB).
- The official MCP SDK handles JSON-RPC, protocol negotiation, initialization, session headers, server-sent event streams, reconnection, and session shutdown.
- Only explicitly declared tools are callable. Tool annotations map to access levels exactly as in the local MCP provider: an explicit `readOnlyHint: true` is read, an explicit `destructiveHint: true` is admin, and all other tools default to write.
- No arbitrary request headers or authentication credentials are accepted by this provider. OAuth and credential acquisition are not part of this milestone.
- Every tool invocation continues through `ConnectorManager`; explicit principal grants and write/admin approval remain mandatory.

Register `McpStreamableHttpTransportAdapter` under `mcp.streamable-http` and pass that transport ID to the provider. The existing MCP STDIO transport and provider remain available independently.


## Ready-to-use remote MCP runtime

`createMcpStreamableHttpRuntime` is the composition entry point for the remote MCP client. It creates and registers the `mcp.streamable-http` transport, constructs its `TransportManager`, creates the connector registry and discovery service, constructs the remote provider, and registers that provider as `mcp.streamable-http`.

```js
import { createMcpStreamableHttpRuntime } from "ali-universal-connector";

const runtime = createMcpStreamableHttpRuntime({
  allowedHosts: ["mcp.example.com"],
  servers: [{
    id: "remote.docs",
    name: "Remote Docs",
    version: "1.0.0",
    config: { url: "https://mcp.example.com/mcp" }
  }],
  // Supply the application's real approval UI/callback.
  // If omitted, write/admin calls are denied.
  requestApproval: async approval => showApprovalDialog(approval)
});

await runtime.discover();

// Grant only the operations the selected principal may use.
runtime.policy.grant({
  principalId: "user:123",
  connectorId: "remote.docs",
  operations: ["search"]
});

const result = await runtime.connectorManager.invoke(
  "remote.docs",
  "search",
  { query: "connector setup" },
  { principalId: "user:123" }
);

// Close the provider session when it is no longer needed.
await runtime.close();
```

The runtime factory performs wiring only. It does not discover servers until `runtime.discover()` is called, does not grant any permissions, and does not provide an approval UI or authentication/OAuth implementation. The caller must supply explicit HTTPS host allowlisting and trusted server definitions. Read calls still require a principal grant; write/admin calls additionally require a successful one-time approval. `runtime.close()` closes the provider's transport channels and invalidates its discovered handlers.


## Unified multi-protocol runtime

`createUniversalConnectorRuntime` composes the currently implemented providers under one `TransportRegistry`, `TransportManager`, `ConnectorRegistry`, `ConnectorDiscovery`, `PermissionPolicy`, and `ConnectorManager`. Configure one or more protocol blocks; no server is contacted until discovery is explicitly requested.

```js
import { createUniversalConnectorRuntime } from "ali-universal-connector";

const runtime = createUniversalConnectorRuntime({
  mcpStdio: {
    allowedCommands: ["node"],
    servers: [{
      id: "local.tools",
      name: "Local tools",
      version: "1.0.0",
      config: {
        command: "node",
        args: ["/opt/tools/server.js"],
        cwd: "/opt/tools"
      }
    }]
  },
  mcpStreamableHttp: {
    allowedHosts: ["mcp.example.com"],
    servers: [{
      id: "remote.tools",
      name: "Remote tools",
      version: "1.0.0",
      config: { url: "https://mcp.example.com/mcp" }
    }]
  },
  httpJson: {
    allowedHosts: ["api.example.com"],
    // Safe default is GET/HEAD. Add mutating methods only when needed.
    allowedMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    apis: [{
      id: "example.api",
      name: "Example API",
      version: "1.0.0",
      config: { baseUrl: "https://api.example.com" },
      operations: [{
        name: "getStatus",
        method: "GET",
        path: "/status",
        inputSchema: { type: "object", properties: {}, additionalProperties: false }
      }]
    }]
  },
  requestApproval: async approval => showApprovalDialog(approval)
});

// Discover all configured providers, or pass one provider ID to discover only it.
const discoveryResults = await runtime.discover();

// Grant operations explicitly; discovery never grants permissions.
runtime.policy.grant({
  principalId: "user:123",
  connectorId: "example.api",
  operations: ["getStatus"]
});

const status = await runtime.connectorManager.invoke(
  "example.api",
  "getStatus",
  {},
  { principalId: "user:123" }
);

await runtime.close();
```

All protocol blocks are optional, but at least one must be configured. Provider IDs are exposed through `runtime.providerIds`. The runtime registers the matching adapters and providers in one shared core; discovery remains explicit and all invocations pass through the same grant, schema-validation, and approval policy. The default approval callback denies write/admin operations. HTTP JSON methods default to GET/HEAD; mutating methods must be deliberately enabled in `allowedMethods` and still require a principal grant plus per-call approval.

This runtime covers the implemented generic protocols (MCP STDIO, MCP Streamable HTTP, and HTTPS JSON APIs); it does not automatically scan a phone or discover every installed application. A service must expose one of these protocols or have a trusted provider/API definition added by the host application. The current HTTP transports do not provide OAuth or arbitrary authorization headers. Tests with fake protocol/API endpoints verify runtime wiring and policy dispatch, not connectivity to every external service.
