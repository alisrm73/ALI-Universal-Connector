import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AliQxStdioTransportAdapter,
  createUniversalConnectorRuntime,
  ALI_QX_STDIO_PROVIDER_ID,
  ALI_QX_STDIO_TRANSPORT_ID
} from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, "..");
const fixture = resolve(repositoryRoot, "test-fixtures/ali-qx-custom-stdio-server.js");

async function createFixtureConfig() {
  const directory = await mkdtemp(resolve(tmpdir(), "ali-qx-stdio-"));
  const callLog = resolve(directory, "tool-calls.log");
  return {
    directory,
    callLog,
    config: {
      command: process.execPath,
      args: [fixture],
      cwd: repositoryRoot,
      env: { ALI_QX_FIXTURE_CALL_LOG: callLog }
    }
  };
}

async function fileExists(path) {
  try {
    await readFile(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

test("ALI-QX custom STDIO adapter validates an explicit process and environment allowlist", async () => {
  const adapter = new AliQxStdioTransportAdapter({
    allowedCommands: [process.execPath],
    allowedEnvironmentKeys: ["ALI_QX_FIXTURE_CALL_LOG"]
  });
  const { directory, config } = await createFixtureConfig();
  try {
    assert.equal(await adapter.validateConfig(config), true);
    assert.equal(await adapter.validateConfig({ ...config, command: "sh" }), false);
    assert.equal(await adapter.validateConfig({
      ...config, args: ["-e", "process.exit(0)"]
    }), false);
    assert.equal(await adapter.validateConfig({
      ...config, env: { PATH: "/tmp/override" }
    }), false);
    assert.equal(await adapter.validateConfig({
      ...config, cwd: "relative/path"
    }), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("ALI-QX custom STDIO adapter performs its custom handshake and keeps one process alive", async () => {
  const adapter = new AliQxStdioTransportAdapter({
    allowedCommands: [process.execPath],
    allowedEnvironmentKeys: ["ALI_QX_FIXTURE_CALL_LOG"]
  });
  const { directory, callLog, config } = await createFixtureConfig();
  let channel;
  try {
    channel = await adapter.connect(config);
    const metadata = adapter.describe(channel);
    assert.deepEqual(metadata.serverInfo, { name: "ali-qx-fixture", version: "0.1.0" });
    assert.deepEqual(metadata.tools.map(tool => tool.name), ["readStatus", "writeItem"]);
    assert.deepEqual(await adapter.health(channel), { connected: true, toolCount: 2 });

    const result = await adapter.invoke(channel, {
      toolName: "readStatus",
      arguments: {}
    });
    assert.equal(result.structuredContent.status, "ready");
    assert.equal(result.content[0].text, "fixture-ok");
    assert.equal(await readFile(callLog, "utf8"), "readStatus\n");
  } finally {
    if (channel) await adapter.close(channel);
    await rm(directory, { recursive: true, force: true });
  }
});

test("ALI-QX custom runtime discovers tools without invoking them and retains permission gates", async () => {
  const { directory, callLog, config } = await createFixtureConfig();
  const principalId = "test-user:ali-qx-custom-stdio";
  const runtime = createUniversalConnectorRuntime({
    aliQxStdio: {
      allowedCommands: [process.execPath],
      allowedEnvironmentKeys: ["ALI_QX_FIXTURE_CALL_LOG"],
      servers: [{
        id: "ali-qx",
        name: "ALI-QX",
        version: "0.1.0",
        config,
        accessOverrides: { readStatus: "read" }
      }]
    }
  });

  try {
    assert.deepEqual(runtime.providerIds, [ALI_QX_STDIO_PROVIDER_ID]);
    assert.deepEqual(runtime.transportRegistry.list(), [ALI_QX_STDIO_TRANSPORT_ID]);

    const discovered = await runtime.discover(ALI_QX_STDIO_PROVIDER_ID);
    assert.equal(discovered.discovered, 1);
    assert.equal(discovered.registered[0].id, "ali-qx");
    const manifest = runtime.connectorRegistry.get("ali-qx");
    assert.equal(manifest.operations.readStatus.access, "read");
    assert.equal(manifest.operations.writeItem.access, "write");
    assert.equal(await fileExists(callLog), false, "discovery must not call any QX tool");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "ali-qx", "readStatus", {}, { principalId }
      ),
      /Permission denied/
    );
    assert.equal(await fileExists(callLog), false);

    runtime.policy.grant({
      principalId,
      connectorId: "ali-qx",
      operations: ["readStatus"]
    });
    const result = await runtime.connectorManager.invoke(
      "ali-qx", "readStatus", {}, { principalId }
    );
    assert.equal(result.structuredContent.status, "ready");
    assert.equal(await readFile(callLog, "utf8"), "readStatus\n");

    await assert.rejects(
      runtime.connectorManager.invoke(
        "ali-qx", "writeItem", { value: "blocked" }, { principalId }
      ),
      /Permission denied/
    );
    assert.equal(await readFile(callLog, "utf8"), "readStatus\n");
  } finally {
    await runtime.close();
    await rm(directory, { recursive: true, force: true });
  }
});
