"use strict";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** React Native-side dispatcher for discovery and Android MCP session calls. */
export function installAndroidHostNodeBridge({ nodejs, nativeModule }) {
  if (!nodejs?.channel?.addListener || !nodejs?.channel?.post) {
    throw new TypeError("nodejs-mobile-react-native channel is required.");
  }
  const requiredMethods = [
    "listInstalledApplications", "inspectIntegrationInterfaces",
    "openSession", "exchange", "closeSession",
    "storeCredential", "retrieveCredential", "deleteCredential"
  ];
  if (!nativeModule || requiredMethods.some(name => typeof nativeModule[name] !== "function")) {
    throw new TypeError("AliUniversalConnectorAndroidHost native module is incomplete.");
  }

  let closed = false;
  const listener = async message => {
    if (closed || !isRecord(message) || !Number.isSafeInteger(message.id) ||
        typeof message.operation !== "string" || !isRecord(message.payload ?? {})) return;
    try {
      if (Buffer.byteLength(JSON.stringify(message), "utf8") > MAX_MESSAGE_BYTES) {
        throw new Error("Android host bridge request exceeds the 2 MiB limit.");
      }
      const payload = message.payload ?? {};
      let result;
      switch (message.operation) {
        case "listInstalledApplications":
          result = await nativeModule.listInstalledApplications();
          break;
        case "inspectIntegrationInterfaces":
          result = await nativeModule.inspectIntegrationInterfaces();
          break;
        case "openSession":
          result = await nativeModule.openSession(payload.serverId, payload.protocol ?? "mcp");
          break;
        case "exchange":
          if (!isRecord(payload.request)) throw new Error("A JSON-RPC request object is required.");
          result = await nativeModule.exchange(payload.serverId, payload.sessionId, payload.request);
          break;
        case "closeSession":
          result = await nativeModule.closeSession(payload.serverId, payload.sessionId);
          break;
        case "storeCredential":
          if (typeof payload.secretBase64 !== "string") throw new Error("Invalid credential payload.");
          result = await nativeModule.storeCredential(payload.reference, payload.principalId, payload.connectorId, payload.secretBase64);
          break;
        case "retrieveCredential":
          result = await nativeModule.retrieveCredential(payload.reference, payload.principalId, payload.connectorId);
          break;
        case "deleteCredential":
          result = await nativeModule.deleteCredential(payload.reference, payload.principalId, payload.connectorId);
          break;
        default:
          throw new Error("Unsupported Android host operation.");
      }
      nodejs.channel.post("ali-android-host-response", { id: message.id, ok: true, result });
    } catch (error) {
      nodejs.channel.post("ali-android-host-response", {
        id: message.id,
        ok: false,
        error: message.operation.endsWith("Credential") ? "Android credential operation failed." :
          error instanceof Error ? error.message : "Android host operation failed."
      });
    }
  };

  nodejs.channel.addListener("ali-android-host-request", listener);
  return () => {
    closed = true;
    if (typeof nodejs.channel.removeListener === "function") {
      nodejs.channel.removeListener("ali-android-host-request", listener);
    }
  };
}
