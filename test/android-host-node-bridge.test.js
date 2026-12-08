import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-node-bridge.js";
import { installAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-react-native.js";

class FakeChannel extends EventEmitter {
  post(event, message) { this.emit("posted", { event, message }); }
}

test("Node bridge forwards discovery requests and resolves native responses", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  channel.on("posted", ({ event, message }) => {
    if (event === "ali-android-host-request") {
      channel.emit("ali-android-host-response", {
        id: message.id, ok: true, result: [{ packageName: "example.app" }]
      });
    }
  });
  assert.deepEqual(await bridge.listInstalledApplications(), [{ packageName: "example.app" }]);
  bridge.close();
});

test("Node bridge rejects failed native requests", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  channel.on("posted", ({ event, message }) => {
    if (event === "ali-android-host-request") {
      channel.emit("ali-android-host-response", { id: message.id, ok: false, error: "native failure" });
    }
  });
  await assert.rejects(bridge.inspectIntegrationInterfaces(), /native failure/);
  bridge.close();
});

test("Node bridge validates channel and applies pending request limit", async () => {
  assert.throws(() => createAndroidHostNodeBridge(), /channel is required/);
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel, maxPending: 1, timeoutMs: 1000 });
  const first = bridge.listInstalledApplications();
  await assert.rejects(bridge.inspectIntegrationInterfaces(), /pending-request limit/);
  bridge.close();
  await assert.rejects(first, /closed before/);
});

test("Node bridge exposes open, exchange, and close session operations", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    channel.emit("ali-android-host-response", {
      id: message.id, ok: true,
      result: message.operation === "openSession" ? { sessionId: "session-01" } :
        message.operation === "closeSession" ? { closed: true } :
        message.operation === "storeCredential" ? { stored: true } :
        message.operation === "retrieveCredential" ? "AQID" :
        message.operation === "deleteCredential" ? { deleted: true } :
        { jsonrpc: "2.0", id: message.payload.request.id, result: { tools: [] } }
    });
  });
  assert.deepEqual(await bridge.openSession({ serverId: "example.app", protocol: "mcp" }), {
    sessionId: "session-01"
  });
  const request = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
  assert.equal((await bridge.exchange({
    serverId: "example.app", sessionId: "session-01", request
  })).result.tools.length, 0);
  assert.deepEqual(await bridge.closeSession({ serverId: "example.app", sessionId: "session-01" }), {
    closed: true
  });
  assert.deepEqual(await bridge.storeCredential("ref-1", "principal-a", "mail", "AQID"), { stored: true });
  assert.equal(await bridge.retrieveCredential("ref-1", "principal-a", "mail"), "AQID");
  assert.deepEqual(await bridge.deleteCredential("ref-1", "principal-a", "mail"), { deleted: true });
  assert.deepEqual(posted.slice(0, 3).map(item => item.operation), ["openSession", "exchange", "closeSession"]);
  assert.deepEqual(posted.slice(3).map(item => item.operation), ["storeCredential", "retrieveCredential", "deleteCredential"]);
  assert.equal(posted[3].payload.secretBase64, "AQID");
  bridge.close();
});


test("Node bridge polls queued tool commands and reports execution results", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const commands = [{
    requestId: "tool-request-01",
    connectorId: "android.sample",
    operation: "read_status",
    principalId: "user:default",
    input: { filter: "active" }
  }];
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    channel.emit("ali-android-host-response", {
      id: message.id,
      ok: true,
      result: message.operation === "pollToolCommands" ? commands : { accepted: true }
    });
  });
  assert.deepEqual(await bridge.pollToolCommands(), commands);
  assert.deepEqual(await bridge.reportToolResult({
    requestId: "tool-request-01", ok: true, result: { status: "done" }
  }), { accepted: true });
  assert.deepEqual(posted.map(item => item.operation), ["pollToolCommands", "reportToolResult"]);
  assert.deepEqual(posted[1].payload, {
    requestId: "tool-request-01", ok: true, result: { status: "done" }
  });
  bridge.close();
});

test("Node bridge checks persistent operation grants and forwards one-time approval requests", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    channel.emit("ali-android-host-response", {
      id: message.id,
      ok: true,
      result: message.operation === "hasOperationPermission"
        ? true
        : message.operation === "requestOperationApproval"
          ? true
          : null
    });
  });
  assert.equal(await bridge.hasOperationPermission("user:default", "android.sample", "read_status"), true);
  assert.equal(await bridge.requestOperationApproval({
    requestId: "approval-01",
    principalId: "user:default",
    connectorId: "android.sample",
    connectorName: "Sample",
    operation: "write_status",
    access: "write"
  }), true);
  assert.deepEqual(posted.map(item => item.operation), [
    "hasOperationPermission",
    "requestOperationApproval"
  ]);
  bridge.close();
});

test("React Native dispatcher forwards session operations and rejects unknown operations", async () => {
  const listeners = new Map();
  const sent = [];
  const nodejs = { channel: {
    addListener: (event, listener) => listeners.set(event, listener),
    removeListener: event => listeners.delete(event),
    post: (event, payload) => sent.push({ event, payload })
  }};
  const nativeCalls = [];
  const nativeModule = {
    listInstalledApplications: async () => [{ packageName: "example.app" }],
    inspectIntegrationInterfaces: async () => [{ applicationId: "example.app", interfaces: [] }],
    openSession: async (serverId, protocol) => {
      nativeCalls.push({ method: "openSession", serverId, protocol });
      return { sessionId: "session-01" };
    },
    exchange: async (serverId, sessionId, request) => {
      nativeCalls.push({ method: "exchange", serverId, sessionId, request });
      return { jsonrpc: "2.0", id: request.id, result: { tools: [] } };
    },
    closeSession: async (serverId, sessionId) => {
      nativeCalls.push({ method: "closeSession", serverId, sessionId });
      return { closed: true };
    },
    storeCredential: async (...args) => { nativeCalls.push({ method: "storeCredential", args }); return { stored: true }; },
    retrieveCredential: async (...args) => { nativeCalls.push({ method: "retrieveCredential", args }); return "AQID"; },
    deleteCredential: async (...args) => { nativeCalls.push({ method: "deleteCredential", args }); return { deleted: true }; }
  };
  const uninstall = installAndroidHostNodeBridge({ nodejs, nativeModule });
  const dispatch = listeners.get("ali-android-host-request");
  await dispatch({ id: 1, operation: "listInstalledApplications" });
  await dispatch({ id: 2, operation: "inspectIntegrationInterfaces" });
  await dispatch({ id: 3, operation: "openSession", payload: { serverId: "example.app", protocol: "mcp" } });
  await dispatch({
    id: 4, operation: "exchange",
    payload: {
      serverId: "example.app", sessionId: "session-01",
      request: { jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }
    }
  });
  await dispatch({ id: 5, operation: "closeSession", payload: { serverId: "example.app", sessionId: "session-01" } });
  await dispatch({ id: 6, operation: "storeCredential", payload: { reference: "ref-1", principalId: "principal-a", connectorId: "mail", secretBase64: "AQID" } });
  await dispatch({ id: 7, operation: "retrieveCredential", payload: { reference: "ref-1", principalId: "principal-a", connectorId: "mail" } });
  await dispatch({ id: 8, operation: "deleteCredential", payload: { reference: "ref-1", principalId: "principal-a", connectorId: "mail" } });
  await dispatch({ id: 9, operation: "tools/call" });
  nativeModule.storeCredential = async () => { throw new Error("secret material must not leak"); };
  await dispatch({ id: 10, operation: "storeCredential", payload: { reference: "ref-2", principalId: "principal-a", connectorId: "mail", secretBase64: "AQID" } });
  assert.equal(sent.length, 10);
  assert.ok(sent.slice(0, 8).every(item => item.payload.ok === true));
  assert.equal(sent[8].payload.ok, false);
  assert.equal(sent[9].payload.error, "Android credential operation failed.");
  assert.deepEqual(nativeCalls.map(call => call.method), ["openSession", "exchange", "closeSession", "storeCredential", "retrieveCredential", "deleteCredential"]);
  assert.equal(nativeCalls[1].request.method, "tools/list");
  assert.deepEqual(nativeCalls[3].args, ["ref-1", "principal-a", "mail", "AQID"]);
  uninstall();
  assert.equal(listeners.size, 0);
});


test("Node bridge rejects invalid or oversized credential payloads before forwarding", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  let requests = 0;
  channel.on("posted", ({ event }) => { if (event === "ali-android-host-request") requests += 1; });
  await assert.rejects(bridge.storeCredential("ref", "principal", "connector", "not-base64"), /canonical Base64/);
  await assert.rejects(bridge.storeCredential("ref", "principal", "connector", "A".repeat(1400000)), /canonical Base64/);
  assert.equal(requests, 0);
  bridge.close();
});


test("Node bridge lists, approves, and revokes host-owned HTTPS API profiles", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    const result = message.operation === "listApprovedHttpApis"
      ? { allowedHosts: ["api.example.test"], allowedMethods: ["GET"], apis: [] }
      : message.operation === "approveHttpApiProfile"
        ? { id: "sample.api", name: "Sample API", host: "api.example.test" }
        : { revoked: true };
    channel.emit("ali-android-host-response", { id: message.id, ok: true, result });
  });
  const config = await bridge.listApprovedHttpApis();
  assert.deepEqual(config.allowedHosts, ["api.example.test"]);
  assert.deepEqual(await bridge.approveHttpApiProfile('{"id":"sample.api"}'), {
    id: "sample.api", name: "Sample API", host: "api.example.test"
  });
  assert.deepEqual(await bridge.revokeHttpApiProfile("sample.api"), { revoked: true });
  assert.deepEqual(posted.map(item => item.operation), [
    "listApprovedHttpApis", "approveHttpApiProfile", "revokeHttpApiProfile"
  ]);
  assert.deepEqual(posted[1].payload, { definition: '{"id":"sample.api"}' });
  assert.deepEqual(posted[2].payload, { id: "sample.api" });
  bridge.close();
});


test("Node bridge lists, approves, and revokes host-owned remote MCP endpoints", async () => {
  const channel = new FakeChannel();
  const bridge = createAndroidHostNodeBridge({ channel });
  const posted = [];
  channel.on("posted", ({ event, message }) => {
    if (event !== "ali-android-host-request") return;
    posted.push(message);
    const result = message.operation === "listApprovedMcpHttpServers"
      ? { allowedHosts: ["mcp.example.test"], servers: [] }
      : message.operation === "approveMcpHttpServer"
        ? { id: "docs.mcp", name: "Docs MCP", host: "mcp.example.test" }
        : { revoked: true };
    channel.emit("ali-android-host-response", { id: message.id, ok: true, result });
  });
  assert.deepEqual(await bridge.listApprovedMcpHttpServers(), {
    allowedHosts: ["mcp.example.test"], servers: []
  });
  assert.deepEqual(await bridge.approveMcpHttpServer('{"id":"docs.mcp"}'), {
    id: "docs.mcp", name: "Docs MCP", host: "mcp.example.test"
  });
  assert.deepEqual(await bridge.revokeMcpHttpServer("docs.mcp"), { revoked: true });
  assert.deepEqual(posted.map(item => item.operation), [
    "listApprovedMcpHttpServers", "approveMcpHttpServer", "revokeMcpHttpServer"
  ]);
  assert.deepEqual(posted[1].payload, { definition: '{"id":"docs.mcp"}' });
  assert.deepEqual(posted[2].payload, { id: "docs.mcp" });
  bridge.close();
});
