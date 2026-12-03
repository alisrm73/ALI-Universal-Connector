import test from "node:test";
import assert from "node:assert/strict";
import {
  AndroidHostMcpTransportAdapter,
  TransportRegistry,
  TransportManager,
  createUniversalConnectorRuntime,
  ANDROID_HOST_MCP_TRANSPORT_ID,
  ANDROID_HOST_MCP_PROVIDER_ID
} from "../src/index.js";

const tools = [
  {
    name: "read_status",
    description: "Read a status value",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true }
  },
  {
    name: "write_status",
    description: "Write a status value",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  }
];

function createHost() {
  const calls = [];
  const opened = [];
  const closed = [];
  return {
    calls, opened, closed,
    async openSession({ serverId, protocol, signal }) {
      assert.equal(signal instanceof AbortSignal, true);
      opened.push({ serverId, protocol });
      return { sessionId: "session-01" };
    },
    async exchange({ serverId, sessionId, request, signal }) {
      assert.equal(signal instanceof AbortSignal, true);
      calls.push({ serverId, sessionId, method: request.method });
      let result;
      if (request.method === "initialize") {
        result = {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "android-session-fixture", version: "1.0.0" }
        };
      } else if (request.method === "tools/list") {
        result = { tools };
      } else if (request.method === "tools/call") {
        result = { content: [{ type: "text", text: request.params.name }] };
      } else {
        throw new Error("Unexpected MCP method: " + request.method);
      }
      return { jsonrpc: "2.0", id: request.id, result };
    },
    async closeSession({ serverId, sessionId }) {
      closed.push({ serverId, sessionId });
    }
  };
}

test("Android host transport opens, uses, and closes one authorized session", async () => {
  const host = createHost();
  const adapter = new AndroidHostMcpTransportAdapter(host);
  const registry = new TransportRegistry();
  registry.register(ANDROID_HOST_MCP_TRANSPORT_ID, adapter);
  const manager = new TransportManager({ registry });

  const { channelId } = await manager.connect(
    ANDROID_HOST_MCP_TRANSPORT_ID,
    { serverId: "sample.app" }
  );
  const metadata = await manager.describe(channelId);
  assert.equal(metadata.tools.length, 2);
  assert.equal(host.opened.length, 1);
  assert.deepEqual(host.calls.map(call => call.method), ["initialize", "tools/list"]);

  const result = await manager.invoke(
    channelId,
    { toolName: "read_status", arguments: {} },
    (await import("../src/core/internal-transport-capability.js")).INTERNAL_TRANSPORT_CAPABILITY
  );
  assert.equal(result.content[0].text, "read_status");
  assert.ok(host.calls.every(call => call.sessionId === "session-01"));
  await manager.close(channelId);
  assert.deepEqual(host.closed, [{ serverId: "sample.app", sessionId: "session-01" }]);
});

test("universal runtime registers Android host provider without changing existing providers", async () => {
  const host = createHost();
  const runtime = createUniversalConnectorRuntime({
    androidHostMcp: {
      host,
      servers: [{
        id: "android.sample",
        name: "Android sample",
        version: "1.0.0",
        config: { serverId: "sample.app" }
      }]
    },
    requestApproval: async () => false
  });

  try {
    assert.deepEqual(runtime.providerIds, [ANDROID_HOST_MCP_PROVIDER_ID]);
    assert.deepEqual(runtime.transportRegistry.list(), [ANDROID_HOST_MCP_TRANSPORT_ID]);
    const discovered = await runtime.discover();
    assert.equal(discovered[0].providerId, ANDROID_HOST_MCP_PROVIDER_ID);
    const manifest = runtime.connectorRegistry.list().find(item => item.id === "android.sample");
    assert.equal(manifest.operations.read_status.access, "read");
    assert.equal(manifest.operations.write_status.access, "write");

    runtime.policy.grant({
      principalId: "android-test-user",
      connectorId: "android.sample",
      operations: ["read_status", "write_status"]
    });
    const read = await runtime.connectorManager.invoke(
      "android.sample", "read_status", {}, { principalId: "android-test-user" }
    );
    assert.equal(read.content[0].text, "read_status");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "android.sample", "write_status", {}, { principalId: "android-test-user" }
      ),
      /Approval required/
    );
    assert.equal(host.calls.filter(call => call.method === "tools/call").length, 1,
      "denied writes must not reach the Android host");
  } finally {
    await runtime.close();
  }
  assert.equal(host.closed.length, 1);
});

test("Android host transport rejects invalid session identities and releases failed sessions", async () => {
  let closeCount = 0;
  const adapter = new AndroidHostMcpTransportAdapter({
    openSession: async () => ({ sessionId: "../invalid" }),
    exchange: async () => ({}),
    closeSession: async () => { closeCount += 1; }
  });
  await assert.rejects(
    adapter.connect({ serverId: "sample.app" }),
    /valid session identity/
  );
  assert.equal(closeCount, 0, "an invalid identity is not treated as an opened session");
});

test("universal runtime requires all Android host session callbacks", () => {
  assert.throws(() => createUniversalConnectorRuntime({
    androidHostMcp: { host: {}, servers: [] }
  }), /openSession.*exchange.*closeSession/);
});
