import { jsonSchemaToZod } from "./json-schema-to-zod.js";

function formatResult(value) {
  if (typeof value === "string") return value;
  if (value === undefined) return "Operation completed.";
  try {
    return JSON.stringify(value);
  } catch {
    return "Operation completed; result could not be represented as JSON.";
  }
}

function isObject(value) {
  return value !== null && typeof value === "object";
}

export function registerConnectorTools({ server, registry, connectorManager, principalId = "user:default" }) {
  if (!server || typeof server.registerTool !== "function") {
    throw new TypeError("An MCP server with registerTool() is required.");
  }
  if (!registry || typeof registry.list !== "function") {
    throw new TypeError("A connector registry is required.");
  }
  if (!connectorManager || typeof connectorManager.invoke !== "function") {
    throw new TypeError("A connector manager is required.");
  }
  if (typeof principalId !== "string" || !principalId.trim()) {
    throw new TypeError("A valid principal id is required.");
  }

  const registered = [];
  const names = new Set();

  for (const manifest of registry.list()) {
    for (const [operation, definition] of Object.entries(manifest.operations)) {
      const name = `${manifest.id}.${operation}`;
      if (names.has(name)) throw new Error(`Duplicate MCP tool name: ${name}`);
      names.add(name);

      const description = [
        definition.description || `${manifest.name}: ${operation}`,
        `Access level: ${definition.access}.`,
        "Calls are always checked by the connector permission and approval policies."
      ].join(" ");

      server.registerTool(name, {
        title: `${manifest.name} — ${operation}`,
        description,
        inputSchema: jsonSchemaToZod(definition.inputSchema),
        annotations: {
          readOnlyHint: definition.access === "read",
          destructiveHint: definition.access === "admin",
          idempotentHint: definition.idempotent === true,
          openWorldHint: true
        }
      }, async (input, extra = {}) => {
        try {
          const result = await connectorManager.invoke(
            manifest.id,
            operation,
            input,
            { principalId, signal: extra.signal }
          );

          const hasMcpContent = isObject(result) && Array.isArray(result.content);
          const response = {
            content: hasMcpContent
              ? result.content
              : [{ type: "text", text: formatResult(result) }]
          };

          if (isObject(result) && Object.hasOwn(result, "isError") && result.isError === true) {
            response.isError = true;
          }
          if (isObject(result) && isObject(result.structuredContent)) {
            response.structuredContent = result.structuredContent;
          } else if (isObject(result) && !hasMcpContent) {
            response.structuredContent = result;
          }
          return response;
        } catch (error) {
          // Let the MCP SDK observe request cancellation instead of converting
          // an aborted request into an ordinary tool-error response.
          if (extra.signal?.aborted || error?.name === "AbortError") throw error;
          return {
            content: [{ type: "text", text: error instanceof Error ? error.message : "Connector operation failed." }],
            isError: true
          };
        }
      });

      registered.push(name);
    }
  }

  return registered;
}
