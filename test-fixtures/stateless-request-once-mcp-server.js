let input = "";
for await (const chunk of process.stdin) input += chunk;
const [envelopeLine, requestLine] = input.trimEnd().split(/\r?\n/);
const envelope = JSON.parse(envelopeLine);
const request = JSON.parse(requestLine);
if (envelope.fixtureEnvelope !== "accepted") process.exit(21);
if (request.params?._meta?.["io.modelcontextprotocol/protocolVersion"] !== "2026-07-28") process.exit(22);
if (!request.params?._meta?.["io.modelcontextprotocol/clientCapabilities"]) process.exit(23);

let result;
if (request.method === "server/discover") {
  result = {
    resultType: "complete",
    _meta: { "io.modelcontextprotocol/serverInfo": { name: "stateless-fixture", version: "1.0.0" } }
  };
} else if (request.method === "tools/list") {
  result = {
    resultType: "complete",
    tools: [{
      name: "readStatus",
      description: "Read fixture status",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true }
    }]
  };
} else if (request.method === "tools/call") {
  if (request.params?.name !== "readStatus") process.exit(24);
  result = {
    content: [{ type: "text", text: "stateless-fixture-ok" }],
    structuredContent: { status: "ready" },
    isError: false
  };
} else {
  process.exit(25);
}
process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }) + "\n");
