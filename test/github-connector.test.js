import test from "node:test";
import assert from "node:assert/strict";
import {
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager,
  createGitHubConnector
} from "../src/index.js";

test("GitHub connector exposes only scoped read-only repository metadata", async () => {
  const connector = createGitHubConnector({ channelId: "github-channel" });
  const registry = new ConnectorRegistry();
  registry.register(connector.manifest, connector.handlers);
  const policy = new PermissionPolicy();
  const calls = [];
  const manager = new ConnectorManager({
    registry,
    policy,
    transportManager: {
      invoke: async (channelId, request) => {
        calls.push({ channelId, request });
        return {
          id: 1,
          full_name: "nodejs/node",
          html_url: "https://github.com/nodejs/node",
          private: false,
          default_branch: "main",
          extra: "not exposed"
        };
      }
    }
  });

  await assert.rejects(
    manager.invoke("github.public", "getRepository", { owner: "nodejs", repo: "node" }),
    /Permission denied/
  );
  assert.equal(calls.length, 0);

  policy.grant({
    principalId: "user:github-test",
    connectorId: "github.public",
    operations: ["getRepository"]
  });
  const result = await manager.invoke(
    "github.public",
    "getRepository",
    { owner: "nodejs", repo: "node" },
    { principalId: "user:github-test" }
  );

  assert.deepEqual(result, {
    id: 1,
    full_name: "nodejs/node",
    html_url: "https://github.com/nodejs/node",
    private: false,
    default_branch: "main"
  });
  assert.deepEqual(calls, [{
    channelId: "github-channel",
    request: { method: "GET", path: "/repos/nodejs/node" }
  }]);
  assert.equal(registry.get("github.public").operations.getRepository.access, "read");
});

test("GitHub connector rejects malformed owner and repository identifiers", async () => {
  const connector = createGitHubConnector({ channelId: "github-channel" });
  const registry = new ConnectorRegistry();
  registry.register(connector.manifest, connector.handlers);
  const policy = new PermissionPolicy();
  policy.grant({
    principalId: "user:github-test",
    connectorId: "github.public",
    operations: ["getRepository"]
  });
  const manager = new ConnectorManager({ registry, policy });
  await assert.rejects(
    manager.invoke("github.public", "getRepository", { owner: "../node", repo: "node" }, {
      principalId: "user:github-test"
    }),
    /invalid/
  );
});
