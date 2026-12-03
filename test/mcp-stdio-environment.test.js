import test from "node:test";
import assert from "node:assert/strict";
import { McpStdioTransportAdapter } from "../src/transports/mcp-stdio-adapter.js";

const script = "/opt/example/mcp-server.js";
const cwd = "/opt/example";

function config(env = {}) {
  return { command: "node", args: [script], cwd, env };
}

test("MCP stdio environment is deny-by-default", () => {
  const adapter = new McpStdioTransportAdapter({ allowedCommands: ["node"] });
  assert.equal(adapter.validateConfig(config()), true);
  assert.equal(adapter.validateConfig(config({ APP_DATA_DIR: "/var/lib/example" })), false);
  assert.equal(adapter.validateConfig(config({ ALI_QX_MCP_REGISTRY_DIR: "/var/lib/qx" })), false);
});

test("applications can explicitly allow their own environment variables", () => {
  const adapter = new McpStdioTransportAdapter({
    allowedCommands: ["node"],
    allowedEnvironmentKeys: ["APP_DATA_DIR"]
  });
  assert.equal(adapter.validateConfig(config({ APP_DATA_DIR: "/var/lib/example" })), true);
  assert.equal(adapter.validateConfig(config({ ALI_QX_MCP_REGISTRY_DIR: "/var/lib/qx" })), false);
});

test("environment values remain strings and bounded", () => {
  const adapter = new McpStdioTransportAdapter({
    allowedCommands: ["node"],
    allowedEnvironmentKeys: ["APP_DATA_DIR"]
  });
  assert.equal(adapter.validateConfig(config({ APP_DATA_DIR: 42 })), false);
  assert.equal(adapter.validateConfig(config({ APP_DATA_DIR: "x".repeat(4097) })), false);
  assert.equal(adapter.validateConfig(config({ APP_DATA_DIR: "bad\\0value" })), false);
});
