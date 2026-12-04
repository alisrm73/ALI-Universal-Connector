import { writeFileSync } from "node:fs";
import { connectNode24TcpChannel } from "./node24-tcp-channel.mjs";

const outputPath = process.argv[2];
const port = Number(process.argv[3]);
const token = process.argv[4];

function writeResult(result) {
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
}

try {
  if (!outputPath) throw new Error("Missing result path.");
  const channel = await connectNode24TcpChannel({ port, token });
  let completed = false;
  const timer = setTimeout(() => {
    if (completed) return;
    completed = true;
    writeResult({
      tcpConnected: channel.connected,
      authenticated: true,
      hostMessage: "React Native response timed out.",
      bidirectionalExchange: false
    });
    channel.close();
  }, 15000);

  channel.on("host-event", message => {
    if (completed) return;
    completed = true;
    clearTimeout(timer);
    const hostMessage = message?.status ?? null;
    const bidirectionalExchange = hostMessage === "REACT_NATIVE_CONNECTED";
    channel.post("node-ack", { status: bidirectionalExchange ? "NODE24_ACK_OK" : "NODE24_ACK_INVALID" });
    writeResult({ tcpConnected: true, authenticated: true, hostMessage, bidirectionalExchange });
    channel.close();
  });
  channel.post("node-ready", { status: "NODE24_CONNECTED" });
} catch (error) {
  writeResult({
    tcpConnected: false,
    authenticated: false,
    hostMessage: error instanceof Error ? error.message : String(error),
    bidirectionalExchange: false
  });
  process.exitCode = 1;
}
