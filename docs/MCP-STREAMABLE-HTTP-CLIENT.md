# MCP Streamable HTTP Client Transport

## Purpose

`McpStreamableHttpTransportAdapter` connects the universal connector to remote MCP servers using the official `@modelcontextprotocol/client` Streamable HTTP implementation. The existing MCP STDIO adapter remains unchanged and is intended for local processes.

## Protocol behavior

The official SDK owns MCP JSON-RPC framing, initialization, protocol-version negotiation, session management, protocol headers, server-sent event streams, reconnection, and shutdown. The connector adapter discovers the remote tool list and exposes only the tools declared by the connected server.

## Network and resource boundaries

- HTTPS is mandatory.
- The destination hostname must be explicitly listed in `allowedHosts`.
- Only the configured origin is reachable; cross-origin requests are rejected.
- Redirects are rejected.
- URL credentials, non-default ports, query strings, and fragments are rejected.
- Arbitrary per-request headers and caller-supplied authentication are not supported.
- Each request has a bounded timeout (default 15 seconds; maximum 120 seconds).
- Request and response messages are bounded (default 2 MiB; maximum 10 MiB).
- The discovered tool count is bounded (default 64; maximum 256).
- The adapter does not grant permissions. All tool calls still pass through `ConnectorManager`.

## Example

```js
import {
  TransportRegistry,
  TransportManager,
  McpStreamableHttpTransportAdapter,
  McpStreamableHttpConnectorProvider
} from "ali-universal-connector";

const transportRegistry = new TransportRegistry();
transportRegistry.register(
  "mcp.streamable-http",
  new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.com"]
  })
);

const transportManager = new TransportManager({ registry: transportRegistry });
const provider = new McpStreamableHttpConnectorProvider({
  transportManager,
  servers: [{
    id: "remote.docs",
    name: "Remote Documentation",
    version: "1.0.0",
    config: { url: "https://mcp.example.com/mcp" }
  }]
});

// Register the provider with ConnectorDiscovery, then grant only the
// operations required by the intended principal.
```

The example endpoint is illustrative; callers must supply a real trusted server URL and explicitly grant permissions. This milestone does not add OAuth, token storage, or credential acquisition.
