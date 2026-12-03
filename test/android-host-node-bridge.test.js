import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-node-bridge.js";
import { installAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-react-native.js";

class FakeChannel extends EventEmitter {
  post(event, message) { this.emit("posted", { event, message }); }
}

test("Node bridge forwards discovery requests and resolves native responses", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  channel.on("posted", ({ event, message }) => {
    if (event === "ali-android-host-request") {
      channel.emit("ali-android-host-response", {
        id: message.id, ok: true, result: [{ packageName: "example.app" }]
      });
    }
  });
  assert.deepEqual(await bridge.listInstalledApplications(), [{ packageName: "example.app" }]);
  bridge.close();
});

test("Node bridge rejects failed native requests", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  channel.on("posted", ({ event, message }) => {
    if (event === "ali-android-host-request") {
      channel.emit("ali-android-host-response", { id: message.id, ok: false, error: "native failure" });
    }
  });
  await assert.rejects(bridge.inspectIntegrationInterfaces(), /native failure/);
  bridge.close();
});

test("Node bridge validates channel and applies pending request limit", async () => {
  assert.throws(() => createAndroidHostNodeBridge(), /channel is required/);
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel, maxPending: 1, timeoutMs: 1000 });
  const first = bridge.listInstalledApplications();
  await assert.rejects(bridge.inspectIntegrationInterfaces(), /pending-request limit/);
  bridge.close();
  await assert.rejects(first, /closed before/);
});

test("Node bridge exposes open, exchange, and close session operations", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    channel.emit("ali-android-host-response", {
      id: message.id, ok: true,
      result: message.operation === "openSession" ? { sessionId: "session-01" } :
        message.operation === "closeSession" ? { closed: true } :
        { jsonrpc: "2.0", id: message.payload.request.id, result: { tools: [] } }
    });
  });
  assert.deepEqual(await bridge.openSession({ serverId: "example.app", protocol: "mcp" }), {
    sessionId: "session-01"
  });
  const request = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
  assert.equal((await bridge.exchange({
    serverId: "example.app", sessionId: "session-01", request
  })).result.tools.length, 0);
  assert.deepEqual(await bridge.closeSession({ serverId: "example.app", sessionId: "session-01" }), {
    closed: true
  });
  assert.deepEqual(posted.map(item => item.operation), ["openSession", "exchange", "closeSession"]);
  bridge.close();
});

test("React Native dispatcher forwards session operations and rejects unknown operations", async () => {
  const listeners = new Map();
  const sent = [];
  const nodejs = { channel: {
    addListener: (event, listener) => listeners.set(event, listener),
    removeListener: event => listeners.delete(event),
    post: (event, payload) => sent.push({ event, payload })
  }};
  const nativeCalls = [];
  const nativeModule = {
    listInstalledApplications: async () => [{ packageName: "example.app" }],
    inspectIntegrationInterfaces: async () => [{ applicationId: "example.app", interfaces: [] }],
    openSession: async (serverId, protocol) => {
      nativeCalls.push({ method: "openSession", serverId, protocol });
      return { sessionId: "session-01" };
    },
    exchange: async (serverId, sessionId, request) => {
      nativeCalls.push({ method: "exchange", serverId, sessionId, request });
      return { jsonrpc: "2.0", id: request.id, result: { tools: [] } };
    },
    closeSession: async (serverId, sessionId) => {
      nativeCalls.push({ method: "closeSession", serverId, sessionId });
      return { closed: true };
    }
  };
  const uninstall = installAndroidHostNodeBridge({ nodejs, nativeModule });
  const dispatch = listeners.get("ali-android-host-request");
  await dispatch({ id: 1, operation: "listInstalledApplications" });
  await dispatch({ id: 2, operation: "inspectIntegrationInterfaces" });
  await dispatch({ id: 3, operation: "openSession", payload: { serverId: "example.app", protocol: "mcp" } });
  await dispatch({
    id: 4, operation: "exchange",
    payload: {
      serverId: "example.app", sessionId: "session-01",
      request: { jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }
    }
  });
  await dispatch({ id: 5, operation: "closeSession", payload: { serverId: "example.app", sessionId: "session-01" } });
  await dispatch({ id: 6, operation: "tools/call" });

  assert.equal(sent.length, 6);
  assert.ok(sent.slice(0, 5).every(item => item.payload.ok === true));
  assert.equal(sent[5].payload.ok, false);
  assert.deepEqual(nativeCalls.map(call => call.method), ["openSession", "exchange", "closeSession"]);
  assert.equal(nativeCalls[1].request.method, "tools/list");
  uninstall();
  assert.equal(listeners.size, 0);
});
