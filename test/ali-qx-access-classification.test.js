import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createUniversalConnectorRuntime,
  ALI_QX_DEFAULT_ACCESS_OVERRIDES,
  ALI_QX_STDIO_PROVIDER_ID
} from "../src/index.js";

const fixture = fileURLToPath(
  new URL("../test-fixtures/ali-qx-access-classification-server.js", import.meta.url)
);

test("ALI-QX runtime applies reviewed read, write, and admin classifications without invoking tools", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "ali-qx-access-"));
  const callLog = resolve(directory, "tool-calls.log");
  const runtime = createUniversalConnectorRuntime({
    aliQxStdio: {
      allowedCommands: [process.execPath],
      allowedEnvironmentKeys: ["ALI_QX_ACCESS_FIXTURE_CALL_LOG"],
      servers: [{
        id: "ali-qx",
        name: "ALI-QX",
        version: "0.1.0",
        config: {
          command: process.execPath,
          args: [fixture],
          cwd: process.cwd(),
          env: { ALI_QX_ACCESS_FIXTURE_CALL_LOG: callLog }
        }
      }]
    }
  });

  try {
    assert.equal(await runtime.discover(ALI_QX_STDIO_PROVIDER_ID).then(r => r.registered.length), 1);
    const operations = runtime.connectorRegistry.get("ali-qx").operations;
    assert.deepEqual(
      Object.fromEntries(Object.entries(operations).map(([name, definition]) => [name, definition.access])),
      {
        qx_environment_list: "read",
        qx_project_select: "read",
        qx_project_manifest_validate: "read",
        qx_project_diagnose: "read",
        qx_repair_propose: "read",
        qx_repair_preview: "read",
        qx_project_draft_create: "write",
        qx_project_review_submit: "write",
        qx_project_approve: "write",
        qx_project_list: "write",
        qx_smart_test: "write",
        qx_repair_execute: "admin",
        qx_future_tool: "write"
      }
    );
    assert.equal(ALI_QX_DEFAULT_ACCESS_OVERRIDES.qx_project_list, "write");
    assert.equal(ALI_QX_DEFAULT_ACCESS_OVERRIDES.qx_repair_execute, "admin");
    await assert.rejects(readFile(callLog, "utf8"), { code: "ENOENT" });
  } finally {
    await runtime.close();
    await rm(directory, { recursive: true, force: true });
  }
});
