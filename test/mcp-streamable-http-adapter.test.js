import test from "node:test";
import assert from "node:assert/strict";
import {
  McpStreamableHttpTransportAdapter,
  McpStreamableHttpConnectorProvider,
  TransportRegistry,
  TransportManager,
  createMcpStreamableHttpRuntime
} from "../src/index.js";

const endpoint = "https://mcp.example.test/mcp";

function fakeMcpFetch(calls = [], { readOnlyHint = true } = {}) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    assert.equal(init.redirect, "error");
    const message = JSON.parse(init.body);
    if (message.method === "server/discover") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32601, message: "Method not found" }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "initialize") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "remote-test-server", version: "1.0.0" }
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    if (message.method === "tools/list") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          tools: [{
            name: "echo",
            description: "Echo input",
            inputSchema: {
              type: "object",
              properties: { value: { type: "string" } },
              required: ["value"],
              additionalProperties: false
            },
            annotations: { readOnlyHint }
          }]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (message.method === "tools/call") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          content: [{ type: "text", text: message.params.arguments.value }],
          structuredContent: { echoed: message.params.arguments.value },
          isError: false
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`Unexpected MCP method: ${message.method}`);
  };
}

test("MCP Streamable HTTP adapter accepts only allowlisted HTTPS endpoints", () => {
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"]
  });
  assert.equal(adapter.validateConfig({ url: endpoint }), true);
  assert.equal(adapter.validateConfig({ url: "http://mcp.example.test/mcp" }), false);
  assert.equal(adapter.validateConfig({ url: "https://other.example.test/mcp" }), false);
  assert.equal(adapter.validateConfig({ url: "https://user:pass@mcp.example.test/mcp" }), false);
  assert.equal(adapter.validateConfig({ url: "https://mcp.example.test:8443/mcp" }), false);
  assert.equal(adapter.validateConfig({ url: "https://mcp.example.test/mcp?token=x" }), false);
  assert.equal(adapter.validateConfig({ url: endpoint, headers: { authorization: "Bearer x" } }), false);
});

test("MCP Streamable HTTP adapter attaches scoped Bearer credentials only to its approved HTTPS origin", async () => {
  const calls = [];
  const credentialScopes = [];
  const credentialVault = {
    async withCredential(scope, callback) {
      credentialScopes.push(scope);
      return callback(new TextEncoder().encode("test-token-123"));
    }
  };
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    credentialVault,
    fetchImpl: fakeMcpFetch(calls)
  });
  const channel = await adapter.connect({
    url: endpoint,
    auth: { type: "bearer", credentialReference: "mcp-http:docs.mcp" }
  });
  try {
    assert.ok(calls.length > 0);
    assert.ok(calls.every(call => new Headers(call.init.headers).get("authorization") === "Bearer test-token-123"));
    assert.ok(credentialScopes.every(scope =>
      scope.reference === "mcp-http:docs.mcp" &&
      scope.principalId === "user:default" &&
      scope.connectorId === "docs.mcp"
    ));
  } finally {
    await adapter.close(channel);
  }
});

test("MCP Streamable HTTP adapter rejects bearer configuration without a secure vault", () => {
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"]
  });
  assert.equal(adapter.validateConfig({
    url: endpoint,
    auth: { type: "bearer", credentialReference: "mcp-http:docs.mcp" }
  }), false);
  assert.equal(adapter.validateConfig({
    url: endpoint,
    auth: { type: "bearer", credentialReference: "mcp-http:other-id" }
  }), false);
});

test("MCP Streamable HTTP client negotiates, discovers and invokes tools", async () => {
  const calls = [];
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    fetchImpl: fakeMcpFetch(calls)
  });
  const channel = await adapter.connect({ url: endpoint });
  try {
    assert.equal(channel.serverInfo.name, "remote-test-server");
    const jsonRpcPosts = calls.filter(call =>
      call.init.body !== undefined && call.init.body !== null
    );
    assert.ok(jsonRpcPosts.length > 0, "the MCP client must send JSON-RPC POST requests");
    assert.ok(jsonRpcPosts.every(call =>
      new Headers(call.init.headers).get("content-type") === "application/json"
    ), "every MCP JSON-RPC POST must declare application/json");
    const metadata = adapter.describe(channel);
    assert.deepEqual(metadata.tools.map(tool => tool.name), ["echo"]);
    assert.equal(metadata.tools[0].annotations.readOnlyHint, true);
    const result = await adapter.invoke(channel, {
      toolName: "echo",
      arguments: { value: "hello" }
    });
    assert.deepEqual(result.structuredContent, { echoed: "hello" });
    assert.deepEqual(await adapter.health(channel), { connected: true, toolCount: 1 });
    assert.ok(calls.some(call => JSON.parse(call.init.body).method === "server/discover"));
    assert.ok(calls.every(call => new URL(call.url).origin === "https://mcp.example.test"));
  } finally {
    await adapter.close(channel);
  }
});

test("MCP Streamable HTTP adapter rejects undeclared tools and malformed requests", async () => {
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    fetchImpl: fakeMcpFetch()
  });
  const channel = await adapter.connect({ url: endpoint });
  try {
    await assert.rejects(
      adapter.invoke(channel, { toolName: "not_declared", arguments: {} }),
      /not declared/
    );
    await assert.rejects(adapter.invoke(channel, { toolName: "echo", arguments: [] }), /JSON arguments/);
  } finally {
    await adapter.close(channel);
  }
});

test("MCP Streamable HTTP response guard rejects oversized messages", async () => {
  let calls = 0;
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    maxMessageBytes: 1024,
    fetchImpl: async () => {
      calls += 1;
      return new Response("x".repeat(2048), {
        status: 200,
        headers: { "content-type": "application/json", "content-length": "2048" }
      });
    }
  });
  await assert.rejects(
    adapter.connect({ url: endpoint }),
    /message-size limit/
  );
  assert.equal(calls, 1);
});

test("remote MCP provider reuses connector discovery with an explicit transport", async () => {
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    fetchImpl: fakeMcpFetch()
  });
  const registry = new TransportRegistry();
  registry.register("mcp.streamable-http", adapter);
  const transportManager = new TransportManager({ registry });
  const provider = new McpStreamableHttpConnectorProvider({
    transportManager,
    servers: [{
      id: "remote.docs",
      name: "Remote Docs",
      version: "1.0.0",
      config: { url: endpoint }
    }]
  });
  try {
    assert.deepEqual(await provider.discover(), [{
      id: "remote.docs",
      name: "Remote Docs",
      version: "1.0.0"
    }]);
    const definition = await provider.load("remote.docs");
    assert.equal(definition.manifest.operations.echo.access, "read");
    assert.equal(typeof definition.handlers.echo, "function");
  } finally {
    await provider.close();
  }
});


test("runtime factory wires transport, provider, discovery, registry and invocation", async () => {
  const calls = [];
  const runtime = createMcpStreamableHttpRuntime({
    allowedHosts: ["mcp.example.test"],
    servers: [{
      id: "remote.docs",
      name: "Remote Docs",
      version: "1.0.0",
      config: { url: endpoint }
    }],
    fetchImpl: fakeMcpFetch(calls)
  });

  try {
    assert.deepEqual(runtime.transportRegistry.list(), ["mcp.streamable-http"]);
    assert.deepEqual(runtime.discovery.listProviders(), ["mcp.streamable-http"]);
    assert.equal(runtime.connectorRegistry.list().length, 0);

    const discovered = await runtime.discover();
    assert.equal(discovered.discovered, 1);
    assert.deepEqual(runtime.connectorRegistry.list().map(item => item.id), ["remote.docs"]);

    runtime.policy.grant({
      principalId: "user:test",
      connectorId: "remote.docs",
      operations: ["echo"]
    });
    const result = await runtime.connectorManager.invoke(
      "remote.docs",
      "echo",
      { value: "runtime-ok" },
      { principalId: "user:test" }
    );
    assert.deepEqual(result.structuredContent, { echoed: "runtime-ok" });
    assert.ok(calls.some(call => typeof call.init.body === "string" && JSON.parse(call.init.body).method === "tools/call"));
  } finally {
    await runtime.close();
  }
});

test("runtime keeps remote write tools behind explicit grants and per-call approval", async () => {
  const calls = [];
  let approvals = 0;
  const runtime = createMcpStreamableHttpRuntime({
    allowedHosts: ["mcp.example.test"],
    servers: [{
      id: "remote.docs",
      name: "Remote Docs",
      version: "1.0.0",
      config: { url: endpoint }
    }],
    requestApproval: async () => { approvals += 1; return false; },
    fetchImpl: fakeMcpFetch(calls, { readOnlyHint: false })
  });

  try {
    await runtime.discover();
    const toolsCallsBefore = calls.filter(call => typeof call.init.body === "string" &&
      JSON.parse(call.init.body).method === "tools/call"
    ).length;

    await assert.rejects(
      runtime.connectorManager.invoke("remote.docs", "echo", { value: "blocked" }, {
        principalId: "user:test"
      }),
      /Permission denied/
    );
    assert.equal(approvals, 0);

    runtime.policy.grant({
      principalId: "user:test",
      connectorId: "remote.docs",
      operations: ["echo"]
    });
    await assert.rejects(
      runtime.connectorManager.invoke("remote.docs", "echo", { value: "blocked" }, {
        principalId: "user:test"
      }),
      /Approval required/
    );
    assert.equal(approvals, 1);
    assert.equal(
      calls.filter(call => typeof call.init.body === "string" && JSON.parse(call.init.body).method === "tools/call").length,
      toolsCallsBefore
    );
  } finally {
    await runtime.close();
  }
});


test("MCP Streamable HTTP tool calls propagate caller cancellation to fetch", async () => {
  let receivedSignal;
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    fetchImpl: async (url, init = {}) => {
      const method = JSON.parse(init.body).method;
      if (method === "tools/call") {
        receivedSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          }, { once: true });
        });
      }
      return fakeMcpFetch()(url, init);
    }
  });
  const channel = await adapter.connect({ url: endpoint });
  const controller = new AbortController();
  const pending = adapter.invoke(channel, {
    toolName: "echo",
    arguments: { value: "cancel-me" }
  }, { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(receivedSignal);
  controller.abort();
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "MCP_HTTP_CANCELLED"
  );
  await adapter.close(channel);
});


test("removes caller abort listeners after an MCP HTTP call without AbortSignal.any", async () => {
  const originalAny = AbortSignal.any;
  const originalAdd = AbortSignal.prototype.addEventListener;
  const originalRemove = AbortSignal.prototype.removeEventListener;
  const controller = new AbortController();
  let added = 0;
  let removed = 0;
  try {
    AbortSignal.any = undefined;
    AbortSignal.prototype.addEventListener = function(type, listener, options) {
      if (this === controller.signal && type === "abort") added += 1;
      return originalAdd.call(this, type, listener, options);
    };
    AbortSignal.prototype.removeEventListener = function(type, listener, options) {
      if (this === controller.signal && type === "abort") removed += 1;
      return originalRemove.call(this, type, listener, options);
    };
    const adapter = new McpStreamableHttpTransportAdapter({
      allowedHosts: ["mcp.example.test"],
      fetchImpl: fakeMcpFetch()
    });
    const channel = await adapter.connect({ url: endpoint });
    await adapter.invoke(channel, { toolName: "echo", arguments: { value: "cleanup" } }, {
      signal: controller.signal
    });
    assert.ok(added >= 1);
    assert.equal(removed, added);
    await adapter.close(channel);
  } finally {
    AbortSignal.any = originalAny;
    AbortSignal.prototype.addEventListener = originalAdd;
    AbortSignal.prototype.removeEventListener = originalRemove;
  }
});


test("default MCP HTTPS transport rejects private DNS answers before opening a socket", async () => {
  let socketAttempts = 0;
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    lookupImpl: async () => [
      { address: "1.1.1.1", family: 4 },
      { address: "10.0.0.8", family: 4 }
    ],
    requestImpl: () => {
      socketAttempts += 1;
      throw new Error("socket must not be opened for mixed public/private DNS answers");
    }
  });

  await assert.rejects(adapter.connect({ url: endpoint }));
  // The MCP SDK intentionally wraps low-level network errors. The security
  // assertion is that DNS validation fails before the socket factory is called.
  assert.equal(socketAttempts, 0);
});

test("default MCP HTTPS transport pins the validated DNS address and keeps TLS hostname", async () => {
  let socketOptions;
  const adapter = new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.test"],
    lookupImpl: async () => [{ address: "1.1.1.1", family: 4 }],
    requestImpl: (_url, options) => {
      socketOptions = options;
      throw new Error("stop after verifying pinned socket options");
    }
  });

  await assert.rejects(
    adapter.connect({ url: endpoint }),
    /MCP HTTP request failed/
  );
  assert.equal(socketOptions.servername, "mcp.example.test");
  assert.equal(socketOptions.rejectUnauthorized, true);
  assert.equal(typeof socketOptions.lookup, "function");
  socketOptions.lookup("mcp.example.test", { all: true }, (error, records) => {
    assert.ifError(error);
    assert.deepEqual(records, [{ address: "1.1.1.1", family: 4 }]);
  });
});
