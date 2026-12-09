import { createHash } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { connectNode24TcpChannel } from "./node24-tcp-channel.mjs";
import { createAndroidHostNodeBridge } from "../../../../react-native-bridge/src/main/js/ali-android-host-node-bridge.js";
import { createAndroidConnectorRuntime } from "../../../../../src/runtime/android-connector-runtime.js";
import { nextAndroidRuntimeRetryAt, shouldRefreshAndroidRuntime } from "../../../../../src/runtime/android-runtime-discovery-policy.js";
import { androidRuntimeDiagnosticCode } from "../../../../../src/runtime/android-runtime-diagnostic.js";

const startupPath = process.argv[2];
if (typeof startupPath !== "string" || startupPath.length === 0) {
  throw new Error("The private Android bridge startup configuration is missing.");
}
const startupText = await readFile(startupPath, "utf8");
await unlink(startupPath).catch(() => {});
const startup = JSON.parse(startupText);
if (!Number.isInteger(startup.port) || startup.port < 1 || startup.port > 65535 ||
    typeof startup.token !== "string" || startup.token.length < 32 || startup.token.length > 256) {
  throw new Error("The private Android bridge startup configuration is invalid.");
}

const channel = await connectNode24TcpChannel({
  port: startup.port,
  token: startup.token,
  host: "127.0.0.1"
});
const bridge = createAndroidHostNodeBridge({ channel });

/** Adapt the transport-neutral bridge to the existing native-module contract. */
const nativeModule = Object.freeze({
  openSession(serverId, protocol = "mcp") {
    return bridge.openSession({ serverId, protocol });
  },
  exchange(serverId, sessionId, request) {
    return bridge.exchange({ serverId, sessionId, request });
  },
  closeSession(serverId, sessionId) {
    return bridge.closeSession({ serverId, sessionId });
  },
  storeCredential(reference, principalId, connectorId, secretBase64) {
    return bridge.storeCredential(reference, principalId, connectorId, secretBase64);
  },
  retrieveCredential(reference, principalId, connectorId) {
    return bridge.retrieveCredential(reference, principalId, connectorId);
  },
  deleteCredential(reference, principalId, connectorId) {
    return bridge.deleteCredential(reference, principalId, connectorId);
  },
  hasOperationPermission(principalId, connectorId, operation) {
    return bridge.hasOperationPermission(principalId, connectorId, operation);
  }
});

function connectorId(packageName, interfaceId) {
  const digest = createHash("sha256")
    .update(packageName + "|" + interfaceId, "utf8")
    .digest("hex")
    .slice(0, 32);
  return "android." + digest;
}

async function approvedServerDefinitions() {
  const records = await bridge.inspectIntegrationInterfaces();
  if (!Array.isArray(records)) throw new TypeError("Android integration discovery returned invalid data.");
  const servers = [];
  for (const application of records) {
    if (!application || typeof application.applicationId !== "string") continue;
    const interfaces = Array.isArray(application.interfaces) ? application.interfaces : [];
    for (const item of interfaces) {
      if (!item || item.protocol !== "android-messenger-mcp" ||
          item.verified !== true || typeof item.id !== "string") continue;
      servers.push({
        id: connectorId(application.applicationId, item.id),
        name: (typeof application.name === "string" && application.name.trim()
          ? application.name : application.applicationId) + " — " + item.id,
        version: typeof application.version === "string" && application.version.trim()
          ? application.version : "1.0.0",
        config: { serverId: item.id, protocol: "mcp" }
      });
    }
  }
  return servers;
}

let runtime = null;
let activeFingerprint = null;
let activeDiscoveryFailures = [];
let activeDiagnosticCode = null;
let nextDiscoveryRetryAt = 0;
let syncing = false;

async function synchronizeApprovedIntegrations() {
  if (syncing) return;
  syncing = true;
  let approvedServices = 0;
  let stage = "application_interfaces";
  try {
    const servers = await approvedServerDefinitions();
    stage = "integration_config";
    const httpJson = await bridge.listApprovedHttpApis();
    const mcpStreamableHttp = await bridge.listApprovedMcpHttpServers();
    if (httpJson !== null && (!httpJson || !Array.isArray(httpJson.apis) ||
        !Array.isArray(httpJson.allowedHosts))) {
      throw new TypeError("Android host returned an invalid approved HTTPS API configuration.");
    }
    if (mcpStreamableHttp !== null && (!mcpStreamableHttp ||
        !Array.isArray(mcpStreamableHttp.servers) || !Array.isArray(mcpStreamableHttp.allowedHosts))) {
      throw new TypeError("Android host returned an invalid approved remote MCP configuration.");
    }
    approvedServices = servers.length + (httpJson?.apis.length ?? 0) + (mcpStreamableHttp?.servers.length ?? 0);
    const fingerprint = JSON.stringify({ servers, httpJson, mcpStreamableHttp });
    if (shouldRefreshAndroidRuntime({
      fingerprint,
      activeFingerprint,
      hasFailures: activeDiscoveryFailures.length > 0,
      nextRetryAt: nextDiscoveryRetryAt,
      now: Date.now()
    })) {
      stage = "provider_discovery";
      const previousRuntime = runtime;
      let nextRuntime = null;
      let discoveryFailures = [];
      if (servers.length > 0 || httpJson !== null || mcpStreamableHttp !== null) {
        nextRuntime = createAndroidConnectorRuntime({
          nativeModule,
          ...(servers.length > 0 ? { servers } : {}),
          ...(httpJson !== null ? { httpJson } : {}),
          ...(mcpStreamableHttp !== null ? { mcpStreamableHttp } : {}),
          requestApproval: async approval => bridge.requestOperationApproval(approval)
        });
        try {
          const discovery = await nextRuntime.discover();
          discoveryFailures = Array.isArray(discovery)
            ? discovery.filter(result => result && typeof result.error === "string")
            : (discovery && typeof discovery.error === "string" ? [discovery] : []);
        } catch (failure) {
          await nextRuntime.close().catch(() => {});
          throw failure;
        }
      }
      runtime = nextRuntime;
      if (previousRuntime) await previousRuntime.close().catch(() => {});
      activeFingerprint = fingerprint;
      activeDiscoveryFailures = discoveryFailures;
      activeDiagnosticCode = discoveryFailures.length > 0
        ? androidRuntimeDiagnosticCode(discoveryFailures[0].error, { stage: "provider_discovery" })
        : null;
      nextDiscoveryRetryAt = nextAndroidRuntimeRetryAt({
        hasFailures: discoveryFailures.length > 0,
        now: Date.now()
      });
    }

    const manifests = runtime?.connectorRegistry.list() ?? [];
    const toolCount = manifests.reduce(
      (total, manifest) => total + Object.keys(manifest.operations ?? {}).length,
      0
    );
    const toolCatalog = manifests.map(manifest => ({
      connectorId: manifest.id,
      name: manifest.name,
      operations: Object.entries(manifest.operations ?? {}).map(([id, definition]) => ({
        id,
        access: definition.access,
        description: definition.description ?? "",
        inputSchema: definition.inputSchema
      }))
    }));
    stage = "status_report";
    await bridge.reportRuntimeStatus({
      state: activeDiscoveryFailures.length > 0 ? "degraded" : "connected",
      approvedServices,
      connectors: manifests.length,
      tools: toolCount,
      toolCatalog,
      diagnostic: activeDiagnosticCode
    });
  } catch (failure) {
    activeDiagnosticCode = androidRuntimeDiagnosticCode(failure, { stage });
    await bridge.reportRuntimeStatus({
      state: "degraded",
      approvedServices,
      connectors: 0,
      tools: 0,
      diagnostic: activeDiagnosticCode
    }).catch(() => {});
  } finally {
    syncing = false;
  }
}

// Exercise the native discovery path before reporting the runtime as connected.
await bridge.listInstalledApplications();
await synchronizeApprovedIntegrations();

let processingToolCommands = false;

async function processToolCommands() {
  if (processingToolCommands || !runtime) return;
  processingToolCommands = true;
  try {
    const commands = await bridge.pollToolCommands();
    if (!Array.isArray(commands)) throw new TypeError("Android host returned an invalid tool command batch.");
    for (const command of commands) {
      if (!command || typeof command.requestId !== "string" ||
          typeof command.connectorId !== "string" || typeof command.operation !== "string" ||
          typeof command.principalId !== "string" ||
          !command.input || typeof command.input !== "object" || Array.isArray(command.input)) continue;
      try {
        const result = await runtime.connectorManager.invoke(
          command.connectorId,
          command.operation,
          command.input,
          { principalId: command.principalId }
        );
        await bridge.reportToolResult({ requestId: command.requestId, ok: true, result });
      } catch (failure) {
        await bridge.reportToolResult({
          requestId: command.requestId,
          ok: false,
          error: (failure instanceof Error ? failure.message : "Tool execution failed.").slice(0, 256)
        }).catch(() => {});
      }
    }
  } catch {
    // A transient poll failure is retried on the next bounded interval.
  } finally {
    processingToolCommands = false;
  }
}

const refreshTimer = setInterval(() => {
  void synchronizeApprovedIntegrations();
}, 4000);
const toolCommandTimer = setInterval(() => {
  void processToolCommands();
}, 1000);

process.on("SIGTERM", () => {
  clearInterval(refreshTimer);
  clearInterval(toolCommandTimer);
  void (async () => {
    await runtime?.close().catch(() => {});
    bridge.close();
    channel.close();
  })();
});
