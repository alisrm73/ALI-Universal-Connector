import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { connectNode24TcpChannel } from "../android-host/node24-runtime/src/main/assets/node24-tcp-channel.mjs";

async function withServer(handler, callback) {
  const server = net.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  try {
    return await callback(port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

function readFrames(socket, onFrame) {
  let buffer = "";
  socket.on("data", chunk => {
    buffer += chunk.toString("utf8");
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line) onFrame(JSON.parse(line));
    }
  });
}

test("Node 24 channel rejects non-loopback hosts and invalid credentials", async () => {
  await assert.rejects(
    connectNode24TcpChannel({ port: 1234, token: "x".repeat(32), host: "0.0.0.0" }),
    /127\.0\.0\.1/
  );
  await assert.rejects(
    connectNode24TcpChannel({ port: 1234, token: "short" }),
    /32- to 256-character/
  );
  await assert.rejects(
    connectNode24TcpChannel({ port: 0, token: "x".repeat(32) }),
    /valid TCP port/
  );
});

test("Node 24 channel authenticates and exchanges bounded event frames", async () => {
  const token = "t".repeat(64);
  await withServer(socket => {
    readFrames(socket, frame => {
      if (frame.type === "hello") {
        socket.write(JSON.stringify({
          type: frame.token === token ? "ready" : "denied"
        }) + "\n");
      } else if (frame.type === "message" && frame.event === "request") {
        socket.write(JSON.stringify({
          type: "message",
          event: "response",
          message: { echoed: frame.message }
        }) + "\n");
      }
    });
  }, async port => {
    const channel = await connectNode24TcpChannel({ port, token });
    try {
      assert.equal(channel.connected, true);
      const response = new Promise(resolve => channel.on("response", resolve));
      channel.post("request", { id: 7, operation: "listInstalledApplications" });
      assert.deepEqual(await response, {
        echoed: { id: 7, operation: "listInstalledApplications" }
      });
    } finally {
      channel.close();
    }
  });
});

test("Node 24 channel rejects a server that does not authenticate the token", async () => {
  await withServer(socket => {
    readFrames(socket, frame => {
      if (frame.type === "hello") {
        socket.write(JSON.stringify({ type: "denied" }) + "\n");
      }
    });
  }, async port => {
    await assert.rejects(
      connectNode24TcpChannel({ port, token: "z".repeat(32), connectTimeoutMs: 2000 }),
      /authentication failed/
    );
  });
});

test("Node 24 channel enforces the configured frame limit", async () => {
  const token = "f".repeat(32);
  await withServer(socket => {
    readFrames(socket, frame => {
      if (frame.type === "hello") socket.write(JSON.stringify({ type: "ready" }) + "\n");
    });
  }, async port => {
    const channel = await connectNode24TcpChannel({
      port,
      token,
      maxMessageBytes: 1024
    });
    try {
      assert.throws(
        () => channel.post("request", { value: "x".repeat(2048) }),
        /exceeds the configured limit/
      );
    } finally {
      channel.close();
    }
  });
});
