# Android Kotlin ↔ JavaScript Discovery and MCP Session Bridge

This optional Android library connects the Kotlin host to JavaScript through a React Native Native Module and the Node.js Mobile React Native message channel.

## Included

- Kotlin React Native module: `AliUniversalConnectorAndroidHost`
- React Native package: `AliUniversalConnectorAndroidHostPackage`
- Node-side request client: `ali-android-host-node-bridge.js`
- React Native-side dispatcher: `ali-android-host-react-native.js`
- Host-supplied session interface: `AndroidMcpSessionHost`

## Host application integration

The future Android host application must:

1. Include this module and React Native 0.76.5 (or a compatible tested version).
2. Register `AliUniversalConnectorAndroidHostPackage` in its React Native package list.
3. Supply an `AndroidMcpSessionHost` implementation that performs authorized Android service binding and JSON-RPC exchange. The default implementation denies session operations.
4. Import `installAndroidHostNodeBridge` and install it with the `nodejs-mobile-react-native` instance and `NativeModules.AliUniversalConnectorAndroidHost`.
5. In the Node runtime, create the client with `createAndroidHostNodeBridge({ channel: require("rn-bridge").channel })`.
6. Pass the resulting `openSession`, `exchange`, and `closeSession` methods to the universal runtime's `androidHostMcp.host` callbacks.

## Node bridge methods

- `listInstalledApplications()`
- `inspectIntegrationInterfaces()`
- `openSession({ serverId, protocol })`
- `exchange({ serverId, sessionId, request })`
- `closeSession({ serverId, sessionId })`

The message channel uses request IDs, bounded pending requests, a 2 MiB message limit, and timeouts. The Kotlin module validates server/session identifiers and requires JSON-RPC 2.0 for exchange.

## Security and scope

- The native host implementation owns trust decisions, explicit package/service binding, user authorization, and session lifecycle.
- The default Kotlin implementation is deny-by-default and throws when a session operation is attempted without a host-supplied implementation.
- This bridge does not discover arbitrary services, bind to arbitrary packages, grant permissions, or invoke tools during discovery.
- The bridge methods are now wired end-to-end through the Node channel, React Native dispatcher, and Kotlin module, but no concrete Android service-binding implementation is included in this library change.
- No APK, standalone host app, or device scan is included.
- Node.js Mobile runtime compatibility with this repository's `engines.node >=20` requirement remains unresolved.
