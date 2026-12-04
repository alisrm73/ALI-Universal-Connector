import test from "node:test";
import assert from "node:assert/strict";
import { createNode24ReactNativeChannel } from "./node24-react-native-channel.mjs";

function createInMemoryTransport() {
  const nodeReceivers = new Set();
  const reactNativeReceivers = new Set();

  return {
    nodeTransport: {
      send(eventName, message) {
        for (const receive of reactNativeReceivers) receive(eventName, message);
      },
      subscribe(receive) {
        nodeReceivers.add(receive);
        return () => nodeReceivers.delete(receive);
      }
    },
    reactNativePost(eventName, message) {
      for (const receive of nodeReceivers) receive(eventName, message);
    },
    subscribeReactNative(receive) {
      reactNativeReceivers.add(receive);
      return () => reactNativeReceivers.delete(receive);
    }
  };
}

test("routes messages in both directions using the injected transport", () => {
  const transport = createInMemoryTransport();
  const channel = createNode24ReactNativeChannel(transport.nodeTransport);
  const receivedByNode = [];
  const receivedByReactNative = [];

  channel.on("ali-android-host-response", message => receivedByNode.push(message));
  const unsubscribeReactNative = transport.subscribeReactNative(
    (eventName, message) => receivedByReactNative.push({ eventName, message })
  );

  channel.post("ali-android-host-request", { id: 7, operation: "listInstalledApplications" });
  transport.reactNativePost("ali-android-host-response", { id: 7, ok: true, result: [] });

  assert.deepEqual(receivedByReactNative, [{
    eventName: "ali-android-host-request",
    message: { id: 7, operation: "listInstalledApplications" }
  }]);
  assert.deepEqual(receivedByNode, [{ id: 7, ok: true, result: [] }]);

  unsubscribeReactNative();
  channel.close();
});

test("supports multiple listeners and removes only the requested listener", () => {
  const transport = createInMemoryTransport();
  const channel = createNode24ReactNativeChannel(transport.nodeTransport);
  const first = [];
  const second = [];
  const firstListener = message => first.push(message);
  const secondListener = message => second.push(message);

  channel.on("event", firstListener).on("event", secondListener);
  channel.removeListener("event", firstListener);
  transport.reactNativePost("event", { value: 1 });

  assert.deepEqual(first, []);
  assert.deepEqual(second, [{ value: 1 }]);
  channel.close();
});

test("close unsubscribes and prevents later posts or deliveries", () => {
  const transport = createInMemoryTransport();
  const channel = createNode24ReactNativeChannel(transport.nodeTransport);
  const received = [];
  channel.on("event", message => received.push(message));
  channel.close();

  transport.reactNativePost("event", { value: "ignored" });
  assert.deepEqual(received, []);
  assert.throws(() => channel.post("event", {}), /closed/);
  assert.throws(() => channel.on("event", () => {}), /closed/);
});

test("rejects invalid transport functions, event names, and listeners", () => {
  assert.throws(() => createNode24ReactNativeChannel({}), /required/);
  const transport = createInMemoryTransport();
  const channel = createNode24ReactNativeChannel(transport.nodeTransport);

  assert.throws(() => channel.on("", () => {}), /eventName/);
  assert.throws(() => channel.on("event", null), /listener/);
  assert.throws(() => channel.post("x".repeat(129), {}), /eventName/);
  channel.close();
});

test("requires subscribe to return an unsubscribe function", () => {
  assert.throws(
    () => createNode24ReactNativeChannel({
      send() {},
      subscribe() { return undefined; }
    }),
    /unsubscribe function/
  );
});
