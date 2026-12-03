import test from "node:test";
import assert from "node:assert/strict";
import {
  createUniversalConnectorRuntime,
  MCP_STDIO_TRANSPORT_ID,
  MCP_STREAMABLE_HTTP_TRANSPORT_ID,
  HTTP_JSON_TRANSPORT_ID,
  MCP_STDIO_PROVIDER_ID,
  MCP_STREAMABLE_HTTP_PROVIDER_ID,
  HTTP_API_PROVIDER_ID
} from "../src/index.js";

const remoteEndpoint = "https://mcp.example.test/mcp";

function fakeMcpFetch() {
  return async (_url, init = {}) => {
    if (!init.body) return new Response(null, { status: 202 });
    const message = JSON.parse(init.body);
    if (message.method === "server/discover") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0", id: message.id,
        error: { code: -32601, message: "Method not found" }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "initialize") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0", id: message.id,
        result: {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "universal-runtime-test", version: "1.0.0" }
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    if (message.method === "tools/list") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0", id: message.id,
        result: {
          tools: [{
            name: "readStatus",
            description: "Read a remote status",
            inputSchema: {
              type: "object",
              properties: {},
              additionalProperties: false
            },
            annotations: { readOnlyHint: true }
          }]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "tools/call") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0", id: message.id,
        result: { content: [{ type: "text", text: "remote-ok" }] }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected MCP method: ${message.method}`);
  };
}

function allProviderConfig({ httpFetch = async () => new Response("{}", {
  status: 200, headers: { "content-type": "application/json" }
}) } = {}) {
  return {
    mcpStdio: {
      allowedCommands: ["node"],
      servers: [{
        id: "local.tools",
        name: "Local tools",
        version: "1.0.0",
        config: { command: "node", args: ["/tmp/server.js"], cwd: "/tmp" }
      }]
    },
    mcpStreamableHttp: {
      allowedHosts: ["mcp.example.test"],
      fetchImpl: fakeMcpFetch(),
      servers: [{
        id: "remote.tools",
        name: "Remote tools",
        version: "1.0.0",
        config: { url: remoteEndpoint }
      }]
    },
    httpJson: {
      allowedHosts: ["api.example.test"],
      allowedMethods: ["GET", "POST"],
      fetchImpl: httpFetch,
      apis: [{
        id: "generic.api",
        name: "Generic API",
        version: "1.0.0",
        config: { baseUrl: "https://api.example.test" },
        operations: [
          {
            name: "readStatus",
            method: "GET",
            path: "/status",
            inputSchema: { type: "object", properties: {}, additionalProperties: false }
          },
          {
            name: "createItem",
            method: "POST",
            path: "/items",
            bodyParam: "payload",
            inputSchema: {
              type: "object",
              properties: { payload: { type: "object" } },
              required: ["payload"],
              additionalProperties: false
            }
          }
        ]
      }]
    }
  };
}

test("universal runtime wires every implemented transport and provider without connecting", async () => {
  const runtime = createUniversalConnectorRuntime(allProviderConfig());
  try {
    assert.deepEqual(runtime.providerIds, [
      MCP_STDIO_PROVIDER_ID,
      MCP_STREAMABLE_HTTP_PROVIDER_ID,
      HTTP_API_PROVIDER_ID
    ]);
    assert.deepEqual(runtime.discovery.listProviders(), runtime.providerIds);
    assert.deepEqual(runtime.transportRegistry.list(), [
      MCP_STDIO_TRANSPORT_ID,
      MCP_STREAMABLE_HTTP_TRANSPORT_ID,
      HTTP_JSON_TRANSPORT_ID
    ]);
    assert.equal(runtime.transportManager.openChannelCount, 0);
    assert.deepEqual(runtime.connectorRegistry.list(), []);
  } finally {
    assert.equal(await runtime.close(), true);
  }
  assert.equal(await runtime.close(), false);
  await assert.rejects(runtime.discover(), /closed/);
});

test("universal runtime requires at least one configured provider and validates configurations", () => {
  assert.throws(() => createUniversalConnectorRuntime(), /at least one/i);
  assert.throws(() => createUniversalConnectorRuntime({ httpJson: {} }), /allowlist/i);
  assert.throws(() => createUniversalConnectorRuntime({
    mcpStreamableHttp: { allowedHosts: ["mcp.example.test"], servers: [] }
  }), /server definitions/i);
});

test("universal runtime discovers remote MCP and HTTP API providers through one manager", async () => {
  const requests = [];
  let approveWrites = false;
  const runtime = createUniversalConnectorRuntime({
    mcpStreamableHttp: {
      allowedHosts: ["mcp.example.test"],
      fetchImpl: fakeMcpFetch(),
      servers: [{
        id: "remote.tools",
        name: "Remote tools",
        version: "1.0.0",
        config: { url: remoteEndpoint }
      }]
    },
    httpJson: {
      allowedHosts: ["api.example.test"],
      allowedMethods: ["GET", "POST"],
      fetchImpl: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200, headers: { "content-type": "application/json" }
        });
      },
      apis: [{
        id: "generic.api",
        name: "Generic API",
        version: "1.0.0",
        config: { baseUrl: "https://api.example.test" },
        operations: [
          {
            name: "readStatus",
            method: "GET",
            path: "/status",
            inputSchema: { type: "object", properties: {}, additionalProperties: false }
          },
          {
            name: "createItem",
            method: "POST",
            path: "/items",
            bodyParam: "payload",
            inputSchema: {
              type: "object",
              properties: { payload: { type: "object" } },
              required: ["payload"],
              additionalProperties: false
            }
          }
        ]
      }]
    },
    requestApproval: async () => approveWrites
  });

  try {
    const results = await runtime.discover();
    assert.equal(results.length, 2);
    assert.equal(runtime.connectorRegistry.list().length, 2);

    runtime.policy.grant({
      principalId: "test-user",
      connectorId: "remote.tools",
      operations: ["readStatus"]
    });
    runtime.policy.grant({
      principalId: "test-user",
      connectorId: "generic.api",
      operations: ["readStatus", "createItem"]
    });

    const remoteResult = await runtime.connectorManager.invoke(
      "remote.tools", "readStatus", {}, { principalId: "test-user" }
    );
    assert.equal(remoteResult.content[0].text, "remote-ok");

    const readResult = await runtime.connectorManager.invoke(
      "generic.api", "readStatus", {}, { principalId: "test-user" }
    );
    assert.deepEqual(readResult, { ok: true });

    await assert.rejects(
      runtime.connectorManager.invoke(
        "generic.api", "createItem", { payload: { title: "blocked" } },
        { principalId: "test-user" }
      ),
      /Approval required/
    );
    assert.equal(requests.length, 1, "denied write approval must stop before HTTP transport");

    approveWrites = true;
    const writeResult = await runtime.connectorManager.invoke(
      "generic.api", "createItem", { payload: { title: "allowed" } },
      { principalId: "test-user" }
    );
    assert.deepEqual(writeResult, { ok: true });
    assert.equal(requests.length, 2);
    assert.equal(requests[1].init.method, "POST");
    assert.deepEqual(JSON.parse(requests[1].init.body), { title: "allowed" });
  } finally {
    await runtime.close();
  }
});


test("universal runtime discovers and invokes a real local MCP STDIO child process", async () => {
  const { fileURLToPath } = await import("node:url");
  const fixturePath = fileURLToPath(
    new URL("../test-fixtures/universal-stdio-server.js", import.meta.url)
  );
  const principalId = "test-user:local-stdio";
  const runtime = createUniversalConnectorRuntime({
    mcpStdio: {
      allowedCommands: [process.execPath],
      servers: [{
        id: "local.stdio",
        name: "Local STDIO fixture",
        version: "1.0.0",
        config: {
          command: process.execPath,
          args: [fixturePath],
          cwd: process.cwd()
        }
      }]
    }
  });

  try {
    const discovered = await runtime.discover();
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].providerId, "mcp.stdio");
    assert.equal(discovered[0].discovered, 1);
    assert.equal(discovered[0].registered[0].id, "local.stdio");
    assert.equal(discovered[0].registered[0].name, "Local STDIO fixture");

    const manifest = runtime.connectorRegistry.list().find(item => item.id === "local.stdio");
    assert.ok(manifest);
    assert.equal(manifest.operations.readStatus.access, "read");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "local.stdio",
        "readStatus",
        {},
        { principalId }
      ),
      /Permission denied/
    );

    runtime.policy.grant({
      principalId,
      connectorId: "local.stdio",
      operations: ["readStatus"]
    });

    const result = await runtime.connectorManager.invoke(
      "local.stdio",
      "readStatus",
      {},
      { principalId }
    );

    assert.equal(result.structuredContent.status, "ready");
    assert.equal(result.structuredContent.transport, "stdio");
    assert.equal(result.content[0].text, "stdio-runtime-ok");
  } finally {
    await runtime.close();
  }
});
