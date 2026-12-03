# Temporary Two-App Android Messenger Lab

## Purpose

This isolated lab verifies real Android Messenger IPC between two separately installed Android applications:

1. **Host app** — calls the existing `AndroidMessengerMcpSessionHost` implementation from the Android host library.
2. **Provider app** — exposes `AliUniversalConnectorMcpService` as an exported, signature-protected bound service and answers a read-only JSON-RPC `ping`.

Both apps are temporary test fixtures. They are not production applications and are not part of the connector's core runtime.

## Safety and scope

- All changes are isolated to this feature branch and the `android-host/messenger-lab-*` directories plus Android CI compilation steps.
- No ALI-QX files or repository are changed.
- The provider implements only `open`, `ping`, and `close`; it does not access files, accounts, messages, media, or network services.
- The host binds only to the exact provider package and service component.
- The provider verifies the caller UID/package and signing certificate.
- The service is protected by a signature-level Android permission. Both debug apps must be built with the same local Android debug signing key.
- No final connector APK is produced or claimed by this lab.

## Build

From the repository root:

```sh
cd android-host
gradle :messenger-lab-provider:assembleDebug :messenger-lab-host:assembleDebug
```

The two temporary APKs are generated at:

- `messenger-lab-provider/build/outputs/apk/debug/messenger-lab-provider-debug.apk`
- `messenger-lab-host/build/outputs/apk/debug/messenger-lab-host-debug.apk`

Build both apps on the same machine/user profile so Android's shared debug keystore signs them with the same certificate.

## Device test

1. Install the provider APK first.
2. Install the host APK second.
3. Open **ALI Messenger Lab Host**.
4. Tap **Test real Messenger connection**.
5. A successful result must show `PASS` and confirm `openSession`, `exchange ping`, and `closeSession`.

A successful device run proves real cross-application Android Messenger IPC for this minimal fixture. It does not by itself prove the full JavaScript/React Native application integration or a ChatGPT-to-phone connection.

## Cleanup

After the test is complete and the user explicitly approves cleanup, remove both temporary lab modules and their documentation/CI additions, delete the generated temporary APK files, and uninstall both lab apps from the device. Preserve the reusable connector Android host library, Messenger service contract, and their verification documentation.
