# GitHub read-only connector verification

## Purpose

This change adds focused automated coverage for the generic HTTPS JSON transport and a live, read-only integration check for the GitHub public repository connector. All files and changes remain inside `ALI-Universal-Connector`.

## Files added

- `test/http-json-adapter.test.js`: isolated tests for host and method allowlists, HTTPS configuration, safe request paths, redirect rejection, response validation, size limits, error handling, and health checks.
- `integration-tests/github-public-api.integration.js`: one unauthenticated read of the public `nodejs/node` repository through `HttpJsonTransportAdapter`, `createGitHubConnector`, and `ConnectorManager`.
- This document: verification scope and certification boundary.

## Execution

- `npm test` runs the deterministic unit suite. The live test is outside the default test discovery directory.
- `npm run test:integration` runs the live GitHub check separately.
- The integration first confirms that `ConnectorManager` rejects the request before any permission is granted. It then grants only `github.public.getRepository` to a dedicated test principal and reads the public repository metadata.
- No GitHub token, secret, or write permission is used.
- The live check skips only when the adapter receives HTTP 403 with the explicit `x-ratelimit-remaining: 0` response header. Other HTTP and transport errors remain failures.

## Security and certification boundaries

The adapter enforces HTTPS, an explicit hostname allowlist, an explicit HTTP method allowlist, same-origin request targets, manual redirect handling, JSON response validation, bounded response streaming, and a request timeout. The GitHub connector exposes only a fixed subset of public repository metadata and declares its operation as read-only.

This check covers one real public GitHub API path. It does not certify private repository access, OAuth, token handling, GitHub write operations, arbitrary HTTP services, or remote ChatGPT connectivity. A successful local integration run also does not by itself establish a production authentication provider or public deployment.

## Result record

The automated workflow is triggered by pushing this verification branch. Test counts and the live integration outcome will be recorded after the workflow completes; no result is claimed by this document before that run.
