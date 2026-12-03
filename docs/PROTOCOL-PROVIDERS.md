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

Operations currently support `GET` and `HEAD` only and are always classified as `read`. A path may contain named placeholders such as `/items/{itemId}`; list those names in `pathParams`. Optional `queryParams` select input fields to encode into the query string. Path and query values must be scalar strings, numbers, or booleans.

The provider delegates requests through the HTTP transport's internal invocation context. The transport continues to enforce HTTPS, host allowlisting, same-origin paths, redirect rejection, JSON response validation, timeouts, and response-size limits.

This initial API provider is intentionally read-only. It does not claim support for authenticated account APIs, arbitrary request headers, request bodies, or mutating HTTP methods. Those require a separately reviewed authentication and request-body contract.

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
