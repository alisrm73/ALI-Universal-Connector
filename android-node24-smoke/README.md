# Android Node.js 24 ↔ React Native integration test

Isolated experimental ARM64 Android app that hosts React Native and embeds the pinned Node.js Mobile 24.22.1 runtime through JNI.

## Components

- React Native 0.76.5 host application with Hermes.
- Embedded Node.js Mobile 24.22.1-0, started in-process through JNI.
- Android native TCP bridge bound only to 127.0.0.1.
- Fresh 256-bit one-time authentication token for each server start.
- Newline-delimited JSON messages, 2 MiB maximum frame, event names limited to 128 characters.
- Node.js channel module shared with the separate connector prototype.

## Build

From this directory:

    npm install
    bash scripts/fetch-libnode-arm64.sh
    gradle :app:assembleDebug

The Node.js Mobile archive is downloaded separately and verified against its pinned SHA-256. Do not commit the downloaded 112 MB native library or node_modules.

## Device test

1. Install and open the experimental APK.
2. Press Run Node 24 ↔ React Native test.
3. React Native opens the loopback server and generates the one-time token.
4. The Node.js 24 runtime starts through JNI and connects to 127.0.0.1.
5. Node authenticates, sends a readiness message, and waits.
6. React Native receives the native event and sends a response back through the TCP socket.
7. Node verifies the response, sends an acknowledgement, and writes a result JSON file.

Expected successful result includes Node.js 24.22.1, Android platform, ARM64 architecture, tcpConnected=true, authenticated=true, hostMessage=REACT_NATIVE_CONNECTED, and bidirectionalExchange=true.

## Security

The app requests Android INTERNET permission because TCP sockets require it. The listener itself binds explicitly to 127.0.0.1, accepts one peer, and requires a fresh 256-bit token before exchanging application messages. The token stays in app memory and is passed directly to the JNI startup call; it must not be logged or exported.

## Validation boundary

A successful device run proves Node.js Mobile 24 ↔ Android native TCP ↔ React Native event delivery in this isolated app. It does not yet prove the existing Android Host MCP dispatcher, trusted provider discovery, Android Messenger IPC, or the full Universal Connector runtime. Those remain separate stages.
