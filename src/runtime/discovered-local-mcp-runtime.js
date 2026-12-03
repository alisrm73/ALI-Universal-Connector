import { createUniversalConnectorRuntime } from "./universal-connector-runtime.js";

/**
 * Discovers explicitly approved local MCP configurations, validates that the
 * candidates advertise MCP STDIO, then connects and registers their tools.
 *
 * The process command must still be host-allowlisted. Connection performs MCP
 * protocol discovery and tools/list only; it never invokes a tool.
 */
export async function discoverAndConnectLocalMcp({
  applicationDiscovery,
  sourceId,
  configSource,
  allowedCommands,
  allowedEnvironmentKeys = [],
  requestApproval
} = {}) {
  if (!applicationDiscovery || typeof applicationDiscovery.discover !== "function" ||
      typeof applicationDiscovery.close !== "function") {
    throw new TypeError("An ApplicationDiscovery instance is required.");
  }
  if (typeof sourceId !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(sourceId)) {
    throw new TypeError("A valid local MCP discovery source id is required.");
  }
  if (!configSource || typeof configSource.getServerConfiguration !== "function") {
    throw new TypeError("The approved local MCP configuration source is required.");
  }
  if (!Array.isArray(allowedCommands) || allowedCommands.length === 0) {
    throw new TypeError("An explicit local MCP command allowlist is required.");
  }
  if (!Array.isArray(allowedEnvironmentKeys)) {
    throw new TypeError("Allowed local MCP environment keys must be an array.");
  }

  let runtime;
  try {
    const discoveryResult = await applicationDiscovery.discover(sourceId);
    if (discoveryResult.errors.length > 0) {
      throw new Error(`Local MCP application discovery failed: ${discoveryResult.errors.map(item => item.error).join("; ")}`);
    }
    if (discoveryResult.candidates.length === 0) {
      throw new Error("No explicitly approved local MCP servers were discovered.");
    }

    const servers = discoveryResult.candidates.map(candidate => {
      if (candidate.sourceId !== sourceId || candidate.sourceType !== "local-mcp-config" ||
          !candidate.capabilities.some(capability => capability.protocol === "mcp-stdio")) {
        throw new TypeError(`Discovered application "${candidate.id}" is not verified as an approved MCP STDIO configuration.`);
      }
      const server = configSource.getServerConfiguration(candidate.id);
      if (server.id !== candidate.id || server.name !== candidate.name ||
          server.version !== candidate.version) {
        throw new TypeError(`Approved MCP configuration metadata changed for "${candidate.id}".`);
      }
      return server;
    });

    runtime = createUniversalConnectorRuntime({
      mcpStdio: { allowedCommands, allowedEnvironmentKeys, servers },
      ...(requestApproval === undefined ? {} : { requestApproval })
    });
    const connections = await runtime.discover();
    return Object.freeze({
      discovery: discoveryResult,
      connections,
      runtime,
      async close() {
        const results = await Promise.allSettled([
          runtime.close(),
          applicationDiscovery.close()
        ]);
        if (results.some(result => result.status === "rejected")) {
          throw new Error("The discovered MCP runtime or discovery source failed to close.");
        }
      }
    });
  } catch (error) {
    if (runtime) await runtime.close().catch(() => {});
    await applicationDiscovery.close().catch(() => {});
    throw error;
  }
}
