# Android engine IPC v1

Status: committed to main; Android compilation and device validation pending.
Date: 2026-12-09

## Components
- Service component: io.ali.connector/.AliConnectorEngineService
- Service process: io.ali.connector:engine
- QX package: com.qxstudio.qx_studio
- Protocol version: 1
- Transport: Android Messenger over an explicitly bound service.
- No network socket is exposed to QX; the authenticated loopback bridge remains private to the engine process.

## Trust
The service accepts only the Ali Connector UID or the exact QX package com.qxstudio.qx_studio with signer SHA-256:
7ee3094b8015f47636196cab97a39055ff6e32cb1bde46e889dca7fc66cde01d

The digest was extracted from the inspected QX release APK. It is a provisional pin until QX release signing is made reproducible with a persistent keystore; do not treat it as a stable production identity yet. Shared UIDs are rejected. The sender UID is checked on every message. The service does not bypass the existing user:default per-operation permission store or one-time approval flow. Only the Ali Connector UID and the pinned QX package can resolve a pending approval; the request ID must match the active approval. Storage and credential operations remain Ali Connector UID-only.

## Binding and messages
QX binds explicitly to package io.ali.connector and class io.ali.connector.AliConnectorEngineService.

- MSG_REGISTER_CLIENT (what=1): replyTo callback Messenger, protocolVersion=1.
- MSG_UNREGISTER_CLIENT (what=2): replyTo callback Messenger.
- MSG_EXECUTE_TOOL (what=3): requestId, connectorId, operationId, principalId=user:default, inputJson, replyTo.
- MSG_RESOLVE_APPROVAL (what=4): registered, trusted caller (Ali Connector UID or pinned QX package); requestId and approved. The request ID must match the active approval.
- MSG_EVENT (what=5): eventType and optional payloadJson.
- MSG_RESULT (what=6): requestId, ok, resultJson or error.
- Internal MSG_STORAGE_REQUEST (what=7): reserved to the Ali Connector UID for configuration, Android MCP trust, operation permissions, activity history, and credential-store changes; QX callers are rejected for storage mutations.

Events:
- status: Arabic runtime status string.
- catalog: JSON array of connectors and operations.
- approval: approval JSON object, or absent when no request is pending.
- activity: notification that the activity log changed.

Successful resultJson is a JSON object with the returned value under the value property. Errors are bounded to 2048 characters. Request and result JSON are limited to 512 KiB.

## Lifecycle and validation
The service is bound-only and runs in :engine. Android keeps the process while a client remains bound and may reclaim it when no client needs it. No foreground service was added. The UI process binds internally and uses the same Messenger protocol; QX can bind independently.

This source change is not proof of successful device binding. Android compile, process isolation, reconnect, approval round-trip, and QX tool invocation still require validation before any APK is allowed.
