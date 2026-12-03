import { McpStdioConnectorProvider } from "./mcp-stdio-connector-provider.js";

/**
 * Discovers tools from explicitly configured remote MCP Streamable HTTP servers.
 * Uses the shared MCP discovery and permission mapping with the remote HTTP transport.
 */
export class McpStreamableHttpConnectorProvider extends McpStdioConnectorProvider {
  constructor({ transportManager, transportId = "mcp.streamable-http", servers } = {}) {
    super({ transportManager, transportId, servers });
  }
}
