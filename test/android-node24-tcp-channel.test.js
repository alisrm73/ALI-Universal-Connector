import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";
import { connectNode24TcpChannel } from "../android-host/node24-runtime/src/main/assets/node24-tcp-channel.mjs";

const TOKEN = "0123456789abcdef0123456789abcdef";

async function fakePeer(onFrame) {
  const server = net.createServer(socket => {
    let pending = "";
    socket.on("data", chunk => {
      pending += chunk.toString();
      let index;
      while ((index = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, index);
        pending = pending.slice(index + 1);
        onFrame(JSON.parse(line), socket);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, port: server.address().port };
}

test("authenticates and routes frames in both directions", async t => {
  let peerSocket;
  let receivedResolve;
  const receivedFrame = new Promise(resolve => { receivedResolve = resolve; });
  const peer = await fakePeer((frame, socket) => {
    peerSocket = socket;
    if (frame.type === "hello") {
      assert.equal(frame.token, TOKEN);
      socket.write('{"type":"ready"}\n');
    } else {
      receivedResolve(frame);
    }
  });
  t.after(() => peer.server.close());
  const channel = await connectNode24TcpChannel({ port: peer.port, token: TOKEN });
  t.after(() => channel.close());
  const incoming = new Promise(resolve => channel.on("host-event", resolve));
  peerSocket.write('{"type":"message","event":"host-event","message":{"ok":true}}\n');
  assert.deepEqual(await incoming, { ok: true });
  channel.post("node-event", { value: 7 });
  const sent = await receivedFrame;
  assert.equal(sent.event, "node-event");
  assert.deepEqual(sent.message, { value: 7 });
});

test("rejects non-loopback hosts, invalid ports and weak tokens", async () => {
  await assert.rejects(connectNode24TcpChannel({ port: 12345, token: TOKEN, host: "0.0.0.0" }), /127\.0\.0\.1/);
  await assert.rejects(connectNode24TcpChannel({ port: 0, token: TOKEN }), /port/);
  await assert.rejects(connectNode24TcpChannel({ port: 1234, token: "weak" }), /token/);
});

test("removes listeners and closes cleanly", async t => {
  const peer = await fakePeer((frame, socket) => {
    if (frame.type === "hello") socket.write('{"type":"ready"}\n');
  });
  t.after(() => peer.server.close());
  const channel = await connectNode24TcpChannel({ port: peer.port, token: TOKEN });
  let calls = 0;
  const listener = () => calls++;
  channel.on("tick", listener);
  channel.removeListener("tick", listener);
  channel.close();
  assert.equal(channel.connected, false);
  assert.throws(() => channel.post("tick", {}), /not connected/);
  assert.equal(calls, 0);
});

test("rejects an incorrect authentication response", async t => {
  const peer = await fakePeer((_frame, socket) => socket.write('{"type":"nope"}\n'));
  t.after(() => peer.server.close());
  await assert.rejects(connectNode24TcpChannel({ port: peer.port, token: TOKEN }), /authentication failed/);
});
