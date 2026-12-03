import { createConnector } from "../core/create-connector.js";

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export function createGitHubConnector({ channelId } = {}) {
  if (typeof channelId !== "string" || !channelId.trim()) {
    throw new TypeError("A connected GitHub HTTP channel id is required.");
  }

  return createConnector({
    id: "github.public",
    name: "GitHub Public API",
    version: "1.0.0",
    description: "Read-only access to public GitHub repository metadata.",
    operations: {
      getRepository: {
        access: "read",
        approval: "never",
        description: "Read basic metadata for a public GitHub repository.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string", minLength: 1, maxLength: 39 },
            repo: { type: "string", minLength: 1, maxLength: 100 }
          },
          required: ["owner", "repo"],
          additionalProperties: false
        },
        outputSchema: {
          type: "object",
          properties: {
            id: { type: "integer" },
            full_name: { type: "string" },
            html_url: { type: "string" },
            private: { type: "boolean" },
            default_branch: { type: "string" }
          },
          required: ["id", "full_name", "html_url", "private", "default_branch"],
          additionalProperties: false
        }
      }
    },
    handlers: {
      getRepository: async ({ owner, repo }, context) => {
        if (!OWNER_PATTERN.test(owner) || !REPOSITORY_PATTERN.test(repo) ||
            owner.includes("..") || repo === "." || repo === "..") {
          throw new TypeError("GitHub owner or repository name is invalid.");
        }
        if (typeof context?.invokeTransport !== "function") {
          throw new Error("GitHub requests must pass through the connector transport manager.");
        }
        const data = await context.invokeTransport(channelId, {
          method: "GET",
          path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
        });
        return {
          id: data.id,
          full_name: data.full_name,
          html_url: data.html_url,
          private: data.private,
          default_branch: data.default_branch
        };
      }
    }
  });
}
