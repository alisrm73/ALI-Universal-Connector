import readline from "node:readline";

const PROTOCOL_VERSION = "2026-07-28";
const SERVER_INFO = { name: "universal-stdio-test-server", version: "1.0.0" };

const tools = [{
  name: "readStatus",
  description: "Read a status value from the local stdio fixture.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  },
  annotations: { readOnlyHint: true }
}];

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
if (process.env.FIXTURE_STARTUP_DELAY_MS) {
  rl.pause();
  setTimeout(() => rl.resume(), Number(process.env.FIXTURE_STARTUP_DELAY_MS));
}
rl.on("line", line => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }

  if (typeof request.id !== "number" && typeof request.id !== "string") {
    return;
  }

  if (request.method === "server/discover") {
    const meta = request.params?._meta ?? {};
    if (meta["io.modelcontextprotocol/protocolVersion"] !== PROTOCOL_VERSION ||
        !meta["io.modelcontextprotocol/clientCapabilities"]) {
      send({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32602, message: "Invalid MCP discovery metadata." }
      });
      return;
    }
    send({
      jsonrpc: "2.0",
      id: request.id,
      result: {
        resultType: "complete",
        supportedVersions: [PROTOCOL_VERSION],
        capabilities: { tools: { listChanged: false } },
        _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    return;
  }

  if (request.method === "tools/list") {
    const respond = () => send({
      jsonrpc: "2.0",
      id: request.id,
      result: {
        resultType: "complete",
        tools,
        _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    const delay = Number(process.env.FIXTURE_TOOLS_LIST_DELAY_MS ?? 0);
    if (delay > 0) setTimeout(respond, delay);
    else respond();
    return;
  }

  if (request.method === "tools/call") {
    if (request.params?.name !== "readStatus") {
      send({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: "Unknown tool." }
      });
      return;
    }
    send({
      jsonrpc: "2.0",
      id: request.id,
      result: {
        resultType: "complete",
        content: [{ type: "text", text: "stdio-runtime-ok" }],
        structuredContent: { status: "ready", transport: "stdio" },
        isError: false
      }
    });
    return;
  }

  send({
    jsonrpc: "2.0",
    id: request.id,
    error: { code: -32601, message: "Method not found." }
  });
});

process.stdin.on("end", () => process.exit(0));
