# GitHub HTTP Connector Verification

## Scope

This verification adds a generic HTTPS JSON transport and a read-only GitHub public repository connector. All changes are confined to ALI-Universal-Connector.

## Automated coverage

- HTTPS and exact hostname allowlist validation.
- GET-only default method policy.
- Same-origin request path validation.
- Redirect rejection.
- JSON content-type and parse validation.
- Bounded response streaming and request timeout configuration.
- HTTP error handling without copying response bodies into error messages.
- Connector permission denial before transport invocation.
- Connector output projection to a fixed metadata schema.
- Explicit detection of GitHub's exhausted unauthenticated rate limit.

## Live integration

`npm run test:integration` runs the separate test in `integration-tests/` and makes one unauthenticated GET request to the public GitHub API for `nodejs/node`. It first verifies that an ungranted request is denied by `ConnectorManager`, then grants the named read operation and verifies the returned public repository metadata.

The live check performs no GitHub writes and requires no token or secret. If GitHub explicitly reports that the runner's unauthenticated rate limit is exhausted, the live test is marked skipped rather than failed; other HTTP errors still fail the check. Network availability and GitHub's unauthenticated API rate limit remain external dependencies.

The live integration file is kept outside the default unit-test discovery path so it is executed only once by the dedicated integration workflow step.

## Certification boundary

This validates one real, public, read-only GitHub API path when the external rate limit permits. It does not certify private repository access, OAuth, token handling, GitHub write operations, arbitrary HTTP services, or remote ChatGPT connectivity.
