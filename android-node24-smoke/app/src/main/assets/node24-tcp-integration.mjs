import net from "node:net";
import { writeFileSync } from "node:fs";

const outputPath = process.argv[2];
const port = Number(process.argv[3]);
const token = process.argv[4];
if (!outputPath || !Number.isInteger(port) || port < 1 || port > 65535 ||
    typeof token !== "string" || token.length < 32) {
  throw new Error("Missing or invalid Android loopback bridge arguments.");
}

const socket = net.createConnection({ host: "127.0.0.1", port });
socket.setNoDelay(true);
let buffer = Buffer.alloc(0);
let authenticated = false;
let finished = false;
let hostMessage = null;

function finish(result) {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  writeFileSync(outputPath, JSON.stringify({
    version: process.version,
    mobile: process.versions.mobile ?? null,
    arch: process.arch,
    platform: process.platform,
    tcpConnected: result.tcpConnected,
    authenticated: result.authenticated,
    hostMessage: result.hostMessage,
    bidirectionalExchange: result.bidirectionalExchange
  }));
  socket.end();
}

function send(event, message) {
  socket.write(Buffer.from(JSON.stringify({ type: "message", event, message }) + "\n"));
}

socket.on("connect", () => {
  socket.write(Buffer.from(JSON.stringify({ type: "hello", token }) + "\n"));
});

socket.on("data", chunk => {
  try {
    buffer = Buffer.concat([buffer, chunk]);
    let newline;
    while ((newline = buffer.indexOf(0x0a)) !== -1) {
      const line = buffer.subarray(0, newline);
      buffer = buffer.subarray(newline + 1);
      const frame = JSON.parse(line.toString("utf8"));
      if (!authenticated) {
        if (frame.type !== "ready") throw new Error("Android bridge authentication rejected.");
        authenticated = true;
        send("node-ready", { status: "NODE24_CONNECTED" });
        continue;
      }
      if (frame.type === "message" && frame.event === "host-event") {
        hostMessage = frame.message?.status ?? null;
        send("node-ack", { status: hostMessage === "REACT_NATIVE_CONNECTED" ? "NODE24_ACK_OK" : "NODE24_ACK_INVALID" });
        finish({
          tcpConnected: true,
          authenticated: true,
          hostMessage,
          bidirectionalExchange: hostMessage === "REACT_NATIVE_CONNECTED"
        });
      }
    }
  } catch (error) {
    finish({ tcpConnected: true, authenticated, hostMessage: String(error), bidirectionalExchange: false });
  }
});

socket.on("error", error => {
  finish({ tcpConnected: false, authenticated, hostMessage: error.message, bidirectionalExchange: false });
});

const timer = setTimeout(() => {
  finish({ tcpConnected: socket.readyState === "open", authenticated, hostMessage, bidirectionalExchange: false });
}, 15000);
