import { assertValidSchema } from "../core/schema-validator.js";

const SAFE_QX_TOOLS = new Set([
  "qx_environment_list",
  "qx_project_list",
  "qx_project_select",
  "qx_project_manifest_validate",
  "qx_project_diagnose",
  "qx_repair_propose",
  "qx_workspace_project_list",
  "qx_workspace_entries",
  "qx_workspace_read",
  "qx_workspace_analyze"
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function createAliQxConnector({ channelId, tools } = {}) {
  if (typeof channelId !== "string" || !channelId.trim()) {
    throw new TypeError("A connected ALI-QX MCP channel id is required.");
  }
  if (!Array.isArray(tools)) {
    throw new TypeError("The ALI-QX MCP tool list is required.");
  }

  const operations = {};
  const handlers = {};
  const exposedTools = [];
  const skippedTools = [];

  for (const tool of tools) {
    if (!isPlainObject(tool) || typeof tool.name !== "string") {
      skippedTools.push("invalid-tool-definition");
      continue;
    }
    if (!SAFE_QX_TOOLS.has(tool.name)) {
      skippedTools.push(tool.name);
      continue;
    }

    try {
      assertValidSchema(tool.inputSchema, `ALI-QX.${tool.name}.inputSchema`);
    } catch {
      skippedTools.push(tool.name);
      continue;
    }
    if (!isPlainObject(tool.inputSchema) || tool.inputSchema.type !== "object") {
      skippedTools.push(tool.name);
      continue;
    }

    operations[tool.name] = {
      access: "read",
      approval: "never",
      description: tool.description || `Read-only ALI-QX operation: ${tool.name}`,
      inputSchema: structuredClone(tool.inputSchema),
      outputSchema: { type: "object" }
    };

    handlers[tool.name] = async (input, context) => {
      if (typeof context?.invokeTransport !== "function") {
        throw new Error("ALI-QX calls must pass through the connector transport manager.");
      }
      return context.invokeTransport(channelId, {
        toolName: tool.name,
        arguments: input
      });
    };

    exposedTools.push(tool.name);
  }

  if (exposedTools.length === 0) {
    throw new Error("The connected ALI-QX MCP server exposes no supported read-only tools.");
  }

  return Object.freeze({
    manifest: Object.freeze({
      id: "ali-qx",
      name: "ALI-QX",
      version: "1.0.0",
      operations
    }),
    handlers: Object.freeze(handlers),
    exposedTools: Object.freeze(exposedTools),
    skippedTools: Object.freeze(skippedTools)
  });
}
