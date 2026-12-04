import test from "node:test";
import assert from "node:assert/strict";
import { createNode24ReactNativeAdapter } from "./node24-react-native-adapter.js";

function fakeEmitter() {
  const events = new Map();
  return {
    addListener(name, listener) {
      let set = events.get(name);
      if (!set) events.set(name, set = new Set());
      set.add(listener);
      return { remove: () => set.delete(listener) };
    },
    emit(name, payload) {
      for (const listener of [...(events.get(name) ?? [])]) listener(payload);
    }
  };
}

test("forwards native TCP messages to channel listeners", () => {
  const emitter = fakeEmitter();
  const nativeModule = { sendToNode: async () => true };
  const channel = createNode24ReactNativeAdapter({ nativeModule, deviceEventEmitter: emitter });
  let received;
  channel.addListener("response", value => { received = value; });
  emitter.emit("ALI_NODE24_TCP_MESSAGE", {
    json: JSON.stringify({ type: "message", event: "response", message: { ok: true } })
  });
  assert.deepEqual(received, { ok: true });
  channel.close();
});

test("sends channel messages through the Android native module", async () => {
  const emitter = fakeEmitter();
  let sent;
  const nativeModule = { sendToNode: async frame => { sent = JSON.parse(frame); return true; } };
  const channel = createNode24ReactNativeAdapter({ nativeModule, deviceEventEmitter: emitter });
  await channel.post("request", { id: 4 });
  assert.deepEqual(sent, { type: "message", event: "request", message: { id: 4 } });
  channel.close();
});

test("removes native event subscription on close", () => {
  const emitter = fakeEmitter();
  const channel = createNode24ReactNativeAdapter({
    nativeModule: { sendToNode: async () => true },
    deviceEventEmitter: emitter
  });
  let calls = 0;
  channel.addListener("event", () => calls++);
  channel.close();
  emitter.emit("ALI_NODE24_TCP_MESSAGE", {
    json: JSON.stringify({ type: "message", event: "event", message: {} })
  });
  assert.equal(calls, 0);
});
