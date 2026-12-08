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
  const grants = new Set();
  const calls = [];
  return {
    records,
    grants,
    calls,
    async openSession(serverId, protocol) {
      calls.push({ operation: "openSession", serverId, protocol });
      return { sessionId: "android-session-01" };
    },
    async exchange(serverId, sessionId, request) {
      calls.push({ operation: "exchange", serverId, sessionId, method: request.method });
      let result;
      if (request.method === "initialize") {
        result = {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "android-fixture", version: "1.0.0" }
        };
      } else if (request.method === "tools/list") {
        result = { tools: [tool] };
      } else if (request.method === "tools/call") {
        result = { content: [{ type: "text", text: "android-runtime-ok" }] };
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
    },
    async hasOperationPermission(principalId, connectorId, operation) {
      return grants.has([principalId, connectorId, operation].join("|"));
    }
  };
}

test("embedded Android runtime discovers MCP tools and uses only the native host and Keystore bridges", async () => {
  const nativeModule = createNativeModule();
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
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

    const principalId = "test:android-runtime";
    await assert.rejects(
      runtime.connectorManager.invoke("android.fixture", "sample_read", {}, { principalId }),
      /Permission denied/
    );
    nativeModule.grants.add([principalId, "android.fixture", "sample_read"].join("|"));
    const result = await runtime.connectorManager.invoke(
      "android.fixture", "sample_read", {}, { principalId }
    );
    assert.equal(result.content[0].text, "android-runtime-ok");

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

test("embedded Android runtime requires an authenticated native host and an approved server list", () => {
  assert.throws(() => createAndroidConnectorRuntime(), /Android host bridge is required/);
  const nativeModule = createNativeModule();
  assert.throws(
    () => createAndroidConnectorRuntime({ nativeModule, servers: [] }),
    /approved Android MCP server is required/
  );
});
