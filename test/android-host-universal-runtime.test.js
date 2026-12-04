import test from "node:test";
import assert from "node:assert/strict";
import { createUniversalConnectorRuntime } from "../src/runtime/universal-connector-runtime.js";

const sampleTool = {
  name: "sample_read",
  description: "Read a sample value",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true }
};

function createAndroidHostFixture() {
  const calls = [];
  return {
    calls,
    host: {
      openSession: async ({ serverId, protocol }) => {
        calls.push({ operation: "openSession", serverId, protocol });
        return { sessionId: "android-session-01" };
      },
      exchange: async ({ serverId, sessionId, request }) => {
        calls.push({ operation: "exchange", serverId, sessionId, method: request.method });
        let result;
        if (request.method === "initialize") {
          result = {
            protocolVersion: "2025-11-25",
            capabilities: { tools: {} },
            serverInfo: { name: "android-host-fixture", version: "1.0.0" }
          };
        } else if (request.method === "tools/list") {
          result = { tools: [sampleTool] };
        } else if (request.method === "tools/call") {
          result = { content: [{ type: "text", text: "android-runtime-ok" }] };
        } else {
          throw new Error("Unexpected MCP method: " + request.method);
        }
        return { jsonrpc: "2.0", id: request.id, result };
      },
      closeSession: async ({ serverId, sessionId }) => {
        calls.push({ operation: "closeSession", serverId, sessionId });
        return { closed: true };
      }
    }
  };
}

test("universal runtime composes Android Host MCP with discovery, permission checks, invocation, and close", async () => {
  const fixture = createAndroidHostFixture();
  const runtime = createUniversalConnectorRuntime({
    androidHostMcp: {
      host: fixture.host,
      servers: [{
        id: "android.fixture",
        name: "Android Host Fixture",
        version: "1.0.0",
        config: { serverId: "fixture.server", protocol: "mcp" }
      }]
    }
  });

  try {
    assert.deepEqual(runtime.providerIds, ["android.host.mcp"]);

    const discovery = await runtime.discover("android.host.mcp");
    assert.equal(discovery.discovered, 1);
    assert.equal(discovery.registered.length, 1);
    assert.equal(discovery.registered[0].id, "android.fixture");

    const principalId = "test:android-host-runtime";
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
      "android.fixture",
      "sample_read",
      {},
      { principalId }
    );
    assert.equal(result.content[0].text, "android-runtime-ok");
    assert.deepEqual(
      fixture.calls.filter(call => call.operation === "exchange").map(call => call.method),
      ["initialize", "tools/list", "tools/call"]
    );
  } finally {
    await runtime.close();
  }

  assert.equal(fixture.calls.at(-1).operation, "closeSession");
  assert.equal(fixture.calls.at(-1).sessionId, "android-session-01");
});
