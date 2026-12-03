import test from "node:test";
import assert from "node:assert/strict";
import {
  AndroidHostMcpTransportAdapter,
  TransportRegistry,
  TransportManager
} from "../src/index.js";

const tool = {
  name: "sample_read",
  description: "Read a sample value",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true }
};

function createExchange() {
  const calls = [];
  const exchange = async ({ serverId, request, signal }) => {
    calls.push({ serverId, request });
    assert.equal(signal instanceof AbortSignal, true);
    let result;
    if (request.method === "initialize") {
      result = {
        protocolVersion: "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "android-fixture", version: "1.0.0" }
      };
    } else if (request.method === "server/discover") {
      result = {
        resultType: "complete",
        supportedVersions: ["2026-07-28"],
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "ali-qx-fixture", version: "1.0.0" } }
      };
    } else if (request.method === "tools/list") {
      result = { tools: [tool] };
    } else if (request.method === "tools/call") {
      result = { content: [{ type: "text", text: "read-only-result" }] };
    } else {
      throw new Error("Unexpected method: " + request.method);
    }
    return { jsonrpc: "2.0", id: request.id, result };
  };
  return {\n    exchange, calls,\n    openSession: async () => ({ sessionId: "session-fixture" }),\n    closeSession: async () => {}\n  };
}

test("Android host transport discovers and invokes standard MCP through injected exchange", async () => {
  const { exchange, calls } = createExchange();
  const adapter = new AndroidHostMcpTransportAdapter({ exchange });
  const registry = new TransportRegistry();
  registry.register("android.host.mcp", adapter);
  const manager = new TransportManager({ registry });
  const { channelId } = await manager.connect("android.host.mcp", { serverId: "fixture.server" });
  const metadata = await manager.describe(channelId);
  assert.equal(metadata.tools.length, 1);
  assert.equal(metadata.tools[0].name, "sample_read");
  const result = await adapter.invoke(
    (await manager.registry.get("android.host.mcp").connect({ serverId: "fixture.server" })),
    { toolName: "sample_read", arguments: {} }
  );
  assert.equal(result.content[0].text, "read-only-result");
  assert.deepEqual(calls.map(call => call.request.method), [
    "initialize", "tools/list", "initialize", "tools/list", "tools/call"
  ]);
  await manager.close(channelId);
});

test("Android host transport supports ALI-QX custom discovery dialect without process spawning", async () => {
  const { exchange, calls } = createExchange();
  const adapter = new AndroidHostMcpTransportAdapter({ exchange });
  const channel = await adapter.connect({ serverId: "ali.qx", protocol: "ali-qx" });
  assert.equal(adapter.describe(channel).tools[0].name, "sample_read");
  const result = await adapter.invoke(channel, { toolName: "sample_read", arguments: {} });
  assert.equal(result.content[0].text, "read-only-result");
  assert.equal(calls[0].request.method, "server/discover");
  assert.equal(calls[0].request.params._meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
  assert.equal(calls.at(-1).request.params._meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
  await adapter.close(channel);
});

test("Android host transport rejects missing authorization identity and invalid responses", async () => {
  const adapter = new AndroidHostMcpTransportAdapter({\n    openSession: async () => ({ sessionId: "session-fixture" }),\n    exchange: async () => ({}),\n    closeSession: async () => {}\n  });
  assert.equal(adapter.validateConfig({ command: "node", args: [] }), false);
  assert.equal(adapter.validateConfig({ serverId: "../other" }), false);
  await assert.rejects(() => adapter.connect({ serverId: "valid.server" }), /invalid JSON-RPC response/);
});

test("Android host transport never accepts a shell command as a server identity", () => {
  const adapter = new AndroidHostMcpTransportAdapter({ exchange: async () => ({}) });
  assert.equal(adapter.validateConfig({ serverId: "node -e evil" }), false);
});
