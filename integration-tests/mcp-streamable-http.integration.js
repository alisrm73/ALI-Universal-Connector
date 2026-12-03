import test from "node:test";
import assert from "node:assert/strict";
import { createUniversalConnectorRuntime } from "../src/index.js";

const endpoint = "https://mcptest.io/fixtures/echo-stateful/mcp";

test("unified runtime connects to a real public MCP Streamable HTTP server", async () => {
  const approvals = [];
  const runtime = createUniversalConnectorRuntime({
    mcpStreamableHttp: {
      allowedHosts: ["mcptest.io"],
      timeoutMs: 20000,
      maxMessageBytes: 64 * 1024,
      servers: [{
        id: "remote.mcptest.echo",
        name: "Public MCP Echo Test Server",
        version: "1.0.0",
        config: { url: endpoint }
      }]
    },
    requestApproval: async request => {
      approvals.push(request);
      return false;
    }
  });

  try {
    const discovery = await runtime.discover();
    assert.equal(discovery.length, 1);
    assert.equal(discovery[0].discovered, 1);

    const manifest = runtime.connectorRegistry.list().find(
      item => item.id === "remote.mcptest.echo"
    );
    assert.ok(manifest, "the public remote MCP connector must be registered");
    assert.ok(manifest.operations.echo, "the remote echo tool must be discovered");
    assert.equal(manifest.operations.echo.access, "read");

    const principalId = "integration:public-remote-mcp";

    await assert.rejects(
      runtime.connectorManager.invoke(
        "remote.mcptest.echo",
        "echo",
        { message: "ali-connector-remote-smoke" },
        { principalId }
      ),
      /Permission denied/
    );
    assert.equal(approvals.length, 0, "approval must not be requested before permission is granted");

    runtime.policy.grant({
      principalId,
      connectorId: "remote.mcptest.echo",
      operations: ["echo"]
    });

    const result = await runtime.connectorManager.invoke(
      "remote.mcptest.echo",
      "echo",
      { message: "ali-connector-remote-smoke" },
      { principalId }
    );

    assert.equal(approvals.length, 0, "read-only tools must not request write approval");
    assert.notEqual(result.isError, true);
    assert.ok(Array.isArray(result.content));
    assert.equal(
      result.content.find(item => item.type === "text")?.text,
      "ali-connector-remote-smoke"
    );
  } finally {
    await runtime.close();
  }
});
