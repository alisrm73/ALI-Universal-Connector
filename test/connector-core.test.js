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

test("supports separate read, write, and admin permissions", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let adminCalls = 0;
  registry.register(
    { id: "admin.app", name: "Admin App", version: "1", operations: {
      read: { access: "read" }, write: { access: "write" }, administer: { access: "admin" }
    } },
    { read: async () => "read", write: async () => "write", administer: async () => { adminCalls += 1; return "admin"; } }
  );
  const manager = new ConnectorManager({ registry, policy, requestApproval: async () => true });
  policy.grant({ principalId: "user:a", connectorId: "admin.app", operations: ["read", "write", "administer"] });
  assert.equal(await manager.invoke("admin.app", "read", {}, { principalId: "user:a" }), "read");
  assert.equal(await manager.invoke("admin.app", "write", {}, { principalId: "user:a" }), "write");
  assert.equal(await manager.invoke("admin.app", "administer", {}, { principalId: "user:a" }), "admin");
  assert.equal(adminCalls, 1);
});

test("isolates grants by principal", async () => {
  const { policy, manager } = setup();
  policy.grant({ principalId: "user:a", connectorId: "sample.app", operations: ["getStatus"] });
  await assert.rejects(manager.invoke("sample.app", "getStatus", {}, { principalId: "user:b" }), /Permission denied/);
  assert.deepEqual(await manager.invoke("sample.app", "getStatus", {}, { principalId: "user:a" }), { status: "ok" });
});

test("restricts scoped grants to the exact resource scope", async () => {
  const { policy, manager } = setup();
  policy.grant({ principalId: "user:a", connectorId: "sample.app", operations: ["getStatus"], resourceScope: { project: "alpha" } });
  await assert.rejects(manager.invoke("sample.app", "getStatus", {}, { principalId: "user:a", resourceScope: { project: "beta" } }), /Permission denied/);
  assert.deepEqual(await manager.invoke("sample.app", "getStatus", {}, { principalId: "user:a", resourceScope: { project: "alpha" } }), { status: "ok" });
});

test("revokes one scoped grant without revoking other scopes", async () => {
  const { policy, manager } = setup();
  policy.grant({ principalId: "user:a", connectorId: "sample.app", operations: ["getStatus"], resourceScope: { project: "alpha" } });
  policy.grant({ principalId: "user:a", connectorId: "sample.app", operations: ["getStatus"], resourceScope: { project: "beta" } });
  policy.revoke({ principalId: "user:a", connectorId: "sample.app", operations: ["getStatus"], resourceScope: { project: "alpha" } });
  await assert.rejects(manager.invoke("sample.app", "getStatus", {}, { principalId: "user:a", resourceScope: { project: "alpha" } }), /Permission denied/);
  assert.deepEqual(await manager.invoke("sample.app", "getStatus", {}, { principalId: "user:a", resourceScope: { project: "beta" } }), { status: "ok" });
});

test("requires approval for admin even if approval is marked never", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let calls = 0;
  registry.register(
    { id: "secure.app", name: "Secure App", version: "1", operations: { wipe: { access: "admin", approval: "never" } } },
    { wipe: async () => { calls += 1; } }
  );
  policy.grant({ principalId: "user:a", connectorId: "secure.app", operations: ["wipe"] });
  const manager = new ConnectorManager({ registry, policy, requestApproval: async () => false });
  await assert.rejects(manager.invoke("secure.app", "wipe", {}, { principalId: "user:a" }), /Approval required/);
  assert.equal(calls, 0);
});

test("passes request identity and resource scope to the approval gate", async () => {
  const { registry, policy } = setup();
  let approvalContext;
  const manager = new ConnectorManager({
    registry, policy,
    requestApproval: async context => { approvalContext = context; return true; }
  });
  policy.grant({ principalId: "user:a", connectorId: "sample.app", operations: ["publishItem"], resourceScope: { project: "alpha" } });
  await manager.invoke("sample.app", "publishItem", { title: "Test" }, {
    principalId: "user:a", requestId: "request-123", resourceScope: { project: "alpha" }
  });
  assert.equal(approvalContext.requestId, "request-123");
  assert.equal(approvalContext.principalId, "user:a");
  assert.deepEqual(approvalContext.resourceScope, { project: "alpha" });
});

test("rejects unknown approval policy values", () => {
  const registry = new ConnectorRegistry();
  assert.throws(() => registry.register(
    { id: "invalid.app", name: "Invalid App", version: "1", operations: { run: { access: "read", approval: "sometimes" } } },
    { run: async () => true }
  ), /invalid approval policy/);
});


test("validates operation input before calling its handler", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let calls = 0;
  registry.register(
    {
      id: "schema.app", name: "Schema App", version: "1",
      operations: {
        create: {
          access: "read",
          inputSchema: {
            type: "object",
            properties: { title: { type: "string", minLength: 2 }, count: { type: "integer", minimum: 1 } },
            required: ["title"],
            additionalProperties: false
          }
        }
      }
    },
    { create: async input => { calls += 1; return input; } }
  );
  policy.grant("schema.app", ["create"]);
  const manager = new ConnectorManager({ registry, policy });

  await assert.rejects(manager.invoke("schema.app", "create", { title: "x", extra: true }), error =>
    error.code === "SCHEMA_VALIDATION_FAILED" && /minLength/.test(error.message) && /not allowed/.test(error.message)
  );
  assert.equal(calls, 0);
  assert.deepEqual(await manager.invoke("schema.app", "create", { title: "valid", count: 2 }), { title: "valid", count: 2 });
  assert.equal(calls, 1);
});

test("validates operation output after the handler returns", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let calls = 0;
  registry.register(
    {
      id: "output.app", name: "Output App", version: "1",
      operations: { read: { access: "read", outputSchema: { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } }, additionalProperties: false } } }
    },
    { read: async () => { calls += 1; return { ok: "yes" }; } }
  );
  policy.grant("output.app", ["read"]);
  const manager = new ConnectorManager({ registry, policy });

  await assert.rejects(manager.invoke("output.app", "read"), error =>
    error.code === "SCHEMA_VALIDATION_FAILED" && /must be boolean/.test(error.message)
  );
  assert.equal(calls, 1);
});

test("rejects unsupported or malformed schemas during connector registration", () => {
  const registry = new ConnectorRegistry();
  assert.throws(() => registry.register(
    { id: "bad.schema", name: "Bad Schema", version: "1", operations: {
      run: { access: "read", inputSchema: { type: "object", pattern: "unsafe" } }
    } },
    { run: async () => true }
  ), /Unsupported schema keyword/);
  assert.throws(() => registry.register(
    { id: "bad.type", name: "Bad Type", version: "1", operations: {
      run: { access: "read", outputSchema: { type: "binary" } }
    } },
    { run: async () => true }
  ), /Unsupported schema type/);
  assert.throws(() => registry.register(
    { id: "bad.bound", name: "Bad Bound", version: "1", operations: {
      run: { access: "read", inputSchema: { type: "number", minimum: Number.NaN } }
    } },
    { run: async () => true }
  ), /finite number/);
});


test("accepts standard JSON Schema description annotations without changing validation", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  registry.register(
    {
      id: "described.schema",
      name: "Described Schema",
      version: "1",
      operations: {
        echo: {
          access: "read",
          inputSchema: {
            type: "object",
            properties: {
              message: {
                type: "string",
                description: "Text to echo back.",
                minLength: 1
              }
            },
            required: ["message"],
            additionalProperties: false
          }
        }
      }
    },
    { echo: async input => input }
  );
  policy.grant("described.schema", ["echo"]);
  const manager = new ConnectorManager({ registry, policy });
  assert.deepEqual(await manager.invoke("described.schema", "echo", {
    message: "schema-description-ok"
  }), { message: "schema-description-ok" });
  await assert.rejects(
    manager.invoke("described.schema", "echo", { message: "" }),
    /minLength/
  );
  assert.throws(() => registry.register(
    {
      id: "invalid.description",
      name: "Invalid Description",
      version: "1",
      operations: {
        echo: {
          access: "read",
          inputSchema: {
            type: "object",
            properties: { message: { type: "string", description: 7 } }
          }
        }
      }
    },
    { echo: async input => input }
  ), /description.*must be a string/);
});


test("supports union types and validates schema-valued additionalProperties", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let calls = 0;
  registry.register(
    {
      id: "union.schema",
      name: "Union Schema",
      version: "1",
      operations: {
        inspect: {
          access: "read",
          inputSchema: {
            type: "object",
            properties: {
              digest: { type: ["string", "null"] }
            },
            required: ["digest"],
            additionalProperties: { type: "string", minLength: 2 }
          }
        }
      }
    },
    { inspect: async input => { calls += 1; return input; } }
  );
  policy.grant("union.schema", ["inspect"]);
  const manager = new ConnectorManager({ registry, policy });

  assert.deepEqual(await manager.invoke("union.schema", "inspect", {
    digest: null,
    label: "ok"
  }), { digest: null, label: "ok" });
  assert.deepEqual(await manager.invoke("union.schema", "inspect", {
    digest: "sha256",
    label: "ok"
  }), { digest: "sha256", label: "ok" });
  await assert.rejects(
    manager.invoke("union.schema", "inspect", { digest: 7, label: "ok" }),
    error => error.code === "SCHEMA_VALIDATION_FAILED" && /digest must be string or null/.test(error.message)
  );
  await assert.rejects(
    manager.invoke("union.schema", "inspect", { digest: null, count: 3 }),
    error => error.code === "SCHEMA_VALIDATION_FAILED" && /count must be string/.test(error.message)
  );
  assert.equal(calls, 2);
});

test("rejects malformed union types and additionalProperties schemas", () => {
  const registry = new ConnectorRegistry();
  for (const [id, inputSchema] of [
    ["empty.union", { type: [] }],
    ["unknown.union", { type: ["string", "binary"] }],
    ["duplicate.union", { type: ["string", "string"] }],
    ["bad.additional", { type: "object", additionalProperties: "string" }],
    ["bad.additional.schema", { type: "object", additionalProperties: { type: "binary" } }]
  ]) {
    assert.throws(() => registry.register(
      { id, name: id, version: "1", operations: { run: { access: "read", inputSchema } } },
      { run: async input => input }
    ));
  }
});


test("rejects an already-aborted invocation before calling the connector handler", async () => {
  const { registry, policy } = setup();
  let calls = 0;
  registry.register(
    { id: "cancel.app", name: "Cancel App", version: "1", operations: { run: { access: "read" } } },
    { run: async () => { calls += 1; return "unexpected"; } }
  );
  policy.grant("cancel.app", ["run"]);
  const manager = new ConnectorManager({ registry, policy });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(manager.invoke("cancel.app", "run", {}, { signal: controller.signal }), error =>
    error.name === "AbortError" && error.code === "CONNECTOR_CANCELLED"
  );
  assert.equal(calls, 0);
});

test("cancels while awaiting approval and never starts the write handler", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let calls = 0;
  let approvalStarted;
  registry.register(
    { id: "cancel.write", name: "Cancel Write", version: "1", operations: { publish: { access: "write" } } },
    { publish: async () => { calls += 1; return true; } }
  );
  policy.grant("cancel.write", ["publish"]);
  const manager = new ConnectorManager({
    registry,
    policy,
    requestApproval: () => new Promise(resolve => { approvalStarted = resolve; })
  });
  const controller = new AbortController();
  const pending = manager.invoke("cancel.write", "publish", {}, { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "CONNECTOR_CANCELLED"
  );
  approvalStarted(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
});

test("passes the cancellation signal to connector handlers and transport invocation", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  const controller = new AbortController();
  let receivedSignal;
  let transportSignal;
  const transportManager = {
    invoke: async (_channelId, _request, _capability, options) => {
      transportSignal = options.signal;
      return "transport-ok";
    }
  };
  registry.register(
    { id: "cancel.transport", name: "Cancel Transport", version: "1", operations: { run: { access: "read" } } },
    { run: async (_input, context) => {
      receivedSignal = context.signal;
      return context.invokeTransport("channel-1", {});
    } }
  );
  policy.grant("cancel.transport", ["run"]);
  const manager = new ConnectorManager({ registry, policy, transportManager });
  assert.equal(await manager.invoke("cancel.transport", "run", {}, { signal: controller.signal }), "transport-ok");
  assert.equal(receivedSignal, controller.signal);
  assert.equal(transportSignal, controller.signal);
});


test("does not return a connector result when cancellation occurs during handler execution", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let finishHandler;
  registry.register(
    { id: "cancel.running", name: "Cancel Running", version: "1", operations: { run: { access: "read" } } },
    { run: async () => new Promise(resolve => { finishHandler = resolve; }) }
  );
  policy.grant("cancel.running", ["run"]);
  const manager = new ConnectorManager({ registry, policy });
  const controller = new AbortController();
  const pending = manager.invoke("cancel.running", "run", {}, { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  finishHandler("late-result");
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "CONNECTOR_CANCELLED"
  );
});
