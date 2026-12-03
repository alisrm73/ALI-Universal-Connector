# GitHub read-only connector verification

## Purpose

This change adds focused automated coverage for the generic HTTPS JSON transport and live, read-only integration checks for the GitHub public repository connector. All files and changes remain inside `ALI-Universal-Connector`.

## Files added or extended

- `test/http-json-adapter.test.js`: preserved the existing adapter tests and extended coverage for malformed allowlists, invalid limits, URL query/fragment rejection, HEAD/204 responses, and safe transport failures.
- `integration-tests/github-public-api.integration.js`: an unauthenticated read of the public `nodejs/node` repository through `HttpJsonTransportAdapter`, `createGitHubConnector`, and `ConnectorManager`, after proving permission denial before a grant.
- This document: verification scope and certification boundary.

## Execution

- `npm test` runs the deterministic unit suite.
- `npm run test:integration` runs live GitHub checks separately.
- The new integration first confirms that `ConnectorManager` rejects the request before any permission is granted. It then grants only `github.public.getRepository` to a dedicated test principal and reads public repository metadata.
- No GitHub token, secret, or write permission is used.
- The new live check skips only when the adapter receives HTTP 403 with the explicit `x-ratelimit-remaining: 0` response header. Other HTTP and transport errors remain failures.

## Verified result

GitHub Actions run [47079401450](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47079401450), on commit `0db32d355eac6cc66d7d950803f509f6445b1a71`, completed successfully on 2026-12-03 with the full restored adapter regression suite.

- Unit suite: 74 passed, 0 failed, 0 skipped.
- Live integration suite: 2 passed, 0 failed, 0 skipped.
- Both live tests read public `nodejs/node` metadata through the permission-gated read-only GitHub connector path.
- The newly added test confirmed denial before granting the exact read operation, then succeeded after the grant.
- Dependency installation and all workflow steps completed successfully.

## Security and certification boundaries

The adapter enforces HTTPS, an explicit hostname allowlist, an explicit HTTP method allowlist, same-origin request targets, manual redirect handling, JSON response validation, bounded response streaming, and a request timeout. The GitHub connector exposes only a fixed subset of public repository metadata and declares its operation as read-only.

This check covers the public GitHub repository read path. It does not certify private repository access, OAuth, token handling, GitHub write operations, arbitrary HTTP services, or remote ChatGPT connectivity. A successful integration run does not establish a production authentication provider or public deployment.

## Historical failure retained in project history

An earlier live check encountered HTTP 403 after the unauthenticated GitHub API rate limit was exhausted. That failure and its subsequent test-discovery correction remain documented in `docs/GITHUB-HTTP-INTEGRATION-VERIFICATION.md`; this successful run is a later verification and does not erase that history.
