import test from "node:test";
import assert from "node:assert/strict";
import {
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager,
  TransportRegistry,
  TransportManager
} from "../src/index.js";

function setup({ approved = false } = {}) {
  const transportRegistry = new TransportRegistry();
  const transportCalls = [];
  transportRegistry.register("mock.transport", {
    validateConfig: async () => true,
    connect: async () => ({ session: "mock-session" }),
    invoke: async (channel, request) => {
      transportCalls.push({ channel, request });
      return { ok: true, data: { echoed: request.input } };
    },
    health: async () => ({ status: "ok" }),
    close: async () => {}
  });

  const transportManager = new TransportManager({ registry: transportRegistry });
  const connectorRegistry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  let approvalRequests = 0;

  return (async () => {
    const { channelId } = await transportManager.connect("mock.transport");
    connectorRegistry.register(
      {
        id: "sample.remote",
        name: "Sample Remote Service",
        version: "1.0.0",
        operations: {
          readRemote: { access: "read" },
          writeRemote: { access: "write" }
        }
      },
      {
        readRemote: (input, context) => context.invokeTransport(channelId, {
          requestId: context.requestId,
          operation: "readRemote",
          input
        }),
        writeRemote: (input, context) => context.invokeTransport(channelId, {
          requestId: context.requestId,
          operation: "writeRemote",
          input
        })
      }
    );

    const connectorManager = new ConnectorManager({
      registry: connectorRegistry,
      policy,
      transportManager,
      requestApproval: async () => {
        approvalRequests += 1;
        return approved;
      }
    });

    return {
      policy,
      connectorManager,
      transportManager,
      channelId,
      transportCalls,
      getApprovalRequests: () => approvalRequests
    };
  })();
}

test("permission denial prevents the connector handler from reaching transport", async () => {
  const state = await setup();
  await assert.rejects(
    state.connectorManager.invoke("sample.remote", "readRemote", { item: 1 }),
    /Permission denied/
  );
  assert.equal(state.transportCalls.length, 0);
  assert.equal(state.getApprovalRequests(), 0);
});

test("denied write approval prevents transport invocation", async () => {
  const state = await setup({ approved: false });
  state.policy.grant("sample.remote", ["writeRemote"]);

  await assert.rejects(
    state.connectorManager.invoke("sample.remote", "writeRemote", { item: 2 }),
    /Approval required/
  );
  assert.equal(state.getApprovalRequests(), 1);
  assert.equal(state.transportCalls.length, 0);
});

test("direct transport invocation cannot bypass connector permissions and approval", async () => {
  const state = await setup({ approved: true });
  await assert.rejects(
    state.transportManager.invoke(state.channelId, {
      requestId: "direct-request",
      operation: "writeRemote",
      input: { item: "bypass" }
    }),
    /Direct transport invocation is forbidden/
  );
  assert.equal(state.transportCalls.length, 0);
  assert.equal(state.getApprovalRequests(), 0);
});

test("granted read and approved write operations reach transport through the core", async () => {
  const state = await setup({ approved: true });
  state.policy.grant({ principalId: "user:integration", connectorId: "sample.remote", operations: ["readRemote", "writeRemote"] });

  const readResult = await state.connectorManager.invoke(
    "sample.remote", "readRemote", { item: "read" },
    { principalId: "user:integration", requestId: "read-request" }
  );
  const writeResult = await state.connectorManager.invoke(
    "sample.remote", "writeRemote", { item: "write" },
    { principalId: "user:integration", requestId: "write-request" }
  );

  assert.deepEqual(readResult, { ok: true, data: { echoed: { item: "read" } } });
  assert.deepEqual(writeResult, { ok: true, data: { echoed: { item: "write" } } });
  assert.deepEqual(
    state.transportCalls.map(({ request }) => request.requestId),
    ["read-request", "write-request"]
  );
  assert.equal(state.getApprovalRequests(), 1);
  assert.equal(state.transportCalls.length, 2);
});


test("ConnectorManager propagates cancellation through TransportManager to the adapter", async () => {
  const calls = [];
  const transportRegistry = new TransportRegistry();
  transportRegistry.register("cancel.transport", {
    validateConfig: async () => true,
    connect: async () => ({ connected: true }),
    invoke: async (_channel, request, options) => {
      calls.push({ request, signal: options.signal });
      return { ok: true };
    },
    health: async () => ({ status: "ok" }),
    close: async () => {}
  });
  const transportManager = new TransportManager({ registry: transportRegistry });
  const { channelId } = await transportManager.connect("cancel.transport");
  const connectorRegistry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  connectorRegistry.register(
    { id: "cancel.integration", name: "Cancel Integration", version: "1", operations: { run: { access: "read" } } },
    { run: (_input, context) => context.invokeTransport(channelId, { operation: "run" }) }
  );
  policy.grant("cancel.integration", ["run"]);
  const manager = new ConnectorManager({ registry: connectorRegistry, policy, transportManager });
  const controller = new AbortController();
  await manager.invoke("cancel.integration", "run", {}, { signal: controller.signal });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal, controller.signal);
  await transportManager.close(channelId);
});

test("TransportManager rejects an already-aborted invocation before adapter dispatch", async () => {
  let calls = 0;
  const transportRegistry = new TransportRegistry();
  transportRegistry.register("cancel.transport", {
    validateConfig: async () => true,
    connect: async () => ({ connected: true }),
    invoke: async () => { calls += 1; return { ok: true }; },
    health: async () => ({ status: "ok" }),
    close: async () => {}
  });
  const transportManager = new TransportManager({ registry: transportRegistry });
  const { channelId } = await transportManager.connect("cancel.transport");
  const connectorRegistry = new ConnectorRegistry();
  const policy = new PermissionPolicy();
  connectorRegistry.register(
    { id: "cancel.integration", name: "Cancel Integration", version: "1", operations: { run: { access: "read" } } },
    { run: (_input, context) => context.invokeTransport(channelId, { operation: "run" }) }
  );
  policy.grant("cancel.integration", ["run"]);
  const manager = new ConnectorManager({ registry: connectorRegistry, policy, transportManager });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(manager.invoke("cancel.integration", "run", {}, { signal: controller.signal }), {
    name: "AbortError",
    code: "CONNECTOR_CANCELLED"
  });
  assert.equal(calls, 0);
  await transportManager.close(channelId);
});
