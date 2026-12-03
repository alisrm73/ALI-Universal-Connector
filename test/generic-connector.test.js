import test from "node:test";
import assert from "node:assert/strict";
import {
  createConnector,
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager
} from "../src/index.js";

function makeConnector({ id, name, response }) {
  return createConnector({
    id,
    name,
    version: "1.0.0",
    description: `Generic test connector for ${name}`,
    operations: {
      getInfo: {
        access: "read",
        inputSchema: {
          type: "object",
          properties: { detail: { type: "string" } },
          required: ["detail"],
          additionalProperties: false
        },
        outputSchema: {
          type: "object",
          properties: { connector: { type: "string" }, detail: { type: "string" } },
          required: ["connector", "detail"],
          additionalProperties: false
        }
      }
    },
    handlers: {
      getInfo: async ({ detail }) => ({ connector: response, detail })
    }
  });
}

test("creates a generic connector definition without application-specific dependencies", () => {
  const definition = makeConnector({
    id: "alpha.service",
    name: "Alpha Service",
    response: "alpha"
  });

  assert.equal(definition.manifest.id, "alpha.service");
  assert.equal(definition.manifest.name, "Alpha Service");
  assert.equal(typeof definition.handlers.getInfo, "function");
  assert.equal(Object.isFrozen(definition), true);
  assert.equal(Object.isFrozen(definition.handlers), true);
});

test("registers and invokes two independent generic connectors through the same core", async () => {
  const registry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  const manager = new ConnectorManager({ registry, policy });
  const alpha = makeConnector({
    id: "alpha.service",
    name: "Alpha Service",
    response: "alpha"
  });
  const beta = makeConnector({
    id: "beta.service",
    name: "Beta Service",
    response: "beta"
  });

  registry.register(alpha.manifest, alpha.handlers);
  registry.register(beta.manifest, beta.handlers);

  policy.grant({
    principalId: "user:generic-test",
    connectorId: "alpha.service",
    operations: ["getInfo"]
  });
  policy.grant({
    principalId: "user:generic-test",
    connectorId: "beta.service",
    operations: ["getInfo"]
  });

  assert.deepEqual(
    await manager.invoke("alpha.service", "getInfo", { detail: "status" }, { principalId: "user:generic-test" }),
    { connector: "alpha", detail: "status" }
  );
  assert.deepEqual(
    await manager.invoke("beta.service", "getInfo", { detail: "profile" }, { principalId: "user:generic-test" }),
    { connector: "beta", detail: "profile" }
  );
  assert.deepEqual(registry.list().map(item => item.id).sort(), ["alpha.service", "beta.service"]);
});

test("rejects a generic connector with missing or extra handlers", () => {
  const base = {
    id: "invalid.service",
    name: "Invalid Service",
    version: "1",
    operations: { read: { access: "read" } }
  };

  assert.throws(() => createConnector({ ...base, handlers: {} }), /Missing handler/);
  assert.throws(() => createConnector({
    ...base,
    handlers: { read: async () => true, undeclared: async () => false }
  }), /no matching operation/);
});
