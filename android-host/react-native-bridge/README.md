# Android Kotlin ↔ JavaScript Discovery Bridge

This optional Android library connects the existing Kotlin discovery host to JavaScript through a React Native Native Module and the Node.js Mobile React Native message channel.

## Included

- Kotlin React Native module: `AliUniversalConnectorAndroidHost`
- React Native package: `AliUniversalConnectorAndroidHostPackage`
- Node-side request client: `ali-android-host-node-bridge.js`
- React Native-side dispatcher: `ali-android-host-react-native.js`

## Host application integration

The future Android host application must:

1. Include this module and React Native 0.76.5 (or a compatible tested version).
2. Register `AliUniversalConnectorAndroidHostPackage` in its React Native package list.
3. Import `installAndroidHostNodeBridge` and install it with the `nodejs-mobile-react-native` instance and `NativeModules.AliUniversalConnectorAndroidHost`.
4. In the Node runtime, create the client with `createAndroidHostNodeBridge({ channel: require("rn-bridge").channel })`.

The Node client exposes `listInstalledApplications()` and `inspectIntegrationInterfaces()`. Both calls cross the Node ↔ React Native ↔ Kotlin boundary and return the existing discovery-host records.

## Safety and scope

- Discovery metadata only. No app launch, service binding, MCP tool invocation, endpoint connection, permission grant, or workspace write.
- Interface declarations remain untrusted unless separately approved by the existing host trust policy. The React Native module uses the default deny-all trust policy.
- The module is a library, not an application. It does not create an APK or activate scanning on a device.
- The current Node.js Mobile runtime compatibility with this repository's `engines.node >=20` requirement remains unresolved. This bridge does not change or claim to solve that issue.
- Actual package registration and end-to-end execution require a future host application. No host app or APK is part of this change.
