# Generic HTTPS JSON Transport

## Purpose

`HttpJsonTransportAdapter` provides a reusable HTTPS JSON transport for application connectors. It is independent of ALI-QX and uses the Node.js Fetch API.

## Safety boundary

- HTTPS only; every hostname must be explicitly allowlisted when the adapter is constructed.
- HTTP methods are explicitly allowlisted. The default is `GET`.
- Redirects are rejected, not followed.
- Requests must use same-origin absolute paths; arbitrary request URLs are not accepted.
- Per-request headers and bodies are not accepted by this initial adapter.
- Responses must be JSON and are streamed under a configurable size limit.
- Requests have a bounded timeout.
- The transport does not grant permissions. Every connector operation still passes through `ConnectorManager`.
- Mutating connector operations remain subject to the core's per-invocation approval requirement.

## GitHub public API example

```js
import {
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager,
  TransportRegistry,
  TransportManager,
  HttpJsonTransportAdapter,
  createGitHubConnector
} from "ali-universal-connector";

const transports = new TransportRegistry();
transports.register("http.json", new HttpJsonTransportAdapter({
  allowedHosts: ["api.github.com"],
  allowedMethods: ["GET"]
}));
const transportManager = new TransportManager({ registry: transports });
const { channelId } = await transportManager.connect("http.json", {
  baseUrl: "https://api.github.com"
});

const github = createGitHubConnector({ channelId });
const connectors = new ConnectorRegistry();
connectors.register(github.manifest, github.handlers);
const policy = new PermissionPolicy();
policy.grant({
  principalId: "user:owner",
  connectorId: "github.public",
  operations: ["getRepository"]
});
const manager = new ConnectorManager({
  registry: connectors,
  policy,
  transportManager
});

const repository = await manager.invoke(
  "github.public",
  "getRepository",
  { owner: "nodejs", repo: "node" },
  { principalId: "user:owner" }
);
await transportManager.close(channelId);
```

This first GitHub connector exposes only public repository metadata. It has no token, account authorization, write operation, or private repository access.
