import test from "node:test";
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager,
  TransportRegistry,
  TransportManager,
  McpStdioTransportAdapter,
  createAliQxConnector
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, "..");
const fixture = resolve(repositoryRoot, "test-fixtures/qx-mcp-fixture.js");

function config() {
  return {
    command: process.execPath,
    args: [fixture],
    cwd: repositoryRoot,
    env: {}
  };
}

test("MCP stdio adapter negotiates the 2026 protocol and discovers QX tools", async () => {
  const adapter = new McpStdioTransportAdapter({ allowedCommands: [process.execPath] });
  assert.equal(await adapter.validateConfig(config()), true);

  const channel = await adapter.connect(config());
  try {
    assert.equal(channel.serverInfo.name, "ali-qx-mcp-bridge");
    assert.ok(channel.tools.has("qx_environment_list"));
    assert.ok(channel.tools.has("qx_repair_execute"));
    const health = await adapter.health(channel);
    assert.deepEqual(health, { connected: true, toolCount: 5 });
  } finally {
    await adapter.close(channel);
  }
});

test("MCP stdio adapter rejects non-allowlisted commands and unsafe config", () => {
  const adapter = new McpStdioTransportAdapter({ allowedCommands: ["node"] });
  assert.equal(adapter.validateConfig(config()), false);
  assert.equal(adapter.validateConfig({
    command: "node",
    args: ["-e", "process.exit(0)"],
    cwd: repositoryRoot
  }), false);
  assert.equal(adapter.validateConfig({
    command: "node",
    args: [fixture],
    cwd: "relative/path"
  }), false);
  assert.equal(adapter.validateConfig({
    command: "node",
    args: [fixture],
    cwd: repositoryRoot,
    env: { PATH: "/tmp/attacker" }
  }), false);
});

test("ALI-QX connector exposes only supported read-only tools", async () => {
  const adapter = new McpStdioTransportAdapter({ allowedCommands: [process.execPath] });
  const channel = await adapter.connect(config());
  try {
    const connector = createAliQxConnector({
      channelId: "qx-channel",
      tools: [...channel.tools.values()]
    });

    assert.deepEqual(connector.exposedTools, ["qx_environment_list", "qx_project_list", "qx_workspace_read"]);
    assert.ok(connector.skippedTools.includes("qx_repair_execute"));
    assert.ok(connector.skippedTools.includes("qx_repair_preview"));
    assert.ok(Object.values(connector.manifest.operations).every(operation => operation.access === "read"));
  } finally {
    await adapter.close(channel);
  }
});

test("ALI-QX operations pass through ConnectorManager permissions and MCP transport", async () => {
  const adapter = new McpStdioTransportAdapter({ allowedCommands: [process.execPath] });
  const discoveryChannel = await adapter.connect(config());
  const discoveredTools = [...discoveryChannel.tools.values()];
  await adapter.close(discoveryChannel);

  const transportRegistry = new TransportRegistry();
  transportRegistry.register("mcp-stdio", adapter);
  const transportManager = new TransportManager({ registry: transportRegistry });
  const channel = await transportManager.connect("mcp-stdio", config());

  try {
    const connector = createAliQxConnector({
      channelId: channel.channelId,
      tools: discoveredTools
    });
    const registry = new ConnectorRegistry();
    registry.register(connector.manifest, connector.handlers);

    const policy = new PermissionPolicy();
    policy.grant({
      principalId: "user:ali",
      connectorId: "ali-qx",
      operations: ["qx_environment_list"]
    });
    const manager = new ConnectorManager({ registry, policy, transportManager });

    const result = await manager.invoke(
      "ali-qx",
      "qx_environment_list",
      {},
      { principalId: "user:ali" }
    );
    assert.equal(result.structuredContent.providers[0].id, "termux-local");
  } finally {
    await transportManager.close(channel.channelId);
  }
});

test("ungranted ALI-QX MCP operations are denied before transport invocation", async () => {
  let transportCalls = 0;
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  registry.register({
    id: "ali-qx",
    name: "ALI-QX",
    version: "1.0.0",
    operations: {
      qx_environment_list: {
        access: "read",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        outputSchema: { type: "object" }
      }
    }
  }, {
    qx_environment_list: async (_input, context) => {
      transportCalls += 1;
      return context.invokeTransport("channel", { toolName: "qx_environment_list", arguments: {} });
    }
  });
  const manager = new ConnectorManager({ registry, policy });
  await assert.rejects(manager.invoke("ali-qx", "qx_environment_list", {}, { principalId: "user:ali" }), /Permission denied/);
  assert.equal(transportCalls, 0);
});
