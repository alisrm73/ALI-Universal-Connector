import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  createUniversalConnectorRuntime,
  MCP_REQUEST_ONCE_STDIO_TRANSPORT_ID,
  MCP_REQUEST_ONCE_STDIO_PROVIDER_ID,
  McpRequestOnceStdioTransportAdapter
} from "../src/index.js";

const fixturePath = fileURLToPath(
  new URL("../test-fixtures/universal-stdio-server.js", import.meta.url)
);

function serverConfig() {
  return {
    id: "request.once.local",
    name: "Request Once Local Fixture",
    version: "1.0.0",
    config: {
      command: process.execPath,
      args: [fixturePath],
      cwd: process.cwd()
    }
  };
}

test("request-once adapter validates explicit command and environment allowlists", () => {
  const adapter = new McpRequestOnceStdioTransportAdapter({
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
    env: { UNAPPROVED: "value" }
  }), false);
});

test("universal runtime exposes request-once MCP as a separate optional provider", async () => {
  const runtime = createUniversalConnectorRuntime({
    mcpStdioRequestOnce: {
      allowedCommands: [process.execPath],
      servers: [serverConfig()]
    }
  });

  try {
    assert.deepEqual(runtime.providerIds, [MCP_REQUEST_ONCE_STDIO_PROVIDER_ID]);
    assert.deepEqual(runtime.transportRegistry.list(), [MCP_REQUEST_ONCE_STDIO_TRANSPORT_ID]);
    assert.equal(runtime.transportManager.openChannelCount, 0);
    assert.deepEqual(runtime.connectorRegistry.list(), []);
  } finally {
    await runtime.close();
  }
});

test("request-once runtime discovers then launches a fresh process for each tool invocation", async () => {
  const principalId = "test-user:request-once";
  const runtime = createUniversalConnectorRuntime({
    mcpStdioRequestOnce: {
      allowedCommands: [process.execPath],
      servers: [serverConfig()]
    }
  });

  try {
    const discovered = await runtime.discover(MCP_REQUEST_ONCE_STDIO_PROVIDER_ID);
    assert.equal(discovered.discovered, 1);
    assert.equal(discovered.registered[0].id, "request.once.local");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "request.once.local",
        "readStatus",
        {},
        { principalId }
      ),
      /Permission denied/
    );

    runtime.policy.grant({
      principalId,
      connectorId: "request.once.local",
      operations: ["readStatus"]
    });

    const first = await runtime.connectorManager.invoke(
      "request.once.local",
      "readStatus",
      {},
      { principalId }
    );
    const second = await runtime.connectorManager.invoke(
      "request.once.local",
      "readStatus",
      {},
      { principalId }
    );

    assert.equal(first.structuredContent.status, "ready");
    assert.equal(second.structuredContent.status, "ready");
    assert.equal(first.content[0].text, "stdio-runtime-ok");
    assert.equal(second.content[0].text, "stdio-runtime-ok");
  } finally {
    await runtime.close();
  }
  assert.equal(runtime.transportManager.openChannelCount, 0);
});


test("request-once invocation cancels the child process during startup", { timeout: 5000 }, async () => {
  const adapter = new McpRequestOnceStdioTransportAdapter({
    allowedCommands: [process.execPath]
  });
  const channel = await adapter.connect(serverConfig().config);
  channel.config.env = { FIXTURE_STARTUP_DELAY_MS: "4000" };
  const controller = new AbortController();
  const pending = adapter.invoke(channel, { toolName: "readStatus", arguments: {} }, {
    signal: controller.signal
  });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "MCP_REQUEST_ONCE_CANCELLED"
  );
});

test("request-once invocation cancels the child process during tool discovery", { timeout: 5000 }, async () => {
  const adapter = new McpRequestOnceStdioTransportAdapter({
    allowedCommands: [process.execPath]
  });
  const channel = await adapter.connect(serverConfig().config);
  channel.config.env = { FIXTURE_TOOLS_LIST_DELAY_MS: "4000" };
  const controller = new AbortController();
  const pending = adapter.invoke(channel, { toolName: "readStatus", arguments: {} }, {
    signal: controller.signal
  });
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "MCP_REQUEST_ONCE_CANCELLED"
  );
});
