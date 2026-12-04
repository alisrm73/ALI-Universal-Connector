"use strict";

/** Adapts the native loopback TCP module to the existing RN dispatcher channel contract. */
export function createNode24ReactNativeAdapter({ nativeModule, deviceEventEmitter }) {
  if (!nativeModule || typeof nativeModule.sendToNode !== "function") throw new TypeError("AliNode24TcpBridge native module is required.");
  if (!deviceEventEmitter || typeof deviceEventEmitter.addListener !== "function") throw new TypeError("React Native DeviceEventEmitter is required.");
  const listeners = new Map();
  let closed = false;
  const subscription = deviceEventEmitter.addListener("ALI_NODE24_TCP_MESSAGE", payload => {
    if (closed || typeof payload?.json !== "string") return;
    let frame;
    try { frame = JSON.parse(payload.json); } catch { return; }
    if (frame?.type !== "message" || typeof frame.event !== "string") return;
    for (const listener of [...(listeners.get(frame.event) ?? [])]) {
      try { listener(frame.message); } catch { /* Keep transport alive. */ }
    }
  });
  return Object.freeze({
    addListener(eventName, listener) {
      if (closed) throw new Error("Node 24 React Native adapter is closed.");
      if (typeof eventName !== "string" || eventName.length < 1 || eventName.length > 128) throw new TypeError("Invalid event name.");
      if (typeof listener !== "function") throw new TypeError("listener must be a function.");
      let set = listeners.get(eventName);
      if (!set) listeners.set(eventName, set = new Set());
      set.add(listener);
      return this;
    },
    removeListener(eventName, listener) {
      const set = listeners.get(eventName);
      if (set) { set.delete(listener); if (!set.size) listeners.delete(eventName); }
      return this;
    },
    post(eventName, message) {
      if (closed) throw new Error("Node 24 React Native adapter is closed.");
      if (typeof eventName !== "string" || eventName.length < 1 || eventName.length > 128) throw new TypeError("Invalid event name.");
      const frame = JSON.stringify({ type: "message", event: eventName, message });
      if (Buffer.byteLength(frame, "utf8") > 2 * 1024 * 1024) throw new RangeError("Node 24 TCP bridge message exceeds the 2 MiB limit.");
      return nativeModule.sendToNode(frame);
    },
    close() { if (closed) return; closed = true; listeners.clear(); subscription.remove(); }
  });
}
