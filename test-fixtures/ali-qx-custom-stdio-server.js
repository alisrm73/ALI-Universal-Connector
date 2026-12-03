import { appendFileSync } from "node:fs";
import readline from "node:readline";

const PROTOCOL_VERSION = "2026-07-28";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const tools = [
  {
    name: "readStatus",
    description: "Read a local status value.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "writeItem",
    description: "Write a fixture item.",
    inputSchema: {
      type: "object",
      properties: { value: { type: "string" } },
      required: ["value"],
      additionalProperties: false
    }
  }
];

function respond(message) {
  const params = message.params ?? {};
  const meta = params._meta ?? {};
  if (meta[VERSION_KEY] !== PROTOCOL_VERSION ||
      !meta[CAPABILITIES_KEY] ||
      typeof meta[CAPABILITIES_KEY] !== "object") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0", id: message.id,
      error: { code: -32602, message: "Required ALI-QX request metadata missing" }
    }) + "\n");
    return;
  }

  let result;
  if (message.method === "server/discover") {
    result = {
      resultType: "complete",
      supportedVersions: [PROTOCOL_VERSION],
      capabilities: { tools: { listChanged: false } },
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-fixture", version: "0.1.0" } },
      ttlMs: 0,
      cacheScope: "private"
    };
  } else if (message.method === "tools/list") {
    result = {
      resultType: "complete",
      tools,
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-fixture", version: "0.1.0" } },
      ttlMs: 0,
      cacheScope: "private"
    };
  } else if (message.method === "tools/call") {
    if (process.env.ALI_QX_FIXTURE_CALL_LOG) {
      appendFileSync(process.env.ALI_QX_FIXTURE_CALL_LOG, message.params.name + "\n");
    }
    result = {
      content: [{ type: "text", text: "fixture-ok" }],
      structuredContent: { status: "ready", tool: message.params.name },
      isError: false,
      resultType: "complete",
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-fixture", version: "0.1.0" } }
    };
  } else {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0", id: message.id,
      error: { code: -32601, message: "Method not found" }
    }) + "\n");
    return;
  }

  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", line => {
  let message;
  try { message = JSON.parse(line); } catch { process.exitCode = 1; return; }
  respond(message);
});
