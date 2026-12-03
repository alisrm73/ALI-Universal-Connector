import test from "node:test";
import assert from "node:assert/strict";
import { ApplicationDiscovery, LocalMcpConfigDiscoverySource } from "../src/index.js";

function server(overrides = {}) {
  return {
    id: "local.mcp",
    name: "Local MCP server",
    version: "1.0.0",
    approved: true,
    config: {
      command: "/path/that/must/not/be/executed",
      args: ["--stdio"],
      cwd: "/tmp/mcp",
      env: { HOME: "/tmp/test-home" }
    },
    ...overrides
  };
}

test("discovers explicitly approved local MCP configuration without spawning a process", async () => {
  const source = new LocalMcpConfigDiscoverySource({ servers: [server()] });
  const discovery = new ApplicationDiscovery({ sources: [{ id: "local.mcp", source }] });

  const result = await discovery.discover();
  assert.equal(result.discovered, 1);
  assert.equal(result.candidates[0].id, "local.mcp");
  assert.equal(result.candidates[0].sourceType, "local-mcp-config");
  assert.deepEqual(result.candidates[0].capabilities, [
    { protocol: "mcp-stdio", evidenceIndex: 0 }
  ]);
  assert.equal(JSON.stringify(result.candidates).includes("must/not/be/executed"), false);
  assert.equal(JSON.stringify(result.candidates).includes("test-home"), false);
  assert.deepEqual(source.getServerConfiguration("local.mcp").config, server().config);
  await discovery.close();
});

test("requires explicit approval before a local MCP config becomes a candidate", () => {
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({ servers: [server({ approved: false })] }),
    /explicit approved: true/
  );
});

test("rejects malformed, duplicate, or excessive local MCP server records", () => {
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({ servers: [server({ id: "INVALID" })] }),
    /valid id/
  );
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({ servers: [server(), server()] }),
    /Duplicate local MCP server id/
  );
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({ servers: [] }),
    /Between 1 and 100/
  );
});

test("rejects shell execution and unsupported local MCP config fields", () => {
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({
      servers: [server({ config: { ...server().config, shell: true } })]
    }),
    /unsupported fields/
  );
});

test("validates bounded command arguments and environment entries", () => {
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({
      servers: [server({ config: { ...server().config, args: Array(65).fill("x") } })]
    }),
    /at most 64/
  );
  assert.throws(
    () => new LocalMcpConfigDiscoverySource({
      servers: [server({ config: { ...server().config, env: { "bad-key": "x" } } })]
    }),
    /invalid key or value/
  );
});

test("returns a defensive copy of the approved server configuration", () => {
  const source = new LocalMcpConfigDiscoverySource({ servers: [server()] });
  const first = source.getServerConfiguration("local.mcp");
  first.config.args.push("mutated");
  assert.deepEqual(source.getServerConfiguration("local.mcp").config.args, ["--stdio"]);
});

test("supports abort and close lifecycle", async () => {
  const source = new LocalMcpConfigDiscoverySource({ servers: [server()] });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(source.discover({ signal: controller.signal }), /aborted/);
  await source.close();
  assert.throws(() => source.getServerConfiguration("local.mcp"), /Unknown approved/);
});
