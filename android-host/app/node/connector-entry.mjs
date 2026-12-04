import { createUniversalConnectorRuntime } from "../../../src/runtime/universal-connector-runtime.js";
import { createAndroidHostNodeBridge } from "../../react-native-bridge/src/main/js/ali-android-host-node-bridge.js";
import { connectNode24TcpChannel } from "../../node24-runtime/src/main/assets/node24-tcp-channel.mjs";

const [portValue, token] = process.argv.slice(2);
const port = Number(portValue);
if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string") {
  throw new TypeError("Invalid Android host TCP bootstrap arguments.");
}

const channel = await connectNode24TcpChannel({ port, token });
const androidHost = createAndroidHostNodeBridge({ channel });

let installedApplications = [];
let declaredInterfaces = [];
let discoveryError = null;
try {
  [installedApplications, declaredInterfaces] = await Promise.all([
    androidHost.listInstalledApplications(),
    androidHost.inspectIntegrationInterfaces()
  ]);
} catch (error) {
  discoveryError = error instanceof Error ? error.message : "Android discovery failed.";
}

channel.post("ali-runtime-bootstrap-status", {
  status: "ready",
  installedApplications,
  declaredInterfaces,
  discoveryError
});

let runtime = null;
const pendingApprovals = new Map();

channel.on("ali-runtime-approval-response", response => {
  if (!response || typeof response.requestId !== "string") return;
  const resolve = pendingApprovals.get(response.requestId);
  if (!resolve) return;
  pendingApprovals.delete(response.requestId);
  resolve(response.approved === true);
});

function requestOperationApproval(details) {
  return new Promise(resolve => {
    const requestId = details.requestId;
    if (typeof requestId !== "string" || pendingApprovals.has(requestId)) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      pendingApprovals.delete(requestId);
      resolve(false);
    }, 60_000);
    pendingApprovals.set(requestId, approved => {
      clearTimeout(timer);
      resolve(approved === true);
    });
    try {
      channel.post("ali-runtime-approval-request", details);
    } catch {
      clearTimeout(timer);
      pendingApprovals.delete(requestId);
      resolve(false);
    }
  });
}

channel.on("ali-runtime-start", async payload => {
  try {
    if (runtime) throw new Error("The Android connector runtime is already active.");
    if (!Array.isArray(payload?.servers) || payload.servers.length !== 1) {
      throw new TypeError("Select exactly one explicitly approved Android MCP integration.");
    }
    runtime = createUniversalConnectorRuntime({
      androidHostMcp: {
        host: androidHost,
        servers: payload.servers
      },
      requestApproval: requestOperationApproval
    });
    const discovered = await runtime.discover();
    channel.post("ali-runtime-status", { status: "discovered", connectors: discovered });
  } catch (error) {
    channel.post("ali-runtime-status", {
      status: "error",
      message: error instanceof Error ? error.message : "Android connector runtime failed."
    });
    if (runtime) {
      await runtime.close().catch(() => {});
      runtime = null;
    }
  }
});

channel.on("ali-runtime-stop", async () => {
  if (runtime) {
    await runtime.close();
    runtime = null;
  }
  for (const [requestId, resolve] of pendingApprovals) {
    resolve(false);
    pendingApprovals.delete(requestId);
  }
  channel.post("ali-runtime-status", { status: "stopped" });
});
