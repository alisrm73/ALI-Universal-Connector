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

  assert.deepEqual(await bridge.listInstalledApplications(), [
    { packageName: "example.app" }
  ]);
  bridge.close();
});

test("Node bridge rejects failed native requests", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  channel.on("posted", ({ event, message }) => {
    if (event === "ali-android-host-request") {
      channel.emit("ali-android-host-response", {
        id: message.id, ok: false, error: "native failure"
      });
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

test("React Native dispatcher calls only the two declared discovery methods", async () => {
  const listeners = new Map();
  const sent = [];
  const nodejs = { channel: {
    addListener: (event, listener) => listeners.set(event, listener),
    removeListener: event => listeners.delete(event),
    post: (event, payload) => sent.push({ event, payload })
  }};
  const nativeModule = {
    listInstalledApplications: async () => [{ packageName: "example.app" }],
    inspectIntegrationInterfaces: async () => [{ applicationId: "example.app", interfaces: [] }]
  };
  const uninstall = installAndroidHostNodeBridge({ nodejs, nativeModule });
  await listeners.get("ali-android-host-request")({ id: 7, operation: "listInstalledApplications" });
  await listeners.get("ali-android-host-request")({ id: 8, operation: "inspectIntegrationInterfaces" });
  await listeners.get("ali-android-host-request")({ id: 9, operation: "tools/call" });

  assert.equal(sent.length, 3);
  assert.equal(sent[0].payload.ok, true);
  assert.equal(sent[1].payload.ok, true);
  assert.equal(sent[2].payload.ok, false);
  uninstall();
  assert.equal(listeners.size, 0);
});
