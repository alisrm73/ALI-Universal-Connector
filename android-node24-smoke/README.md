# Android Node.js 24 loopback integration test

Isolated experimental app for testing the pinned Node.js Mobile 24.22.1 runtime through JNI and a local Android TCP host.

- Node.js Mobile: 24.22.1-0 (prerelease evaluation build)
- ARM64 only
- TCP listener binds only to 127.0.0.1
- One-time random 256-bit token
- Newline-delimited JSON frames, 2 MiB maximum
- Android INTERNET permission is present because Android requires it for TCP sockets; the server itself binds only to loopback and accepts one peer.

Prepare and build:

    bash android-node24-smoke/scripts/fetch-libnode-arm64.sh
    cd android-node24-smoke
    gradle :app:assembleDebug

The app starts a loopback server, passes its port and one-time token to the in-process Node.js 24 runtime via JNI arguments, and checks a bidirectional message exchange. It writes the result to app-private storage and displays it.

This stage validates Node.js 24 ↔ Android/Kotlin TCP only. React Native event delivery and Android Messenger provider sessions are separate integration stages and are not claimed as proven here.
