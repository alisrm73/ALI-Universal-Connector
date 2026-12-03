import test from "node:test";
import assert from "node:assert/strict";
import { ApplicationDiscovery } from "../src/index.js";

function candidate(id = "sample.app", overrides = {}) {
  return {
    id,
    name: "Sample App",
    platform: "android",
    applicationId: "com.example.sample",
    sourceType: "android-package-metadata",
    evidence: [{ kind: "package-metadata", observed: true, detail: "Reported by host package manager." }],
    capabilities: [],
    ...overrides
  };
}

test("discovers validated application candidates without connecting or registering connectors", async () => {
  let calls = 0;
  const discovery = new ApplicationDiscovery({
    sources: [{
      id: "android.host",
      source: { discover: async () => { calls += 1; return [candidate()]; } }
    }]
  });

  const result = await discovery.discover();
  assert.equal(calls, 1);
  assert.equal(result.discovered, 1);
  assert.equal(result.candidates[0].candidateKey, "android.host:sample.app");
  assert.deepEqual(discovery.listSources(), ["android.host"]);
  assert.equal("connectorManager" in discovery, false);
  assert.equal("register" in discovery, false);
  assert.deepEqual(result.errors, []);
});

test("supports protocol capability only when it references observed evidence", async () => {
  const item = candidate("mcp.app", {
    capabilities: [{ protocol: "mcp-stdio", evidenceIndex: 0 }]
  });
  const discovery = new ApplicationDiscovery({
    sources: [{ id: "local.config", source: { discover: async () => [item] } }]
  });
  const result = await discovery.discover("local.config");
  assert.equal(result.candidates[0].capabilities[0].protocol, "mcp-stdio");
});

test("rejects capability claims without observed evidence", async () => {
  const item = candidate("unverified.app", {
    evidence: [{ kind: "package-metadata", observed: false }],
    capabilities: [{ protocol: "mcp-stdio", evidenceIndex: 0 }]
  });
  const discovery = new ApplicationDiscovery({
    sources: [{ id: "local.config", source: { discover: async () => [item] } }]
  });
  const result = await discovery.discover();
  assert.equal(result.discovered, 0);
  assert.match(result.errors[0].error, /observed evidence/);
});

test("rejects duplicate candidate ids within one source run", async () => {
  const discovery = new ApplicationDiscovery({
    sources: [{
      id: "android.host",
      source: { discover: async () => [candidate(), candidate()] }
    }]
  });
  const result = await discovery.discover();
  assert.equal(result.discovered, 0);
  assert.match(result.errors[0].error, /duplicate candidate id/);
});

test("isolates source failures while preserving successful source results", async () => {
  const discovery = new ApplicationDiscovery({
    sources: [
      { id: "good.source", source: { discover: async () => [candidate()] } },
      { id: "bad.source", source: { discover: async () => { throw new Error("source unavailable"); } } }
    ]
  });
  const result = await discovery.discover();
  assert.equal(result.discovered, 1);
  assert.equal(result.candidates[0].sourceId, "good.source");
  assert.deepEqual(result.errors, [{ sourceId: "bad.source", error: "source unavailable" }]);
});

test("rejects malformed candidate metadata and unknown fields", async () => {
  for (const invalid of [
    { ...candidate(), extra: "not allowed" },
    { ...candidate(), name: "" },
    { ...candidate(), evidence: "not-an-array" },
    { ...candidate(), capabilities: [{ protocol: "arbitrary-shell", evidenceIndex: 0 }] }
  ]) {
    const discovery = new ApplicationDiscovery({
      sources: [{ id: "invalid.source", source: { discover: async () => [invalid] } }]
    });
    const result = await discovery.discover();
    assert.equal(result.discovered, 0);
    assert.equal(result.errors.length, 1);
  }
});

test("enforces candidate count and serialized byte limits", async () => {
  const countLimited = new ApplicationDiscovery({
    maxCandidates: 1,
    sources: [{ id: "count.source", source: { discover: async () => [candidate("one.app"), candidate("two.app")] } }]
  });
  assert.match((await countLimited.discover()).errors[0].error, /more than 1 candidates/);

  const byteLimited = new ApplicationDiscovery({
    maxCandidateBytes: 256,
    sources: [{ id: "size.source", source: { discover: async () => [candidate("large.app", { name: "x".repeat(200) })] } }]
  });
  assert.match((await byteLimited.discover()).errors[0].error, /exceeds the 256-byte limit/);
});

test("times out a source and aborts its signal", async () => {
  let signal;
  const discovery = new ApplicationDiscovery({
    timeoutMs: 10,
    sources: [{
      id: "slow.source",
      source: { discover: ({ signal: supplied }) => {
        signal = supplied;
        return new Promise(() => {});
      } }
    }]
  });
  const result = await discovery.discover();
  assert.match(result.errors[0].error, /timed out/);
  assert.equal(signal.aborted, true);
});

test("rejects duplicate and invalid source registrations", () => {
  const source = { discover: async () => [] };
  const discovery = new ApplicationDiscovery({ sources: [{ id: "valid.source", source }] });
  assert.throws(() => discovery.registerSource("valid.source", source), /already registered/);
  assert.throws(() => discovery.registerSource("INVALID", source), /Source id/);
  assert.throws(() => discovery.registerSource("missing.methods", {}), /implement discover/);
});

test("prevents concurrent discovery runs for the same source", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const discovery = new ApplicationDiscovery({
    sources: [{ id: "slow.source", source: { discover: async () => { await gate; return []; } } }]
  });
  const first = discovery.discover("slow.source");
  await new Promise(resolve => setImmediate(resolve));
  const second = await discovery.discover("slow.source");
  assert.match(second.errors[0].error, /already running/);
  release();
  assert.equal((await first).discovered, 0);
});

test("closes sources once and rejects discovery after close", async () => {
  let closes = 0;
  const discovery = new ApplicationDiscovery({
    sources: [{
      id: "closable.source",
      source: { discover: async () => [], close: async () => { closes += 1; } }
    }]
  });
  assert.equal(await discovery.close(), true);
  assert.equal(await discovery.close(), false);
  assert.equal(closes, 1);
  await assert.rejects(discovery.discover(), /closed/);
  assert.throws(() => discovery.registerSource("another.source", { discover: async () => [] }), /closed/);
});

test("close aborts active source work", async () => {
  let signal;
  const discovery = new ApplicationDiscovery({
    sources: [{
      id: "active.source",
      source: {
        discover: ({ signal: supplied }) => {
          signal = supplied;
          return new Promise((resolve, reject) => {
            supplied.addEventListener("abort", () => reject(new Error("source aborted")), { once: true });
          });
        },
        close: async () => {}
      }
    }]
  });
  const pending = discovery.discover();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await discovery.close(), true);
  assert.equal(signal.aborted, true);
  const result = await pending;
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /aborted/);
});
