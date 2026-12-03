import { appendFileSync } from "node:fs";
import readline from "node:readline";

const PROTOCOL_VERSION = "2026-07-28";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const toolNames = [
  "qx_environment_list",
  "qx_project_list",
  "qx_project_select",
  "qx_project_manifest_validate",
  "qx_project_diagnose",
  "qx_repair_propose",
  "qx_repair_preview",
  "qx_project_draft_create",
  "qx_project_review_submit",
  "qx_project_approve",
  "qx_smart_test",
  "qx_repair_execute",
  "qx_future_tool"
];
const tools = toolNames.map(name => ({
  name,
  description: `Fixture operation: ${name}`,
  inputSchema: { type: "object", properties: {}, additionalProperties: false }
}));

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
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-access-fixture", version: "0.1.0" } },
      ttlMs: 0,
      cacheScope: "private"
    };
  } else if (message.method === "tools/list") {
    result = {
      resultType: "complete",
      tools,
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-access-fixture", version: "0.1.0" } },
      ttlMs: 0,
      cacheScope: "private"
    };
  } else if (message.method === "tools/call") {
    if (process.env.ALI_QX_ACCESS_FIXTURE_CALL_LOG) {
      appendFileSync(process.env.ALI_QX_ACCESS_FIXTURE_CALL_LOG, message.params.name + "\n");
    }
    result = {
      content: [{ type: "text", text: "fixture-ok" }],
      structuredContent: { status: "ready", tool: message.params.name },
      isError: false,
      resultType: "complete",
      _meta: { [SERVER_INFO_KEY]: { name: "ali-qx-access-fixture", version: "0.1.0" } }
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
