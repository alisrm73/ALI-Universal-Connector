"use strict";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const MAX_CREDENTIAL_BYTES = 1024 * 1024;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
function isCanonicalCredentialBase64(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > Math.ceil(MAX_CREDENTIAL_BYTES / 3) * 4 || !BASE64_PATTERN.test(value)) return false;
  const decoded = Buffer.from(value, "base64");
  try { return decoded.length > 0 && decoded.length <= MAX_CREDENTIAL_BYTES && decoded.toString("base64") === value; }
  finally { decoded.fill(0); }
}

/** Node-side client for Android discovery and host-supplied MCP sessions. */
export function createAndroidHostNodeBridge({
  channel,
  timeoutMs = 15000,
  maxPending = 16
} = {}) {
  if (!channel || typeof channel.on !== "function" || typeof channel.post !== "function") {
    throw new TypeError("A Node.js event channel is required.");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) {
    throw new TypeError("timeoutMs must be between 100 and 120000.");
  }
  if (!Number.isInteger(maxPending) || maxPending < 1 || maxPending > 64) {
    throw new TypeError("maxPending must be between 1 and 64.");
  }

  let nextId = 1;
  let closed = false;
  const pending = new Map();

  const onResponse = message => {
    if (!message || typeof message !== "object" || !Number.isSafeInteger(message.id)) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.ok === true) entry.resolve(message.result);
    else entry.reject(new Error(
      typeof message.error === "string" ? message.error : "Android host operation failed."
    ));
  };
  channel.on("ali-android-host-response", onResponse);

  function request(operation, payload = {}, requestTimeoutMs = timeoutMs) {
    if (closed) return Promise.reject(new Error("Android host bridge is closed."));
    if (pending.size >= maxPending) {
      return Promise.reject(new Error("Android host bridge is at its pending-request limit."));
    }
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 100 || requestTimeoutMs > 120000) {
      return Promise.reject(new TypeError("requestTimeoutMs must be between 100 and 120000."));
    }
    const id = nextId++;
    const message = { id, operation, payload };
    if (Buffer.byteLength(JSON.stringify(message), "utf8") > MAX_MESSAGE_BYTES) {
      return Promise.reject(new Error("Android host bridge request exceeds the 2 MiB limit."));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Android host bridge request timed out."));
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        channel.post("ali-android-host-request", message);
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  return Object.freeze({
    listInstalledApplications: () => request("listInstalledApplications"),
    inspectIntegrationInterfaces: () => request("inspectIntegrationInterfaces"),
    listApprovedHttpApis: () => request("listApprovedHttpApis"),
    listApprovedMcpHttpServers: () => request("listApprovedMcpHttpServers"),
    approveMcpHttpServer: definition => request("approveMcpHttpServer", { definition }),
    revokeMcpHttpServer: id => request("revokeMcpHttpServer", { id }),
    approveHttpApiProfile: definition => request("approveHttpApiProfile", { definition }),
    revokeHttpApiProfile: id => request("revokeHttpApiProfile", { id }),
    openSession: ({ serverId, protocol = "mcp" }) =>
      request("openSession", { serverId, protocol }),
    exchange: ({ serverId, sessionId, request: jsonRpcRequest }) =>
      request("exchange", { serverId, sessionId, request: jsonRpcRequest }),
    closeSession: ({ serverId, sessionId }) =>
      request("closeSession", { serverId, sessionId }),
    storeCredential(reference, principalId, connectorId, secretBase64) {
      if (!isCanonicalCredentialBase64(secretBase64)) return Promise.reject(new TypeError("Credential payload must be canonical Base64 within the 1 MiB limit."));
      return request("storeCredential", { reference, principalId, connectorId, secretBase64 });
    },
    retrieveCredential(reference, principalId, connectorId) {
      return request("retrieveCredential", { reference, principalId, connectorId });
    },
    deleteCredential(reference, principalId, connectorId) {
      return request("deleteCredential", { reference, principalId, connectorId });
    },
    hasOperationPermission(principalId, connectorId, operation) {
      return request("hasOperationPermission", { principalId, connectorId, operation })
        .then(granted => granted === true);
    },
    requestOperationApproval(approval) {
      return request("requestOperationApproval", approval, 65000)
        .then(approved => approved === true);
    },
    reportRuntimeStatus(status) {
      return request("reportRuntimeStatus", status);
    },
    pollToolCommands() {
      return request("pollToolCommands");
    },
    reportToolResult(result) {
      return request("reportToolResult", result);
    },
    close() {
      if (closed) return;
      closed = true;
      if (typeof channel.removeListener === "function") {
        channel.removeListener("ali-android-host-response", onResponse);
      }
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error("Android host bridge closed before the request completed."));
        pending.delete(id);
      }
    }
  });
}
