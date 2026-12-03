import readline from "node:readline";

const PROTOCOL_VERSION = "2026-07-28";
const tools = [
  {
    name: "qx_environment_list",
    description: "List registered QX environment providers.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "qx_project_list",
    description: "List projects from a selected QX provider.",
    inputSchema: {
      type: "object",
      properties: { providerId: { type: "string", minLength: 1, maxLength: 80 } },
      required: ["providerId"],
      additionalProperties: false
    }
  },
  {
    name: "qx_workspace_read",
    description: "Read a QX Studio workspace file.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", minLength: 1, maxLength: 128 },
        path: { type: "string", minLength: 1, maxLength: 1024 }
      },
      required: ["projectId", "path"],
      additionalProperties: false
    }
  },
  {
    name: "qx_repair_execute",
    description: "Execute a repair.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "qx_repair_preview",
    description: "Preview a repair with an unsupported union schema.",
    inputSchema: {
      type: "object",
      properties: { digest: { type: ["string", "null"] } },
      additionalProperties: false
    }
  }
];

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", line => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  const id = request.id;
  const meta = request.params?._meta ?? {};
  if (meta["io.modelcontextprotocol/protocolVersion"] !== PROTOCOL_VERSION ||
      !meta["io.modelcontextprotocol/clientCapabilities"]) {
    send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid modern MCP metadata" } });
    return;
  }

  if (request.method === "server/discover") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: { tools: { listChanged: false } },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "ali-qx-mcp-bridge", version: "0.1.0" } },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    return;
  }

  if (request.method === "tools/list") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        resultType: "complete",
        tools,
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "ali-qx-mcp-bridge", version: "0.1.0" } },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    return;
  }

  if (request.method === "tools/call") {
    const name = request.params?.name;
    if (name === "qx_environment_list") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          resultType: "complete",
          content: [{ type: "text", text: JSON.stringify([{ id: "termux-local", name: "Termux local" }]) }],
          structuredContent: { providers: [{ id: "termux-local", name: "Termux local" }] },
          isError: false
        }
      });
      return;
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Tool not found" } });
    return;
  }

  send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
});

process.stdin.on("end", () => process.exit(0));
