import test from "node:test";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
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
