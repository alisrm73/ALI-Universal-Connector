import test from "node:test";
import { request as httpRequest } from "node:http";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startHttpMcpServer } from "../src/mcp/http-server.js";
import { createPasswordHash } from "../src/auth/single-user-password-auth.js";
import { startRenderMcpServer } from "../src/host/render-server.js";

function testEnvironment() {
  return {
    PORT: "0",
    RENDER_EXTERNAL_HOSTNAME: "127.0.0.1",
    MCP_PRINCIPAL_ID: "owner:test",
    MCP_BEARER_TOKEN: "A".repeat(43),
    MCP_TOKEN_EXPIRES_AT: String(Math.floor(Date.now() / 1000) + 600)
  };
}

test("Render MCP host requires explicit deployment and bearer-token configuration", async () => {
  await assert.rejects(
    startRenderMcpServer({ env: {} }),
    /RENDER_EXTERNAL_HOSTNAME/
  );
});

test("Render MCP host exposes only the granted read-only GitHub tool behind bearer auth", async t => {
  const app = await startRenderMcpServer({
    env: testEnvironment(),
    listenHost: "127.0.0.1"
  });
  t.after(() => app.close());

  const endpoint = `http://127.0.0.1:${app.address.port}/mcp`;
  const unauthenticated = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(unauthenticated.status, 401);

  const client = new Client({ name: "render-host-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: {
      headers: { authorization: `Bearer ${testEnvironment().MCP_BEARER_TOKEN}` }
    }
  });
  t.after(() => client.close());

  await client.connect(transport);
  const listed = await client.listTools();
  assert.deepEqual(
    listed.tools.map(tool => tool.name),
    ["github.public-api.getRepository"]
  );
  assert.equal(listed.tools[0].annotations?.readOnlyHint, true);
});


test("Render MCP host discovers multiple explicitly configured HTTPS JSON APIs", async t => {
  const env = {
    ...testEnvironment(),
    MCP_HTTP_APIS: JSON.stringify([
      {
        id: "service-one",
        name: "Service One",
        version: "1.0.0",
        config: { baseUrl: "https://api.one.example" },
        operations: [{
          name: "listItems",
          method: "GET",
          path: "/v1/items",
          inputSchema: { type: "object", additionalProperties: false }
        }]
      },
      {
        id: "service-two",
        name: "Service Two",
        version: "1.0.0",
        config: { baseUrl: "https://api.two.example" },
        operations: [{
          name: "getStatus",
          method: "GET",
          path: "/v1/status",
          inputSchema: { type: "object", additionalProperties: false }
        }]
      }
    ]),
    MCP_HTTP_ALLOWED_HOSTS: "api.one.example,api.two.example"
  };
  const app = await startRenderMcpServer({ env, listenHost: "127.0.0.1" });
  t.after(() => app.close());

  const endpoint = `http://127.0.0.1:${app.address.port}/mcp`;
  const client = new Client({ name: "generic-render-host-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: {
      headers: { authorization: `Bearer ${env.MCP_BEARER_TOKEN}` }
    }
  });
  t.after(() => client.close());

  await client.connect(transport);
  const listed = await client.listTools();
  assert.deepEqual(
    listed.tools.map(tool => tool.name).sort(),
    ["service-one.listItems", "service-two.getStatus"]
  );
  assert.ok(listed.tools.every(tool => tool.annotations?.readOnlyHint === true));
});

test("Render MCP host requires an explicit hostname allowlist for custom APIs", async () => {
  const env = {
    ...testEnvironment(),
    MCP_HTTP_APIS: JSON.stringify([{
      id: "service-one",
      name: "Service One",
      version: "1.0.0",
      config: { baseUrl: "https://api.one.example" },
      operations: [{
        name: "listItems",
        method: "GET",
        path: "/v1/items",
        inputSchema: { type: "object", additionalProperties: false }
      }]
    }])
  };
  await assert.rejects(
    startRenderMcpServer({ env, listenHost: "127.0.0.1" }),
    /MCP_HTTP_ALLOWED_HOSTS/
  );
});

test("HTTP MCP server rejects oversized request bodies before authentication", async t => {
  const app = await startRenderMcpServer({
    env: testEnvironment(),
    listenHost: "127.0.0.1"
  });
  t.after(() => app.close());

  const response = await fetch(`http://127.0.0.1:${app.address.port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "x".repeat(1024 * 1024 + 1)
  });
  assert.equal(response.status, 413);
});

test("HTTP MCP server rejects chunked request bodies", async t => {
  const app = await startRenderMcpServer({
    env: testEnvironment(),
    listenHost: "127.0.0.1"
  });
  t.after(() => app.close());

  const response = await new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: "127.0.0.1",
      port: app.address.port,
      path: "/mcp",
      method: "POST",
      headers: { "content-type": "application/json" }
    }, res => {
      res.resume();
      res.once("end", () => resolve(res.statusCode));
    });
    req.once("error", reject);
    req.write("{}");
    req.end();
  });
  assert.equal(response, 411);
});

test("HTTP MCP server enforces the global per-minute request limit", async t => {
  const app = await startRenderMcpServer({
    env: testEnvironment(),
    listenHost: "127.0.0.1"
  });
  t.after(() => app.close());

  const endpoint = `http://127.0.0.1:${app.address.port}/mcp`;
  let lastStatus;
  for (let index = 0; index < 121; index += 1) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    lastStatus = response.status;
    await response.arrayBuffer();
  }
  assert.equal(lastStatus, 429);
});

test("HTTP MCP server bounds concurrent requests and configures HTTP timeouts", async t => {
  const pendingAuthentication = [];
  const app = await startHttpMcpServer({
    registry: { list: () => [] },
    connectorManager: {},
    authenticateRequest: () => new Promise(resolve => pendingAuthentication.push(resolve)),
    host: "127.0.0.1",
    port: 0,
    allowedHostnames: ["127.0.0.1"]
  });
  t.after(() => app.close());

  assert.equal(app.server.requestTimeout, 30_000);
  assert.equal(app.server.headersTimeout, 10_000);
  assert.equal(app.server.timeout, 30_000);
  assert.equal(app.server.keepAliveTimeout, 5_000);

  const timeoutHandler = app.server.listeners("timeout")[0];
  assert.equal(typeof timeoutHandler, "function");
  let socketDestroyed = false;
  timeoutHandler({ destroy: () => { socketDestroyed = true; } });
  assert.equal(socketDestroyed, true);

  const endpoint = `http://127.0.0.1:${app.address.port}/mcp`;
  const requests = Array.from({ length: 32 }, () => fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  }));

  while (pendingAuthentication.length < 32) {
    await new Promise(resolve => setImmediate(resolve));
  }

  const overflow = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(overflow.status, 503);

  for (const resolve of pendingAuthentication) resolve(null);
  const responses = await Promise.all(requests);
  assert.ok(responses.every(response => response.status === 401));
});


test("Render MCP host issues a bearer session after single-user email/password login", async t => {
  const env = {
    ...testEnvironment(),
    MCP_LOGIN_EMAIL: "alisrm73@gmail.com",
    MCP_LOGIN_PASSWORD_HASH: await createPasswordHash("Ab12Cd34")
  };
  const app = await startRenderMcpServer({ env, listenHost: "127.0.0.1" });
  t.after(() => app.close());

  const baseUrl = `http://127.0.0.1:${app.address.port}`;
  const rejected = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: env.MCP_LOGIN_EMAIL, password: "Wrong000" })
  });
  assert.equal(rejected.status, 401);
  assert.match(rejected.headers.get("cache-control") ?? "", /no-store/);

  const response = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: env.MCP_LOGIN_EMAIL, password: "Ab12Cd34" })
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const session = await response.json();
  assert.equal(session.token_type, "Bearer");
  assert.match(session.access_token, /^[A-Za-z0-9_-]{43}$/);

  const legacyTokenResponse = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.MCP_BEARER_TOKEN}`
    },
    body: "{}"
  });
  assert.equal(legacyTokenResponse.status, 401);

  const client = new Client({ name: "password-login-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: { authorization: `Bearer ${session.access_token}` }
    }
  });
  t.after(() => client.close());
  await client.connect(transport);
  const listed = await client.listTools();
  assert.deepEqual(
    listed.tools.map(tool => tool.name),
    ["github.public-api.getRepository"]
  );
});
