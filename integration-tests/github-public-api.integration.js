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

test("reads public nodejs/node metadata only after an explicit connector permission grant", async t => {
  const transportRegistry = new TransportRegistry();
  transportRegistry.register("github.http", new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"],
    allowedMethods: ["GET"],
    timeoutMs: 15000,
    maxResponseBytes: 1024 * 1024
  }));

  const transportManager = new TransportManager({ registry: transportRegistry });
  const { channelId } = await transportManager.connect("github.http", {
    baseUrl: "https://api.github.com"
  });

  try {
    const connectorRegistry = new ConnectorRegistry();
    const github = createGitHubConnector({ channelId });
    connectorRegistry.register(github.manifest, github.handlers);

    const policy = new PermissionPolicy();
    const connectorManager = new ConnectorManager({
      registry: connectorRegistry,
      policy,
      transportManager
    });
    const principalId = "integration:github-public-api";

    await assert.rejects(
      connectorManager.invoke("github.public", "getRepository", {
        owner: "nodejs",
        repo: "node"
      }, { principalId }),
      /Permission denied/
    );

    policy.grant({
      principalId,
      connectorId: "github.public",
      operations: ["getRepository"]
    });

    let repository;
    try {
      repository = await connectorManager.invoke(
        "github.public",
        "getRepository",
        { owner: "nodejs", repo: "node" },
        { principalId }
      );
    } catch (error) {
      if (error?.rateLimited === true) {
        return t.skip("GitHub explicitly reported that its unauthenticated API rate limit is exhausted.");
      }
      throw error;
    }

    assert.equal(repository.full_name.toLowerCase(), "nodejs/node");
    assert.equal(repository.private, false);
    assert.ok(Number.isInteger(repository.id));
    assert.match(repository.html_url, /^https:\/\/github\.com\/nodejs\/node$/);
    assert.ok(typeof repository.default_branch === "string" && repository.default_branch.length > 0);
  } finally {
    await transportManager.close(channelId);
  }
});
