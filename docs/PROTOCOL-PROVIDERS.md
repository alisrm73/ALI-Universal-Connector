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
