import test from "node:test";
import assert from "node:assert/strict";
import { ConnectorRegistry, PermissionPolicy, ConnectorManager } from "../src/index.js";

function setup(options = {}) {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let writes = 0;
  registry.register(
    {
      id: "sample.app",
      name: "Sample App",
      version: "1.0.0",
      operations: { getStatus: { access: "read" }, publishItem: { access: "write" } }
    },
    {
      getStatus: async () => ({ status: "ok" }),
      publishItem: async ({ title }) => {
        writes += 1;
        return { published: true, title };
      }
    }
  );
  const manager = new ConnectorManager({
    registry,
    policy,
    requestApproval: options.requestApproval ?? (async () => false)
  });
  return { registry, policy, manager, getWrites: () => writes };
}

test("registers and lists a connector", () => {
  const { registry } = setup();
  assert.equal(registry.list().length, 1);
  assert.equal(registry.get("sample.app").name, "Sample App");
});

test("rejects duplicate connector ids", () => {
  const { registry } = setup();
  assert.throws(() => registry.register(
    { id: "sample.app", name: "Duplicate", version: "1", operations: { read: { access: "read" } } },
    { read: async () => null }
  ), /already registered/);
});

test("denies operations unless explicitly granted", async () => {
  const { manager } = setup();
  await assert.rejects(manager.invoke("sample.app", "getStatus"), /Permission denied/);
});

test("allows a granted read operation without approval", async () => {
  const { policy, manager } = setup();
  policy.grant("sample.app", ["getStatus"]);
  assert.deepEqual(await manager.invoke("sample.app", "getStatus"), { status: "ok" });
});

test("requires explicit approval before a write operation", async () => {
  const { policy, manager, getWrites } = setup();
  policy.grant("sample.app", ["publishItem"]);
  await assert.rejects(manager.invoke("sample.app", "publishItem", { title: "Test" }), /Approval required/);
  assert.equal(getWrites(), 0);
});

test("runs a write only after approval", async () => {
  const { registry, policy } = setup();
  const manager = new ConnectorManager({ registry, policy, requestApproval: async () => true });
  policy.grant("sample.app", ["publishItem"]);
  assert.deepEqual(await manager.invoke("sample.app", "publishItem", { title: "Hello" }), { published: true, title: "Hello" });
});

test("rejects undeclared operations", async () => {
  const { manager } = setup();
  await assert.rejects(manager.invoke("sample.app", "deleteEverything"), /not declared/);
});
