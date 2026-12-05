import test from "node:test";
import assert from "node:assert/strict";
import { createAndroidConnectorRuntime } from "../src/runtime/android-connector-runtime.js";

const tool = {
  name: "sample_read",
  description: "Read a sample value",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true }
};

function createNativeModule() {
  const records = new Map();
  const calls = [];
  return {
    records,
    calls,
    async openSession(serverId, protocol) {
      calls.push({ operation: "openSession", serverId, protocol });
      return { sessionId: "hermes-session-01" };
    },
    async exchange(serverId, sessionId, request) {
      calls.push({ operation: "exchange", serverId, sessionId, method: request.method });
      let result;
      if (request.method === "initialize") {
        result = {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "hermes-fixture", version: "1.0.0" }
        };
      } else if (request.method === "tools/list") {
        result = { tools: [tool] };
      } else if (request.method === "tools/call") {
        result = { content: [{ type: "text", text: "hermes-runtime-ok" }] };
      } else {
        throw new Error("Unexpected MCP method: " + request.method);
      }
      return { jsonrpc: "2.0", id: request.id, result };
    },
    async closeSession(serverId, sessionId) {
      calls.push({ operation: "closeSession", serverId, sessionId });
      return { closed: true };
    },
    async storeCredential(reference, principalId, connectorId, secretBase64) {
      records.set(reference, { principalId, connectorId, secretBase64 });
    },
    async retrieveCredential(reference, principalId, connectorId) {
      const item = records.get(reference);
      if (!item || item.principalId !== principalId || item.connectorId !== connectorId) return null;
      return item.secretBase64;
    },
    async deleteCredential(reference, principalId, connectorId) {
      const item = records.get(reference);
      if (item && item.principalId === principalId && item.connectorId === connectorId) records.delete(reference);
    }
  };
}

test("Android runtime uses only the native host path for MCP and credentials", async () => {
  const nativeModule = createNativeModule();
  let nextId = 0;
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
    createId: () => "test-id-" + (++nextId),
    servers: [{
      id: "android.fixture",
      name: "Android Fixture",
      version: "1.0.0",
      config: { serverId: "fixture.server", protocol: "mcp" }
    }]
  });

  try {
    assert.deepEqual(runtime.providerIds, ["android.host.mcp"]);
    const discovery = await runtime.discover();
    assert.equal(discovery.registered[0].id, "android.fixture");

    const principalId = "test:hermes-runtime";
    await assert.rejects(
      runtime.connectorManager.invoke("android.fixture", "sample_read", {}, { principalId }),
      /Permission denied/
    );
    runtime.policy.grant({
      principalId,
      connectorId: "android.fixture",
      operations: ["sample_read"]
    });
    const result = await runtime.connectorManager.invoke(
      "android.fixture", "sample_read", {}, { principalId }
    );
    assert.equal(result.content[0].text, "hermes-runtime-ok");

    const saved = await runtime.credentialVault.store({
      principalId,
      connectorId: "android.fixture",
      name: "token",
      secret: new Uint8Array([0, 1, 2, 253, 254, 255])
    });
    await runtime.credentialVault.withCredential({
      reference: saved.reference,
      principalId,
      connectorId: "android.fixture"
    }, async secret => assert.deepEqual([...secret], [0, 1, 2, 253, 254, 255]));
  } finally {
    await runtime.close();
  }

  assert.equal(nativeModule.calls.at(-1).operation, "closeSession");
  assert.equal(nativeModule.records.size, 1);
});

test("Android runtime requires explicit native host and server configuration", () => {
  assert.throws(() => createAndroidConnectorRuntime(), /native module is required/);
  assert.throws(() => createAndroidConnectorRuntime({
    nativeModule: createNativeModule(),
    servers: []
  }), /server is required/);
});
