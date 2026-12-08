import test from "node:test";
import assert from "node:assert/strict";
import {
  ConnectorRegistry,
  ConnectorDiscovery,
  PermissionPolicy,
  ConnectorManager,
  McpStdioConnectorProvider,
  HttpApiConnectorProvider
} from "../src/index.js";

function fakeTransportManager({ metadataByChannel = new Map() } = {}) {
  const calls = [];
  let next = 0;
  return {
    calls,
    async connect(transportId, config) {
      const channelId = `channel-${++next}`;
      calls.push(["connect", transportId, config, channelId]);
      return { channelId };
    },
    async describe(channelId) {
      calls.push(["describe", channelId]);
      return metadataByChannel.get(channelId) ?? { tools: [] };
    },
    async invoke(channelId, request) {
      calls.push(["invoke", channelId, request]);
      return { ok: true };
    },
    async close(channelId) {
      calls.push(["close", channelId]);
      return true;
    }
  };
}

test("MCP provider discovers tools and defaults unknown access hints to write", async () => {
  const transportManager = fakeTransportManager({
    metadataByChannel: new Map([["channel-1", {
      tools: [
        {
          name: "getStatus",
          description: "Read current status",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
          annotations: { readOnlyHint: true }
        },
        {
          name: "changeStatus",
          inputSchema: { type: "object", properties: {}, additionalProperties: false }
        }
      ]
    }]])
  });
  const provider = new McpStdioConnectorProvider({
    transportManager,
    servers: [{
      id: "sample.mcp",
      name: "Sample MCP",
      version: "1.0.0",
      config: { command: "node", args: ["/opt/sample/server.js"], cwd: "/opt/sample" }
    }]
  });
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  discovery.registerProvider("mcp.local", provider);

  const result = await discovery.discover("mcp.local");
  assert.deepEqual(result.registered[0].operations.getStatus.access, "read");
  assert.deepEqual(result.registered[0].operations.changeStatus.access, "write");

  let invoked;
  const handler = registry.getHandler("sample.mcp", "getStatus");
  await handler({ scope: "all" }, {
    invokeTransport: async (channelId, request) => {
      invoked = { channelId, request };
      return { content: [{ type: "text", text: "ok" }] };
    }
  });
  assert.deepEqual(invoked, {
    channelId: "channel-1",
    request: { toolName: "getStatus", arguments: { scope: "all" } }
  });
  assert.equal(transportManager.calls[0][0], "connect");
  await provider.close();
  assert.ok(transportManager.calls.some(call => call[0] === "close"));
});


test("MCP provider applies explicit per-server access overrides for servers without annotations", async () => {
  const transportManager = fakeTransportManager({
    metadataByChannel: new Map([["channel-1", {
      tools: [
        { name: "listItems", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
        { name: "updateItem", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
        { name: "removeItem", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { destructiveHint: true } }
      ]
    }]])
  });
  const provider = new McpStdioConnectorProvider({
    transportManager,
    servers: [{
      id: "overrides.mcp",
      name: "Overrides MCP",
      version: "1.0.0",
      config: { command: "node", args: ["/opt/overrides/server.js"], cwd: "/opt/overrides" },
      accessOverrides: { listItems: "read", updateItem: "write" }
    }]
  });
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  discovery.registerProvider("mcp.overrides", provider);
  const result = await discovery.discover("mcp.overrides");
  assert.equal(result.registered[0].operations.listItems.access, "read");
  assert.equal(result.registered[0].operations.updateItem.access, "write");
  assert.equal(result.registered[0].operations.removeItem.access, "admin");
  await provider.close();
});

test("MCP provider rejects invalid or unknown per-server access overrides", async () => {
  const transportManager = fakeTransportManager();
  const base = {
    id: "invalid.overrides",
    name: "Invalid Overrides",
    version: "1.0.0",
    config: { command: "node", args: ["/opt/invalid/server.js"], cwd: "/opt/invalid" }
  };
  assert.throws(() => new McpStdioConnectorProvider({
    transportManager,
    servers: [{ ...base, accessOverrides: { readItems: "superuser" } }]
  }), /Each MCP server needs/);

  const provider = new McpStdioConnectorProvider({
    transportManager: fakeTransportManager({
      metadataByChannel: new Map([["channel-1", {
        tools: [{ name: "knownTool", inputSchema: { type: "object" } }]
      }]])
    }),
    servers: [{ ...base, accessOverrides: { unknownTool: "read" } }]
  });
  await assert.rejects(provider.discover(), /access override for an unknown tool/);
});

test("MCP provider rejects malformed tool names and closes channels after discovery failure", async () => {
  const transportManager = fakeTransportManager({
    metadataByChannel: new Map([["channel-1", {
      tools: [{ name: "Bad Tool", inputSchema: { type: "object" } }]
    }]])
  });
  const provider = new McpStdioConnectorProvider({
    transportManager,
    servers: [{
      id: "bad.mcp",
      name: "Bad MCP",
      version: "1.0.0",
      config: { command: "node", args: ["/opt/bad/server.js"], cwd: "/opt/bad" }
    }]
  });
  await assert.rejects(provider.discover(), /invalid or duplicate tool/);
  assert.ok(transportManager.calls.some(call => call[0] === "close"));
});

test("HTTP API provider builds safe path and query parameters through the connector context", async () => {
  const transportManager = fakeTransportManager();
  const provider = new HttpApiConnectorProvider({
    transportManager,
    apis: [{
      id: "catalog.api",
      name: "Catalog API",
      version: "1.0.0",
      config: { baseUrl: "https://api.example.test" },
      operations: [{
        name: "getItem",
        method: "GET",
        path: "/items/{itemId}",
        pathParams: ["itemId"],
        queryParams: ["limit", "cursor"],
        inputSchema: {
          type: "object",
          properties: {
            itemId: { type: "string" },
            limit: { type: "integer" },
            cursor: { type: "string" }
          },
          required: ["itemId"],
          additionalProperties: false
        }
      }]
    }]
  });
  const [descriptor] = await provider.discover();
  assert.deepEqual(descriptor, { id: "catalog.api", name: "Catalog API", version: "1.0.0" });
  const definition = await provider.load("catalog.api");
  assert.equal(definition.manifest.operations.getItem.access, "read");

  let invoked;
  await definition.handlers.getItem(
    { itemId: "a/b", limit: 10, cursor: "next page" },
    { invokeTransport: async (channelId, request) => {
      invoked = { channelId, request };
      return { items: [] };
    } }
  );
  assert.deepEqual(invoked, {
    channelId: "channel-1",
    request: { method: "GET", path: "/items/a%2Fb?limit=10&cursor=next+page" }
  });
  await provider.close();
});

test("HTTP API provider rejects mutating methods and undeclared path parameters", () => {
  const transportManager = fakeTransportManager();
  assert.throws(() => new HttpApiConnectorProvider({
    transportManager,
    apis: [{
      id: "unsafe.api",
      name: "Unsafe API",
      version: "1",
      config: { baseUrl: "https://api.example.test" },
      operations: [{ name: "deleteItem", method: "TRACE", path: "/items/{id}", pathParams: ["id"] }]
    }]
  }), /supported methods/);

  assert.throws(() => new HttpApiConnectorProvider({
    transportManager,
    apis: [{
      id: "badpath.api",
      name: "Bad Path API",
      version: "1",
      config: { baseUrl: "https://api.example.test" },
      operations: [{ name: "getItem", method: "GET", path: "/items/{id}" }]
    }]
  }), /undeclared path parameter/);
});

test("provider classes retain their instance method receiver in ConnectorDiscovery", async () => {
  class ClassProvider {
    constructor() { this.calls = 0; }
    async discover() {
      this.calls += 1;
      return [{ id: "class.api", name: "Class API", version: "1.0.0" }];
    }
    async load() {
      return {
        manifest: {
          id: "class.api",
          name: "Class API",
          version: "1.0.0",
          operations: { ping: { access: "read" } }
        },
        handlers: { ping: async () => ({ pong: true }) }
      };
    }
  }
  const provider = new ClassProvider();
  const discovery = new ConnectorDiscovery({ registry: new ConnectorRegistry() });
  discovery.registerProvider("class.provider", provider);
  const result = await discovery.discover("class.provider");
  assert.equal(provider.calls, 1);
  assert.equal(result.registered.length, 1);
});

test("discovered MCP operations remain behind permission grants and per-call approval", async () => {
  const transportManager = fakeTransportManager({
    metadataByChannel: new Map([["channel-1", {
      tools: [
        { name: "readData", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
        { name: "writeData", inputSchema: { type: "object", properties: {}, additionalProperties: false } }
      ]
    }]])
  });
  const provider = new McpStdioConnectorProvider({
    transportManager,
    servers: [{
      id: "policy.mcp",
      name: "Policy MCP",
      version: "1.0.0",
      config: { command: "node", args: ["/opt/policy/server.js"], cwd: "/opt/policy" }
    }]
  });
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  discovery.registerProvider("mcp.policy", provider);
  await discovery.discover("mcp.policy");

  const policy = new PermissionPolicy();
  let approvals = 0;
  const manager = new ConnectorManager({
    registry,
    policy,
    transportManager,
    requestApproval: async () => { approvals += 1; return false; }
  });
  const principalId = "user:provider-test";

  await assert.rejects(manager.invoke("policy.mcp", "readData", {}, { principalId }), /Permission denied/);
  policy.grant({ principalId, connectorId: "policy.mcp", operations: ["readData", "writeData"] });

  const result = await manager.invoke("policy.mcp", "readData", {}, { principalId });
  assert.deepEqual(result, { ok: true });
  await assert.rejects(manager.invoke("policy.mcp", "writeData", {}, { principalId }), /Approval required/);
  assert.equal(approvals, 1);
  assert.equal(transportManager.calls.filter(call => call[0] === "invoke").length, 1);
  await provider.close();
});


test("HTTP API provider classifies mutations and routes JSON bodies through approval context", async () => {
  const transportManager = fakeTransportManager();
  const provider = new HttpApiConnectorProvider({
    transportManager,
    apis: [{
      id: "content.api",
      name: "Content API",
      version: "1.0.0",
      config: { baseUrl: "https://api.example.test" },
      operations: [
        {
          name: "createItem",
          method: "POST",
          path: "/items",
          bodyParam: "payload",
          inputSchema: {
            type: "object",
            properties: {
              payload: {
                type: "object",
                properties: { title: { type: "string" } },
                required: ["title"],
                additionalProperties: false
              }
            },
            required: ["payload"],
            additionalProperties: false
          }
        },
        {
          name: "deleteItem",
          method: "DELETE",
          path: "/items/{itemId}",
          pathParams: ["itemId"],
          inputSchema: {
            type: "object",
            properties: { itemId: { type: "string" } },
            required: ["itemId"],
            additionalProperties: false
          }
        }
      ]
    }]
  });
  const registry = new ConnectorRegistry();
  const discovery = new ConnectorDiscovery({ registry });
  discovery.registerProvider("http.api", provider);
  await discovery.discover("http.api");

  assert.equal(registry.get("content.api").operations.createItem.access, "write");
  assert.equal(registry.get("content.api").operations.deleteItem.access, "admin");

  const policy = new PermissionPolicy();
  let approvals = 0;
  let sent;
  const manager = new ConnectorManager({
    registry,
    policy,
    transportManager: {
      invoke: async (channelId, request) => {
        sent = { channelId, request };
        return { accepted: true };
      }
    },
    requestApproval: async request => {
      approvals += 1;
      return request.access === "write";
    }
  });
  const principalId = "user:http-write-test";
  policy.grant({
    principalId,
    connectorId: "content.api",
    operations: ["createItem", "deleteItem"]
  });

  assert.deepEqual(await manager.invoke("content.api", "createItem", {
    payload: { title: "Approved item" }
  }, { principalId }), { accepted: true });
  assert.deepEqual(sent, {
    channelId: "channel-1",
    request: {
      method: "POST",
      path: "/items",
      body: { title: "Approved item" }
    }
  });
  await assert.rejects(manager.invoke("content.api", "deleteItem", {
    itemId: "item-1"
  }, { principalId }), /Approval required/);
  assert.equal(approvals, 2);
  assert.equal(transportManager.calls.filter(call => call[0] === "invoke").length, 0);
  await provider.close();
});

test("HTTP API provider rejects unsafe write method/body parameter combinations", () => {
  const transportManager = fakeTransportManager();
  assert.throws(() => new HttpApiConnectorProvider({
    transportManager,
    apis: [{
      id: "badbody.api",
      name: "Bad Body API",
      version: "1.0.0",
      config: { baseUrl: "https://api.example.test" },
      operations: [{
        name: "getItem",
        method: "GET",
        path: "/items",
        bodyParam: "payload"
      }]
    }]
  }), /invalid bodyParam/);
});


test("HTTP API provider injects only a scoped Keystore bearer credential", async () => {
  const transportManager = fakeTransportManager();
  let credentialScope;
  let receivedRequest;
  let secretBytes;
  const credentialVault = {
    async withCredential(scope, callback) {
      credentialScope = scope;
      secretBytes = new TextEncoder().encode("test-token-123");
      try { return await callback(secretBytes); }
      finally { secretBytes.fill(0); }
    }
  };
  const provider = new HttpApiConnectorProvider({
    transportManager,
    credentialVault,
    apis: [{
      id: "secure.api",
      name: "Secure API",
      version: "1.0.0",
      config: {
        baseUrl: "https://api.example.test",
        auth: { type: "bearer", credentialReference: "http-api:secure.api" }
      },
      operations: [{
        name: "read_profile",
        method: "GET",
        path: "/profile",
        inputSchema: { type: "object", properties: {}, additionalProperties: false }
      }]
    }]
  });
  await provider.discover();
  const definition = await provider.load("secure.api");
  await definition.handlers.read_profile({}, {
    principalId: "user:default",
    invokeTransport: async (channelId, request) => {
      receivedRequest = { channelId, request };
      return { ok: true };
    }
  });
  assert.deepEqual(credentialScope, {
    reference: "http-api:secure.api",
    principalId: "user:default",
    connectorId: "secure.api"
  });
  assert.equal(receivedRequest.request.headers.Authorization, "Bearer test-token-123");
  assert.ok([...secretBytes].every(byte => byte === 0));
  await provider.close();
});

test("HTTP API provider rejects bearer auth without a credential vault or with a mismatched reference", () => {
  const transportManager = fakeTransportManager();
  const base = {
    id: "secure.api",
    name: "Secure API",
    version: "1.0.0",
    config: { baseUrl: "https://api.example.test", auth: {
      type: "bearer", credentialReference: "http-api:secure.api"
    }},
    operations: [{ name: "read_profile", method: "GET", path: "/profile" }]
  };
  assert.throws(() => new HttpApiConnectorProvider({ transportManager, apis: [base] }),
    /credential vault/);
  assert.throws(() => new HttpApiConnectorProvider({
    transportManager,
    credentialVault: { withCredential: async () => null },
    apis: [{ ...base, config: { ...base.config, auth: {
      type: "bearer", credentialReference: "http-api:other.api"
    }}}]
  }), /configuration is invalid/);
});
