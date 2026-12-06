import test from "node:test";
import assert from "node:assert/strict";
import { jsonSchemaToZod } from "../src/mcp/json-schema-to-zod.js";
import { registerConnectorTools } from "../src/mcp/register-connector-tools.js";
import { startHttpMcpServer } from "../src/mcp/http-server.js";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const manifest = {
  id: "sample-app",
  name: "Sample App",
  version: "1.0.0",
  operations: {
    read_status: {
      access: "read",
      description: "Read the current status.",
      inputSchema: {
        type: "object",
        properties: { detail: { type: "boolean" } },
        required: [],
        additionalProperties: false
      },
      outputSchema: { type: "object" }
    }
  }
};

test("JSON Schema input is converted with required, type and extra-property rules", () => {
  const schema = jsonSchemaToZod({
    type: "object",
    properties: {
      name: { type: "string", minLength: 2 },
      count: { type: "integer", minimum: 1, maximum: 4 }
    },
    required: ["name"],
    additionalProperties: false
  });

  assert.equal(schema.safeParse({ name: "Ali", count: 2 }).success, true);
  assert.equal(schema.safeParse({ name: "A", count: 2 }).success, false);
  assert.equal(schema.safeParse({ count: 2 }).success, false);
  assert.equal(schema.safeParse({ name: "Ali", extra: true }).success, false);
});

test("only declared connector operations are registered as MCP tools", async () => {
  const tools = new Map();
  const calls = [];
  const server = {
    registerTool(name, definition, handler) {
      tools.set(name, { definition, handler });
    }
  };
  const registry = { list: () => [manifest] };
  const connectorManager = {
    async invoke(...args) {
      calls.push(args);
      return { status: "ready" };
    }
  };

  const names = registerConnectorTools({
    server, registry, connectorManager, principalId: "user:ali"
  });

  assert.deepEqual(names, ["sample-app.read_status"]);
  assert.deepEqual([...tools.keys()], ["sample-app.read_status"]);
  const tool = tools.get("sample-app.read_status");
  assert.equal(tool.definition.annotations.readOnlyHint, true);
  const result = await tool.handler({ detail: true });
  assert.deepEqual(calls, [["sample-app", "read_status", { detail: true }, { principalId: "user:ali", signal: undefined }]]);
  assert.deepEqual(result.structuredContent, { status: "ready" });
});

test("connector policy failures are returned as MCP tool errors", async () => {
  const tools = new Map();
  registerConnectorTools({
    server: { registerTool: (name, definition, handler) => tools.set(name, handler) },
    registry: { list: () => [manifest] },
    connectorManager: { invoke: async () => { throw new Error("Permission denied"); } }
  });

  const result = await tools.get("sample-app.read_status")({ detail: false });
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "Permission denied");
});

test("nested MCP tool errors are forwarded without being converted to success", async () => {
  const tools = new Map();
  registerConnectorTools({
    server: { registerTool: (name, definition, handler) => tools.set(name, handler) },
    registry: { list: () => [manifest] },
    connectorManager: {
      invoke: async () => ({
        content: [{ type: "text", text: "QX operation failed" }],
        structuredContent: { code: "QX_FAILURE" },
        isError: true
      })
    }
  });

  const result = await tools.get("sample-app.read_status")({ detail: false });
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [{ type: "text", text: "QX operation failed" }]);
  assert.deepEqual(result.structuredContent, { code: "QX_FAILURE" });
});

test("HTTP MCP endpoint requires an explicit authenticated principal", async t => {
  const runtime = await startHttpMcpServer({
    registry: { list: () => [manifest] },
    connectorManager: { invoke: async () => ({ status: "ready" }) },
    authenticateRequest: async () => null,
    host: "127.0.0.1",
    port: 0,
    allowedHostnames: ["127.0.0.1"]
  });
  t.after(() => runtime.close());

  const address = runtime.address;
  const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(response.status, 401);
});

test("Streamable HTTP client can discover and invoke a permission-gated connector tool", async t => {
  const runtime = await startHttpMcpServer({
    registry: { list: () => [manifest] },
    connectorManager: {
      async invoke(connectorId, operation, input, context) {
        assert.equal(connectorId, "sample-app");
        assert.equal(operation, "read_status");
        assert.equal(context.principalId, "user:verified");
        return { status: "ready", detail: input.detail };
      }
    },
    authenticateRequest: async () => ({ principalId: "user:verified" }),
    host: "127.0.0.1",
    port: 0,
    allowedHostnames: ["127.0.0.1"]
  });
  t.after(() => runtime.close());

  const client = new Client({ name: "ali-connector-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${runtime.address.port}/mcp`)
  );
  t.after(() => client.close());

  await client.connect(transport);
  const listed = await client.listTools();
  assert.ok(listed.tools.some(tool => tool.name === "sample-app.read_status"));

  const result = await client.callTool({
    name: "sample-app.read_status",
    arguments: { detail: true }
  });
  assert.deepEqual(result.structuredContent, { status: "ready", detail: true });
  assert.notEqual(result.isError, true);
});


test("bearer token authentication binds an unexpired token to its principal", async () => {
  const { createBearerToken, createBearerTokenAuthenticator } = await import("../src/mcp/http-server.js");
  const tokenRecord = createBearerToken({
    principalId: "user:owner",
    expiresAt: Math.floor(Date.now() / 1000) + 300
  });
  const authenticate = createBearerTokenAuthenticator({ tokens: [tokenRecord] });
  const identity = await authenticate({
    headers: { authorization: `Bearer ${tokenRecord.token}` }
  });
  assert.deepEqual(identity, { principalId: "user:owner" });
});

test("bearer token authentication rejects missing, malformed, wrong and expired tokens", async () => {
  const { createBearerToken, createBearerTokenAuthenticator } = await import("../src/mcp/http-server.js");
  const tokenRecord = createBearerToken({
    principalId: "user:owner",
    expiresAt: Math.floor(Date.now() / 1000) + 300
  });
  const authenticate = createBearerTokenAuthenticator({ tokens: [tokenRecord] });
  assert.equal(await authenticate({ headers: {} }), null);
  assert.equal(await authenticate({ headers: { authorization: "Basic abc" } }), null);
  assert.equal(await authenticate({ headers: { authorization: "Bearer not-a-token" } }), null);
  assert.equal(await authenticate({ headers: { authorization: `Bearer ${"A".repeat(43)}` } }), null);

  const expired = {
    ...tokenRecord,
    principalId: "user:expired",
    expiresAt: Math.floor(Date.now() / 1000) - 1
  };
  const expiredAuthenticator = createBearerTokenAuthenticator({ tokens: [expired] });
  assert.equal(await expiredAuthenticator({
    headers: { authorization: `Bearer ${expired.token}` }
  }), null);
});

test("bearer token configuration rejects weak, duplicate and invalid records", async () => {
  const { createBearerToken, createBearerTokenAuthenticator } = await import("../src/mcp/http-server.js");
  assert.throws(() => createBearerTokenAuthenticator({ tokens: [] }), /token records/);
  assert.throws(() => createBearerTokenAuthenticator({ tokens: [{ token: "weak", principalId: "user:owner", expiresAt: 9999999999 }] }), /generated token/);
  const record = createBearerToken({
    principalId: "user:owner",
    expiresAt: Math.floor(Date.now() / 1000) + 300
  });
  assert.throws(() => createBearerTokenAuthenticator({ tokens: [record, record] }), /Duplicate/);
  assert.throws(() => createBearerToken({
    principalId: "user:owner",
    expiresAt: Math.floor(Date.now() / 1000) + 31 * 24 * 60 * 60
  }), /30 days/);
});


test("MCP tool handler forwards the SDK cancellation signal to ConnectorManager", async () => {
  const tools = new Map();
  const controller = new AbortController();
  let receivedContext;
  registerConnectorTools({
    server: { registerTool: (name, definition, handler) => tools.set(name, handler) },
    registry: { list: () => [manifest] },
    connectorManager: {
      invoke: async (_connectorId, _operation, _input, context) => {
        receivedContext = context;
        return { status: "ready" };
      }
    },
    principalId: "user:signal"
  });
  await tools.get("sample-app.read_status")({ detail: true }, { signal: controller.signal });
  assert.equal(receivedContext.principalId, "user:signal");
  assert.equal(receivedContext.signal, controller.signal);
});

test("MCP tool handler propagates request cancellation instead of returning a tool error", async () => {
  const tools = new Map();
  const controller = new AbortController();
  controller.abort();
  registerConnectorTools({
    server: { registerTool: (name, definition, handler) => tools.set(name, handler) },
    registry: { list: () => [manifest] },
    connectorManager: {
      invoke: async (_connectorId, _operation, _input, context) => {
        assert.equal(context.signal, controller.signal);
        const error = new Error("cancelled");
        error.name = "AbortError";
        throw error;
      }
    }
  });

  await assert.rejects(
    tools.get("sample-app.read_status")({ detail: true }, { signal: controller.signal }),
    error => error.name === "AbortError"
  );
});
