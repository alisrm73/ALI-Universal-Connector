import test from "node:test";
import assert from "node:assert/strict";
import {
  ApplicationDiscovery,
  DeclaredIntegrationInterfaceDiscoverySource
} from "../src/index.js";

function application(overrides = {}) {
  return {
    applicationId: "com.example.notes",
    name: "Notes",
    version: "2.0.0",
    platform: "android",
    interfaces: [
      {
        id: "notes-mcp",
        protocol: "mcp-streamable-http",
        verified: true,
        detail: "Host inspected the application's declared MCP endpoint metadata."
      },
      {
        id: "notes-http",
        protocol: "https-json",
        verified: false,
        detail: "An HTTP-like declaration exists but has not been verified."
      }
    ],
    ...overrides
  };
}

test("discovers verified declared integration protocols without connecting", async () => {
  let calls = 0;
  const source = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async () => { calls += 1; return [application()]; }
  });
  const discovery = new ApplicationDiscovery({
    sources: [{ id: "integration.host", source }]
  });

  const result = await discovery.discover();
  assert.equal(calls, 1);
  assert.equal(result.discovered, 1);
  const candidate = result.candidates[0];
  assert.equal(candidate.applicationId, "com.example.notes");
  assert.deepEqual(candidate.capabilities, [
    { protocol: "mcp-streamable-http", evidenceIndex: 0 }
  ]);
  assert.equal(candidate.evidence[1].observed, false);
  assert.deepEqual(result.errors, []);
  await discovery.close();
});

test("does not claim protocol support from unverified interface declarations", async () => {
  const source = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async () => [application({
      interfaces: [{ id: "unknown", protocol: "https-json", verified: false }]
    })]
  });
  const [candidate] = await source.discover();
  assert.deepEqual(candidate.capabilities, []);
  assert.match(candidate.requirements[0], /No supported integration protocol/);
});

test("accepts Android Messenger declarations with service identity but keeps unverified candidates unavailable", async () => {
  const source = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async () => [application({
      interfaces: [{
        id: "messenger",
        serverId: "android-0123456789abcdef",
        protocol: "android-messenger-mcp",
        serviceClass: "com.example.notes.McpService",
        verified: false
      }]
    })]
  });
  const [candidate] = await source.discover();
  assert.deepEqual(candidate.capabilities, []);
  assert.equal(candidate.evidence[0].observed, false);
  assert.equal(candidate.evidence[0].serviceClass, "com.example.notes.McpService");
  assert.equal(candidate.evidence[0].serverId, "android-0123456789abcdef");
});

test("rejects unsupported protocols, malformed interfaces, and duplicate identifiers", async () => {
  for (const invalid of [
    application({ interfaces: [{ id: "x", protocol: "shell", verified: true }] }),
    application({ interfaces: [{ id: "x", protocol: "mcp-stdio", verified: "yes" }] }),
    application({ interfaces: [
      { id: "same", protocol: "mcp-stdio", verified: true },
      { id: "same", protocol: "mcp-stdio", verified: true }
    ] }),
    application({ unexpected: true })
  ]) {
    const source = new DeclaredIntegrationInterfaceDiscoverySource({
      inspectIntegrationInterfaces: async () => [invalid]
    });
    await assert.rejects(source.discover());
  }
});

test("rejects duplicate applications and excessive host results", async () => {
  const duplicate = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async () => [application(), application()]
  });
  await assert.rejects(duplicate.discover(), /Duplicate integration application/);

  const excessive = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async () => Array.from({ length: 501 }, (_, index) =>
      application({ applicationId: `com.example.app${index}` }))
  });
  await assert.rejects(excessive.discover(), /at most 500 applications/);
});

test("passes cancellation to the host and stops when already aborted", async () => {
  let receivedSignal;
  const source = new DeclaredIntegrationInterfaceDiscoverySource({
    inspectIntegrationInterfaces: async ({ signal }) => {
      receivedSignal = signal;
      return [];
    }
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(source.discover({ signal: controller.signal }), /aborted/);
  assert.equal(receivedSignal, undefined);
});

test("requires an explicit trusted host interface inspector", () => {
  assert.throws(() => new DeclaredIntegrationInterfaceDiscoverySource(), /trusted host callback/);
});
