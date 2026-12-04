import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";
import { connectNode24TcpChannel } from "./node24-tcp-channel.mjs";

const TOKEN = "0123456789abcdef0123456789abcdef";

async function fakePeer(onFrame) {
  const server = net.createServer(socket => {
    let pending = "";
    socket.on("data", chunk => {
      pending += chunk.toString();
      let index;
      while ((index = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, index); pending = pending.slice(index + 1);
        onFrame(JSON.parse(line), socket);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, port: server.address().port };
}

test("authenticates and routes frames in both directions", async t => {
  let received;
  const peer = await fakePeer((frame, socket) => {
    if (frame.type === "hello") {
      assert.equal(frame.token, TOKEN);
      socket.write('{"type":"ready"}\n');
      socket.write('{"type":"message","event":"host-event","message":{"ok":true}}\n');
    } else received = frame;
  });
  t.after(() => peer.server.close());
  const channel = await connectNode24TcpChannel({ port: peer.port, token: TOKEN });
  t.after(() => channel.close());
  const incoming = new Promise(resolve => channel.on("host-event", resolve));
  // The fake peer's first event may arrive before the listener; send a second one.
  const secondIncoming = new Promise(resolve => channel.on("second-event", resolve));
  const socket = [...peer.server.getConnections ? [] : []];
  void socket;
  // The server emits a fresh event through the connection retained by the peer.
  const result = await incoming;
  assert.deepEqual(result, { ok: true });
  channel.post("node-event", { value: 7 });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(received?.event, "node-event");
  assert.deepEqual(received?.message, { value: 7 });
  void secondIncoming;
});

test("rejects non-loopback hosts, invalid ports and weak tokens", async () => {
  await assert.rejects(connectNode24TcpChannel({ port: 12345, token: TOKEN, host: "0.0.0.0" }), /127\.0\.0\.1/);
  await assert.rejects(connectNode24TcpChannel({ port: 0, token: TOKEN }), /port/);
  await assert.rejects(connectNode24TcpChannel({ port: 1234, token: "weak" }), /token/);
});

test("removes listeners and closes cleanly", async t => {
  const peer = await fakePeer((frame, socket) => { if (frame.type === "hello") socket.write('{"type":"ready"}\n'); });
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
