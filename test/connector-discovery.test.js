import test from "node:test";
import assert from "node:assert/strict";
import { ConnectorRegistry, ConnectorDiscovery, createConnector } from "../src/index.js";

function makeDefinition(id, name = id) {
  return createConnector({
    id,
    name,
    version: "1.0.0",
    operations: {
      status: { access: "read", outputSchema: { type: "object" } }
    },
    handlers: { status: async () => ({ ok: true }) }
  });
}

function providerFor(definitions) {
  return {
    discover: async () => definitions.map(({ manifest }) => ({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version
    })),
    load: async (id) => definitions.find(({ manifest }) => manifest.id === id)
  };
}

test("discovers and atomically registers multiple independent connectors", async () => {
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  const definitions = [
    makeDefinition("alpha.service", "Alpha Service"),
    makeDefinition("beta.service", "Beta Service")
  ];
  discovery.registerProvider("local.catalog", providerFor(definitions));

  const result = await discovery.discover("local.catalog");

  assert.equal(result.discovered, 2);
  assert.deepEqual(result.registered.map(({ id }) => id), ["alpha.service", "beta.service"]);
  assert.deepEqual(registry.list().map(({ id }) => id), ["alpha.service", "beta.service"]);
  assert.deepEqual(await registry.getHandler("alpha.service", "status")(), { ok: true });
});

test("does not partially register when a later connector definition is invalid", async () => {
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  const valid = makeDefinition("valid.service");
  const invalid = makeDefinition("invalid.service");
  const descriptors = [
    { id: valid.manifest.id, name: valid.manifest.name, version: valid.manifest.version },
    { id: invalid.manifest.id, name: invalid.manifest.name, version: invalid.manifest.version }
  ];
  discovery.registerProvider("broken.catalog", {
    discover: async () => descriptors,
    load: async (id) => id === "valid.service"
      ? valid
      : { manifest: { ...invalid.manifest, version: "2.0.0" }, handlers: invalid.handlers }
  });

  await assert.rejects(discovery.discover("broken.catalog"), /metadata does not match/);
  assert.deepEqual(registry.list(), []);
});

test("rejects duplicate discovered ids before loading any connector", async () => {
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  let loads = 0;
  discovery.registerProvider("duplicate.catalog", {
    discover: async () => [
      { id: "same.service", name: "Same", version: "1" },
      { id: "same.service", name: "Same", version: "1" }
    ],
    load: async () => { loads += 1; return makeDefinition("same.service"); }
  });

  await assert.rejects(discovery.discover("duplicate.catalog"), /duplicate connector id/);
  assert.equal(loads, 0);
  assert.deepEqual(registry.list(), []);
});

test("rejects a provider batch containing an already registered connector without partial changes", async () => {
  const registry = new ConnectorRegistry();
  const existing = makeDefinition("existing.service");
  registry.register(existing.manifest, existing.handlers);
  const discovery = new ConnectorDiscovery({ registry });
  const fresh = makeDefinition("fresh.service");
  discovery.registerProvider("conflict.catalog", providerFor([fresh, existing]));

  await assert.rejects(discovery.discover("conflict.catalog"), /already registered/);
  assert.deepEqual(registry.list().map(({ id }) => id), ["existing.service"]);
});

test("validates provider registration and rejects unknown providers", async () => {
  const discovery = new ConnectorDiscovery({ registry: new ConnectorRegistry() });
  assert.throws(() => discovery.registerProvider("X", {}), /Provider id/);
  assert.throws(() => discovery.registerProvider("valid.provider", {}), /discover\(\) and load/);
  await assert.rejects(discovery.discover("missing.provider"), /Unknown connector provider/);
});

test("rejects concurrent discovery runs for the same provider", async () => {
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  discovery.registerProvider("slow.catalog", {
    discover: async () => {
      await waiting;
      return [];
    },
    load: async () => null
  });

  const first = discovery.discover("slow.catalog");
  await assert.rejects(discovery.discover("slow.catalog"), /already running/);
  release();
  const result = await first;
  assert.equal(result.registered.length, 0);
});

test("registry batch validation is atomic when a later manifest is invalid", () => {
  const registry = new ConnectorRegistry();
  const valid = makeDefinition("batch.valid");
  const invalid = makeDefinition("batch.invalid");
  const badManifest = {
    ...invalid.manifest,
    operations: { status: { access: "unknown" } }
  };

  assert.throws(() => registry.registerMany([
    { manifest: valid.manifest, handlers: valid.handlers },
    { manifest: badManifest, handlers: invalid.handlers }
  ]), /must declare access/);
  assert.deepEqual(registry.list(), []);
});
