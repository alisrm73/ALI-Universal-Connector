import { appendFileSync } from "node:fs";
import readline from "node:readline";

const tools = [{
  name: "readStatus",
  description: "Read a status value from the approved local MCP fixture.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true }
}];

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", line => {
  let request;
  try { request = JSON.parse(line); } catch { process.exitCode = 1; return; }
  if (request.method === "server/discover") {
    const meta = request.params?._meta ?? {};
    send({
      jsonrpc: "2.0", id: request.id,
      result: {
        resultType: "complete",
        supportedVersions: [meta["io.modelcontextprotocol/protocolVersion"] ?? "2026-07-28"],
        capabilities: { tools: { listChanged: false } },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "approved-local-mcp-fixture", version: "1.0.0" } },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    return;
  }
  if (request.method === "tools/list") {
    send({
      jsonrpc: "2.0", id: request.id,
      result: {
        resultType: "complete",
        tools,
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "approved-local-mcp-fixture", version: "1.0.0" } },
        ttlMs: 0,
        cacheScope: "private"
      }
    });
    return;
  }
  if (request.method === "tools/call") {
    const log = process.env.ALI_MCP_DISCOVERY_CALL_LOG;
    if (log) appendFileSync(log, `${request.params?.name ?? "unknown"}\n`);
    send({
      jsonrpc: "2.0", id: request.id,
      result: {
        resultType: "complete",
        content: [{ type: "text", text: "fixture-tool-called" }],
        structuredContent: { status: "called" },
        isError: false
      }
    });
    return;
  }
  send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: "Method not found." } });
});
