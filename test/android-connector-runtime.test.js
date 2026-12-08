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
    /At least one explicitly approved/
  );
});


test("embedded Android runtime can register an explicitly allowlisted HTTPS JSON API with read grants and per-write approval", async () => {
  const nativeModule = createNativeModule();
  const requests = [];
  const approvals = [];
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
    httpJson: {
      allowedHosts: ["api.example.test"],
      allowedMethods: ["GET", "POST"],
      fetchImpl: async (target, options) => {
        requests.push({ url: target.toString(), method: options.method });
        return new Response(JSON.stringify({ ok: true, method: options.method }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      },
      apis: [{
        id: "remote.api",
        name: "Remote API",
        version: "1.0.0",
        config: { baseUrl: "https://api.example.test" },
        operations: [
          {
            name: "read_item",
            method: "GET",
            path: "/items/{itemId}",
            pathParams: ["itemId"],
            inputSchema: {
              type: "object",
              properties: { itemId: { type: "string" } },
              required: ["itemId"],
              additionalProperties: false
            }
          },
          {
            name: "create_item",
            method: "POST",
            path: "/items",
            bodyParam: "body",
            inputSchema: {
              type: "object",
              properties: { body: { type: "object" } },
              required: ["body"],
              additionalProperties: false
            }
          }
        ]
      }]
    },
    requestApproval: async approval => {
      approvals.push({ operation: approval.operation, access: approval.access });
      return true;
    }
  });

  const principalId = "test:android-http";
  const connectorId = "remote.api";
  try {
    assert.deepEqual(runtime.providerIds, ["http.json"]);
    const discovery = await runtime.discover();
    assert.equal(discovery.registered[0].id, connectorId);

    await assert.rejects(
      runtime.connectorManager.invoke(connectorId, "read_item", { itemId: "42" }, { principalId }),
      /Permission denied/
    );
    nativeModule.grants.add([principalId, connectorId, "read_item"].join("|"));
    const readResult = await runtime.connectorManager.invoke(
      connectorId, "read_item", { itemId: "42" }, { principalId }
    );
    assert.deepEqual(readResult, { ok: true, method: "GET" });
    assert.equal(requests[0].url, "https://api.example.test/items/42");

    nativeModule.grants.add([principalId, connectorId, "create_item"].join("|"));
    const writeResult = await runtime.connectorManager.invoke(
      connectorId, "create_item", { body: { title: "sample" } }, { principalId }
    );
    assert.deepEqual(writeResult, { ok: true, method: "POST" });
    assert.deepEqual(approvals, [{ operation: "create_item", access: "write" }]);
  } finally {
    await runtime.close();
  }
});

test("embedded Android HTTPS JSON transport defaults to read-only methods", async () => {
  const nativeModule = createNativeModule();
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
    requestApproval: async () => true,
    httpJson: {
      allowedHosts: ["api.example.test"],
      apis: [{
        id: "read.only",
        name: "Read Only API",
        version: "1.0.0",
        config: { baseUrl: "https://api.example.test" },
        operations: [{
          name: "create_item",
          method: "POST",
          path: "/items",
          inputSchema: { type: "object", properties: {}, additionalProperties: false }
        }]
      }]
    }
  });
  try {
    await runtime.discover();
    const principalId = "test:android-http";
    nativeModule.grants.add([principalId, "read.only", "create_item"].join("|"));
    await assert.rejects(
      runtime.connectorManager.invoke("read.only", "create_item", {}, { principalId }),
      /not allowlisted: POST/
    );
  } finally {
    await runtime.close();
  }
});

test("embedded Android runtime registers remote MCP only with an explicit HTTPS host allowlist", async () => {
  const nativeModule = createNativeModule();
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
    mcpStreamableHttp: {
      allowedHosts: ["mcp.example.test"],
      servers: [{
        id: "remote.mcp.fixture",
        name: "Remote MCP Fixture",
        version: "1.0.0",
        config: { url: "https://mcp.example.test/mcp" }
      }]
    }
  });

  try {
    assert.deepEqual(runtime.providerIds, ["mcp.streamable-http"]);
  } finally {
    await runtime.close();
  }

  assert.throws(() => createAndroidConnectorRuntime({
    nativeModule: createNativeModule(),
    mcpStreamableHttp: {
      allowedHosts: ["MCP.EXAMPLE.TEST"],
      servers: [{
        id: "remote.mcp.invalid",
        name: "Invalid Remote MCP",
        version: "1.0.0",
        config: { url: "https://mcp.example.test/mcp" }
      }]
    }
  }), /lowercase MCP HTTPS host/);
});


test("embedded Android runtime isolates a failed remote provider from a healthy Android Messenger provider", async () => {
  const nativeModule = createNativeModule();
  const runtime = createAndroidConnectorRuntime({
    nativeModule,
    servers: [{
      id: "android.healthy",
      name: "Healthy Android Provider",
      version: "1.0.0",
      config: { serverId: "healthy.server", protocol: "mcp" }
    }],
    mcpStreamableHttp: {
      allowedHosts: ["mcp.example.test"],
      fetchImpl: async () => { throw new Error("remote endpoint unavailable"); },
      servers: [{
        id: "remote.unavailable",
        name: "Unavailable Remote MCP",
        version: "1.0.0",
        config: { url: "https://mcp.example.test/mcp" }
      }]
    }
  });

  try {
    const results = await runtime.discover();
    assert.equal(results.length, 2);
    assert.equal(results[0].providerId, "android.host.mcp");
    assert.equal(results[0].registered[0].id, "android.healthy");
    assert.equal(results[1].providerId, "mcp.streamable-http");
    assert.match(results[1].error, /remote endpoint unavailable|MCP HTTP request failed/i);
    assert.equal(runtime.connectorRegistry.get("android.healthy").id, "android.healthy");
  } finally {
    await runtime.close();
  }
});
