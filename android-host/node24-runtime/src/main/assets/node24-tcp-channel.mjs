import net from "node:net";

const DEFAULT_MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

function encodeFrame(value, maxBytes) {
  const frame = Buffer.from(JSON.stringify(value), "utf8");
  if (frame.byteLength > maxBytes) {
    throw new RangeError("Node 24 TCP bridge message exceeds the configured limit.");
  }
  return Buffer.concat([frame, Buffer.from("\n")]);
}

/**
 * Authenticated JSON-line channel restricted to the Android app's loopback host.
 * The matching native server must verify the one-time token before dispatch.
 */
export function connectNode24TcpChannel({
  port,
  token,
  host = "127.0.0.1",
  connectTimeoutMs = 10000,
  maxMessageBytes = DEFAULT_MAX_MESSAGE_BYTES
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new TypeError("port must be a valid TCP port."));
  }
  if (typeof token !== "string" || token.length < 32 || token.length > 256) {
    return Promise.reject(new TypeError("A 32- to 256-character bridge token is required."));
  }
  if (host !== "127.0.0.1") {
    return Promise.reject(new TypeError("The Node 24 bridge may connect only to 127.0.0.1."));
  }
  if (!Number.isInteger(connectTimeoutMs) || connectTimeoutMs < 100 || connectTimeoutMs > 60000) {
    return Promise.reject(new TypeError("connectTimeoutMs must be between 100 and 60000."));
  }
  if (!Number.isInteger(maxMessageBytes) || maxMessageBytes < 1024 ||
      maxMessageBytes > DEFAULT_MAX_MESSAGE_BYTES) {
    return Promise.reject(new TypeError("maxMessageBytes must be between 1024 and 2 MiB."));
  }

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const listeners = new Map();
    let buffer = Buffer.alloc(0);
    let ready = false;
    let closed = false;
    let settled = false;
    let connectTimer;

    const cleanupTimer = () => {
      if (connectTimer) clearTimeout(connectTimer);
      connectTimer = undefined;
    };
    const fail = error => {
      if (!settled) {
        settled = true;
        cleanupTimer();
        socket.destroy();
        reject(error);
      } else {
        socket.destroy(error);
      }
    };
    const channel = Object.freeze({
      on(eventName, listener) {
        if (closed) throw new Error("Node 24 TCP channel is closed.");
        if (typeof eventName !== "string" || eventName.length < 1 || eventName.length > 128) {
          throw new TypeError("eventName must contain 1 to 128 characters.");
        }
        if (typeof listener !== "function") throw new TypeError("listener must be a function.");
        let set = listeners.get(eventName);
        if (!set) listeners.set(eventName, set = new Set());
        set.add(listener);
        return channel;
      },
      removeListener(eventName, listener) {
        const set = listeners.get(eventName);
        if (set) {
          set.delete(listener);
          if (!set.size) listeners.delete(eventName);
        }
        return channel;
      },
      post(eventName, message) {
        if (closed || !ready || socket.destroyed) {
          throw new Error("Node 24 TCP channel is not connected.");
        }
        if (typeof eventName !== "string" || eventName.length < 1 || eventName.length > 128) {
          throw new TypeError("eventName must contain 1 to 128 characters.");
        }
        socket.write(encodeFrame({ type: "message", event: eventName, message }, maxMessageBytes));
        return true;
      },
      close() {
        if (closed) return;
        closed = true;
        listeners.clear();
        socket.end();
      },
      get connected() {
        return ready && !closed && !socket.destroyed;
      }
    });

    const dispatch = frame => {
      if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
        throw new Error("Invalid Node 24 TCP bridge frame.");
      }
      if (!ready) {
        if (frame.type !== "ready") throw new Error("Android TCP bridge authentication failed.");
        ready = true;
        settled = true;
        cleanupTimer();
        resolve(channel);
        return;
      }
      if (frame.type !== "message" || typeof frame.event !== "string" ||
          frame.event.length < 1 || frame.event.length > 128) {
        throw new Error("Invalid Node 24 TCP bridge message.");
      }
      for (const listener of [...(listeners.get(frame.event) ?? [])]) {
        try {
          listener(frame.message);
        } catch {
          // A consumer callback must not terminate the authenticated transport.
        }
      }
    };

    socket.setNoDelay(true);
    socket.on("connect", () => {
      try {
        socket.write(encodeFrame({ type: "hello", token }, maxMessageBytes));
      } catch (error) {
        fail(error);
      }
    });
    socket.on("data", chunk => {
      try {
        buffer = Buffer.concat([buffer, chunk]);
        let newline;
        while ((newline = buffer.indexOf(0x0a)) !== -1) {
          const line = buffer.subarray(0, newline);
          buffer = buffer.subarray(newline + 1);
          if (line.byteLength > maxMessageBytes) {
            throw new RangeError("Node 24 TCP bridge frame exceeds the configured limit.");
          }
          dispatch(JSON.parse(line.toString("utf8")));
        }
        if (buffer.byteLength > maxMessageBytes) {
          throw new RangeError("Node 24 TCP bridge frame exceeds the configured limit.");
        }
      } catch (error) {
        fail(error);
      }
    });
    socket.on("error", fail);
    socket.on("close", () => {
      closed = true;
      listeners.clear();
      if (!settled) {
        settled = true;
        cleanupTimer();
        reject(new Error("Android TCP bridge closed before authentication completed."));
      }
    });
    connectTimer = setTimeout(
      () => fail(new Error("Android TCP bridge connection timed out.")),
      connectTimeoutMs
    );
  });
}
