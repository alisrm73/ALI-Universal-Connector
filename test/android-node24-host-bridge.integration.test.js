import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { connectNode24TcpChannel } from "../android-host/node24-runtime/src/main/assets/node24-tcp-channel.mjs";
import { createAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-node-bridge.js";

async function withAndroidProtocolServer(token, callback) {
  const server = net.createServer(socket => {
    let buffer = "";
    socket.on("data", chunk => {
      buffer += chunk.toString("utf8");
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const frame = JSON.parse(line);
        if (frame.type === "hello") {
          socket.write(JSON.stringify({
            type: frame.token === token ? "ready" : "denied"
          }) + "\n");
          continue;
        }
        if (frame.type === "message" && frame.event === "ali-android-host-request") {
          const message = frame.message;
          const result = message.operation === "reportRuntimeStatus"
            ? { accepted: true }
            : [{ packageName: "example.connector", label: "Example Connector" }];
          socket.write(JSON.stringify({
            type: "message",
            event: "ali-android-host-response",
            message: {
              id: message.id,
              ok: true,
              result
            }
          }) + "\n");
        }
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    return await callback(server.address().port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test("Node 24 TCP channel connects the transport-neutral Android host bridge", async () => {
  const token = "android-bridge-test-token-".padEnd(64, "x");
  await withAndroidProtocolServer(token, async port => {
    const channel = await connectNode24TcpChannel({ port, token });
    const bridge = createAndroidHostNodeBridge({ channel });
    try {
      assert.equal(channel.connected, true);
      assert.deepEqual(await bridge.listInstalledApplications(), [{
        packageName: "example.connector",
        label: "Example Connector"
      }]);
      assert.deepEqual(await bridge.reportRuntimeStatus({
        state: "connected",
        approvedServices: 0,
        connectors: 0,
        tools: 0
      }), { accepted: true });
    } finally {
      bridge.close();
      channel.close();
    }
  });
});
