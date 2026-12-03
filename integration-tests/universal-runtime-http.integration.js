import test from "node:test";
import assert from "node:assert/strict";
import { createUniversalConnectorRuntime } from "../src/index.js";

test("unified runtime reads a real public HTTPS JSON API only after an explicit grant", async t => {
  const runtime = createUniversalConnectorRuntime({
    httpJson: {
      allowedHosts: ["api.github.com"],
      allowedMethods: ["GET"],
      timeoutMs: 15000,
      maxResponseBytes: 1024 * 1024,
      apis: [{
        id: "github.public-api",
        name: "GitHub Public API",
        version: "1.0.0",
        config: { baseUrl: "https://api.github.com" },
        operations: [{
          name: "getRepository",
          method: "GET",
          path: "/repos/{owner}/{repo}",
          pathParams: ["owner", "repo"],
          inputSchema: {
            type: "object",
            properties: {
              owner: { type: "string", minLength: 1, maxLength: 39 },
              repo: { type: "string", minLength: 1, maxLength: 100 }
            },
            required: ["owner", "repo"],
            additionalProperties: false
          }
        }]
      }]
    }
  });

  try {
    await runtime.discover();
    const principalId = "integration:universal-runtime-github";

    await assert.rejects(
      runtime.connectorManager.invoke(
        "github.public-api",
        "getRepository",
        { owner: "nodejs", repo: "node" },
        { principalId }
      ),
      /Permission denied/
    );

    runtime.policy.grant({
      principalId,
      connectorId: "github.public-api",
      operations: ["getRepository"]
    });

    let repository;
    try {
      repository = await runtime.connectorManager.invoke(
        "github.public-api",
        "getRepository",
        { owner: "nodejs", repo: "node" },
        { principalId }
      );
    } catch (error) {
      if (error?.code === "HTTP_STATUS_ERROR" && error.status === 403 && error.rateLimited) {
        return t.skip("GitHub explicitly reported that its unauthenticated API rate limit is exhausted.");
      }
      throw error;
    }

    assert.equal(repository.full_name.toLowerCase(), "nodejs/node");
    assert.equal(repository.private, false);
    assert.equal(repository.html_url, "https://github.com/nodejs/node");
    assert.ok(Number.isSafeInteger(repository.id));
    assert.equal(typeof repository.default_branch, "string");
  } finally {
    await runtime.close();
  }
});
