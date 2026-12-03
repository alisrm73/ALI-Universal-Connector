import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  createUniversalConnectorRuntime,
  MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID,
  MCP_STATELESS_REQUEST_ONCE_STDIO_TRANSPORT_ID,
  McpStatelessRequestOnceStdioTransportAdapter
} from "../src/index.js";

const fixturePath = fileURLToPath(
  new URL("../test-fixtures/stateless-request-once-mcp-server.js", import.meta.url)
);

function serverConfig() {
  return {
    id: "stateless.request.once",
    name: "Stateless Request Once Fixture",
    version: "1.0.0",
    config: {
      command: process.execPath,
      args: [fixturePath],
      cwd: process.cwd(),
      profile: {
        protocolVersion: "2026-07-28",
        envelope: { fixtureEnvelope: "accepted" },
        clientCapabilities: {}
      }
    }
  };
}

test("stateless request-once adapter validates process, profile, and environment allowlists", () => {
  const adapter = new McpStatelessRequestOnceStdioTransportAdapter({
    allowedCommands: [process.execPath],
    allowedEnvironmentKeys: ["FIXTURE_MODE"]
  });
  assert.equal(adapter.validateConfig(serverConfig().config), true);
  assert.equal(adapter.validateConfig({
    ...serverConfig().config,
    command: "unapproved-command"
  }), false);
  assert.equal(adapter.validateConfig({
    ...serverConfig().config,
    profile: { protocolVersion: "2026-07-28", envelope: [] }
  }), false);
  assert.equal(adapter.validateConfig({
    ...serverConfig().config,
    env: { UNAPPROVED: "value" }
  }), false);
});

test("universal runtime discovers and invokes stateless request-once MCP tools", async () => {
  const principalId = "test-user:stateless-request-once";
  const runtime = createUniversalConnectorRuntime({
    mcpStatelessRequestOnce: {
      allowedCommands: [process.execPath],
      servers: [serverConfig()]
    }
  });

  try {
    assert.deepEqual(runtime.providerIds, [MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID]);
    assert.deepEqual(runtime.transportRegistry.list(), [MCP_STATELESS_REQUEST_ONCE_STDIO_TRANSPORT_ID]);
    assert.equal(runtime.transportManager.openChannelCount, 0);

    const discovered = await runtime.discover(MCP_STATELESS_REQUEST_ONCE_STDIO_PROVIDER_ID);
    assert.equal(discovered.discovered, 1);
    assert.equal(discovered.registered[0].id, "stateless.request.once");

    const definition = runtime.connectorRegistry.get("stateless.request.once");
    assert.equal(definition.operations.readStatus.access, "read");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "stateless.request.once",
        "readStatus",
        {},
        { principalId }
      ),
      /Permission denied/
    );
    runtime.policy.grant({
      principalId,
      connectorId: "stateless.request.once",
      operations: ["readStatus"]
    });

    const result = await runtime.connectorManager.invoke(
      "stateless.request.once",
      "readStatus",
      {},
      { principalId }
    );
    assert.equal(result.structuredContent.status, "ready");
    assert.equal(result.content[0].text, "stateless-fixture-ok");
  } finally {
    await runtime.close();
  }
  assert.equal(runtime.transportManager.openChannelCount, 0);
});

test("stateless request-once adapter supports health checks and optional discovery method", async () => {
  const adapter = new McpStatelessRequestOnceStdioTransportAdapter({
    allowedCommands: [process.execPath]
  });
  const config = {
    ...serverConfig().config,
    profile: {
      protocolVersion: "2026-07-28",
      envelope: { fixtureEnvelope: "accepted" },
      discoverMethod: null
    }
  };
  const channel = await adapter.connect(config);
  assert.equal(adapter.describe(channel).tools[0].name, "readStatus");
  assert.deepEqual(await adapter.health(channel), { connected: true, toolCount: 1 });
  await adapter.close(channel);
});
