import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ApplicationDiscovery,
  LocalMcpConfigDiscoverySource,
  discoverAndConnectLocalMcp
} from "../src/index.js";

const fixturePath = fileURLToPath(
  new URL("../test-fixtures/approved-local-mcp-server.js", import.meta.url)
);

function createSources(callLog) {
  const configSource = new LocalMcpConfigDiscoverySource({
    servers: [{
      id: "approved.local",
      name: "Approved local MCP",
      version: "1.0.0",
      approved: true,
      config: {
        command: process.execPath,
        args: [fixturePath],
        cwd: process.cwd(),
        env: { ALI_MCP_DISCOVERY_CALL_LOG: callLog }
      }
    }]
  });
  const applicationDiscovery = new ApplicationDiscovery({
    sources: [{ id: "local.mcp", source: configSource }]
  });
  return { configSource, applicationDiscovery };
}

test("automatically connects and registers explicitly approved discovered local MCP servers without calling tools", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "approved-local-mcp-"));
  const callLog = resolve(directory, "tool-calls.log");
  const { configSource, applicationDiscovery } = createSources(callLog);
  const connected = await discoverAndConnectLocalMcp({
    applicationDiscovery,
    sourceId: "local.mcp",
    configSource,
    allowedCommands: [process.execPath],
    allowedEnvironmentKeys: ["ALI_MCP_DISCOVERY_CALL_LOG"]
  });

  try {
    assert.equal(connected.discovery.discovered, 1);
    assert.equal(connected.connections.length, 1);
    assert.equal(connected.connections[0].discovered, 1);
    assert.equal(connected.runtime.connectorRegistry.list().length, 1);
    const manifest = connected.runtime.connectorRegistry.list()[0];
    assert.equal(manifest.id, "approved.local");
    assert.equal(manifest.operations.readStatus.access, "read");
    await assert.rejects(readFile(callLog, "utf8"), { code: "ENOENT" });
  } finally {
    await connected.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("refuses to start a discovered local MCP command outside the host allowlist", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "approved-local-mcp-denied-"));
  const callLog = resolve(directory, "tool-calls.log");
  const { configSource, applicationDiscovery } = createSources(callLog);
  await assert.rejects(
    discoverAndConnectLocalMcp({
      applicationDiscovery,
      sourceId: "local.mcp",
      configSource,
      allowedCommands: ["node"],
      allowedEnvironmentKeys: ["ALI_MCP_DISCOVERY_CALL_LOG"]
    }),
    /allowlisted/
  );
  await rm(directory, { recursive: true, force: true });
});

test("rejects an empty discovery result without constructing a runtime", async () => {
  const source = new LocalMcpConfigDiscoverySource({
    servers: [{
      id: "not.approved.yet",
      name: "Approved server",
      version: "1.0.0",
      approved: true,
      config: { command: process.execPath, args: [fixturePath], cwd: process.cwd() }
    }]
  });
  const applicationDiscovery = new ApplicationDiscovery({
    sources: [{ id: "local.mcp", source }]
  });
  await assert.rejects(
    discoverAndConnectLocalMcp({
      applicationDiscovery,
      sourceId: "missing.source",
      configSource: source,
      allowedCommands: [process.execPath]
    }),
    /Unknown application discovery source/
  );
  await applicationDiscovery.close();
});
