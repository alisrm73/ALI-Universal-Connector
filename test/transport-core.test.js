import test from "node:test";
import assert from "node:assert/strict";
import { TransportRegistry, TransportManager } from "../src/index.js";

function adapter(overrides = {}) {
  const calls = [];
  return {
    calls,
    validateConfig: async config => { calls.push(["validateConfig", config]); return true; },
    connect: async config => { calls.push(["connect", config]); return { connected: true }; },
    invoke: async (channel, request) => { calls.push(["invoke", channel, request]); return { ok: true }; },
    health: async channel => { calls.push(["health", channel]); return { status: "ok" }; },
    close: async channel => { calls.push(["close", channel]); },
    ...overrides
  };
}

function setup(overrides = {}) {
  const registry = new TransportRegistry();
  const instance = adapter(overrides);
  registry.register("local.test", instance);
  return { registry, instance, manager: new TransportManager({ registry }) };
}

test("registers transport adapters with the complete lifecycle", () => {
  const { registry } = setup();
  assert.deepEqual(registry.list(), ["local.test"]);
  assert.ok(registry.get("local.test"));
});

test("rejects adapters missing a lifecycle method", () => {
  const registry = new TransportRegistry();
  assert.throws(() => registry.register("broken.adapter", { connect() {} }), /validateConfig/);
});

test("rejects duplicate transport identifiers", () => {
  const { registry, instance } = setup();
  assert.throws(() => registry.register("local.test", instance), /already registered/);
});

test("validates configuration before connecting", async () => {
  const { manager, instance } = setup({ validateConfig: async () => false });
  await assert.rejects(manager.connect("local.test", {}), /Invalid transport configuration/);
  assert.equal(instance.calls.some(call => call[0] === "connect"), false);
});

test("returns only adapter-declared metadata for an open channel", async () => {
  const { manager } = setup({
    describe: async channel => ({ connected: channel.connected, capabilities: ["read"] })
  });
  const { channelId } = await manager.connect("local.test");
  assert.deepEqual(await manager.describe(channelId), { connected: true, capabilities: ["read"] });
});

test("rejects metadata access for a closed or unknown channel", async () => {
  const { manager } = setup();
  await assert.rejects(manager.describe("missing-channel"), /unavailable/);
  const { channelId } = await manager.connect("local.test");
  await manager.close(channelId);
  await assert.rejects(manager.describe(channelId), /unavailable/);
});

test("protects direct invocation while running the channel lifecycle", async () => {
  const { manager, instance } = setup();
  const { channelId } = await manager.connect("local.test", { endpoint: "local" });
  await assert.rejects(manager.invoke(channelId, { requestId: "r1", operation: "ping" }), /Direct transport invocation is forbidden/);
  assert.deepEqual(await manager.health(channelId), { status: "ok" });
  assert.equal(await manager.close(channelId), true);
  assert.equal(manager.openChannelCount, 0);
  assert.deepEqual(instance.calls.map(call => call[0]), ["validateConfig", "connect", "health", "close"]);
});

test("fails closed when adapter close throws", async () => {
  const { manager } = setup({ close: async () => { throw new Error("close failed"); } });
  const { channelId } = await manager.connect("local.test");
  await assert.rejects(manager.close(channelId), /close failed/);
  await assert.rejects(manager.invoke(channelId, {}), /Direct transport invocation is forbidden/);
  assert.equal(manager.openChannelCount, 0);
});

test("rejects operations on unknown channels and transports", async () => {
  const { manager } = setup();
  await assert.rejects(manager.connect("missing.transport"), /Unknown transport/);
  await assert.rejects(manager.invoke("missing-channel", {}), /Direct transport invocation is forbidden/);
  await assert.rejects(manager.health("missing-channel"), /unavailable/);
  assert.equal(await manager.close("missing-channel"), false);
});

test("rejects a missing channel returned by an adapter", async () => {
  const { manager } = setup({ connect: async () => null });
  await assert.rejects(manager.connect("local.test"), /did not create a channel/);
});
