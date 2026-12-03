import test from "node:test";
import assert from "node:assert/strict";
import {
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager,
  TransportRegistry,
  TransportManager,
  HttpJsonTransportAdapter,
  createGitHubConnector
} from "../src/index.js";

test("reads public nodejs/node repository metadata through the permission-gated HTTP connector", async t => {
  const transportRegistry = new TransportRegistry();
  transportRegistry.register("http.json", new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"],
    allowedMethods: ["GET"],
    timeoutMs: 15000,
    maxResponseBytes: 1024 * 1024
  }));
  const transportManager = new TransportManager({ registry: transportRegistry });
  const { channelId } = await transportManager.connect("http.json", {
    baseUrl: "https://api.github.com"
  });

  try {
    const connector = createGitHubConnector({ channelId });
    const connectorRegistry = new ConnectorRegistry();
    connectorRegistry.register(connector.manifest, connector.handlers);
    const policy = new PermissionPolicy();
    const manager = new ConnectorManager({ registry: connectorRegistry, policy, transportManager });

    await assert.rejects(
      manager.invoke("github.public", "getRepository", { owner: "nodejs", repo: "node" }, {
        principalId: "user:live-integration"
      }),
      /Permission denied/
    );

    policy.grant({
      principalId: "user:live-integration",
      connectorId: "github.public",
      operations: ["getRepository"]
    });

    let repository;
    try {
      repository = await manager.invoke(
        "github.public",
        "getRepository",
        { owner: "nodejs", repo: "node" },
        { principalId: "user:live-integration" }
      );
    } catch (error) {
      if (error.code === "HTTP_STATUS_ERROR" && error.status === 403 && error.rateLimited) {
        t.skip("GitHub's unauthenticated API rate limit is exhausted for this runner.");
        return;
      }
      throw error;
    }

    assert.equal(repository.full_name.toLowerCase(), "nodejs/node");
    assert.equal(repository.private, false);
    assert.equal(repository.html_url, "https://github.com/nodejs/node");
    assert.ok(Number.isSafeInteger(repository.id));
    assert.equal(typeof repository.default_branch, "string");
  } finally {
    await transportManager.close(channelId);
  }
});
