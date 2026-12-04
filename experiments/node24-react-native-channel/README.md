# Node.js 24 ↔ React Native channel prototype

## Purpose

This isolated experiment defines and tests the transport-neutral channel contract needed to connect the already-tested embedded Node.js Mobile 24.22.1 runtime to the React Native Android host. It does not change production code or the existing Android Host library.

## Contract

The Node-side adapter exposes the subset used by `createAndroidHostNodeBridge`:

- `on(eventName, listener)`
- `removeListener(eventName, listener)`
- `post(eventName, message)`
- `close()`

The adapter receives two host-provided functions:

- `send(eventName, message)`: delivers a Node-originated message to the React Native host.
- `subscribe(listener)`: registers one receiver for messages delivered from the React Native host and returns an unsubscribe function.

The transport is injected deliberately. The adapter does not assume Node.js Mobile's `rn-bridge`, child processes, sockets, or a particular JNI implementation.

## Current implementation boundary

The JavaScript adapter and its contract tests are the first slice only. Tests use an in-memory transport and prove event routing, listener removal, and close behavior. They do **not** prove cross-runtime delivery, JNI callbacks, React Native event emission, Android Messenger IPC, or a physical-device end-to-end connection.

## Next integration boundary

A separate Android/JNI transport must implement the injected `send` and `subscribe` functions with bounded message sizes, request correlation, lifecycle cleanup, and asynchronous delivery. Only after that transport is implemented and tested should it be passed to `createAndroidHostNodeBridge`. The host must continue to inject an explicitly trusted `AndroidMcpSessionHost`; the default unavailable host must remain deny-by-default.

## Running tests

From the repository root:

```sh
node --test experiments/node24-react-native-channel/*.test.mjs
```
