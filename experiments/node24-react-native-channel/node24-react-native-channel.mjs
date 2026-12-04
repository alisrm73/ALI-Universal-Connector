const MAX_EVENT_NAME_LENGTH = 128;

/**
 * Build the Node-side channel interface expected by the Android Host bridge.
 *
 * The Android/JNI transport is injected so this module remains independent of
 * React Native, Node.js Mobile's rn-bridge package, and Android globals.
 *
 * @param {{
 *   send: (eventName: string, message: unknown) => void,
 *   subscribe: (listener: (eventName: string, message: unknown) => void) => (() => void)
 * }} transport
 */
export function createNode24ReactNativeChannel({ send, subscribe } = {}) {
  if (typeof send !== "function" || typeof subscribe !== "function") {
    throw new TypeError("send and subscribe transport functions are required.");
  }

  const listeners = new Map();
  let closed = false;

  function validateEventName(eventName) {
    if (
      typeof eventName !== "string" ||
      eventName.length < 1 ||
      eventName.length > MAX_EVENT_NAME_LENGTH
    ) {
      throw new TypeError("eventName must be a non-empty string of at most 128 characters.");
    }
  }

  function receive(eventName, message) {
    if (closed) return;
    try {
      validateEventName(eventName);
    } catch {
      return;
    }
    const eventListeners = listeners.get(eventName);
    if (!eventListeners) return;
    for (const listener of [...eventListeners]) {
      listener(message);
    }
  }

  const unsubscribe = subscribe(receive);
  if (typeof unsubscribe !== "function") {
    throw new TypeError("subscribe must return an unsubscribe function.");
  }

  return Object.freeze({
    on(eventName, listener) {
      if (closed) throw new Error("Node 24 React Native channel is closed.");
      validateEventName(eventName);
      if (typeof listener !== "function") {
        throw new TypeError("listener must be a function.");
      }
      let eventListeners = listeners.get(eventName);
      if (!eventListeners) {
        eventListeners = new Set();
        listeners.set(eventName, eventListeners);
      }
      eventListeners.add(listener);
      return this;
    },

    removeListener(eventName, listener) {
      validateEventName(eventName);
      const eventListeners = listeners.get(eventName);
      if (!eventListeners) return this;
      eventListeners.delete(listener);
      if (eventListeners.size === 0) listeners.delete(eventName);
      return this;
    },

    post(eventName, message) {
      if (closed) throw new Error("Node 24 React Native channel is closed.");
      validateEventName(eventName);
      send(eventName, message);
    },

    close() {
      if (closed) return;
      closed = true;
      unsubscribe();
      listeners.clear();
    }
  });
}
