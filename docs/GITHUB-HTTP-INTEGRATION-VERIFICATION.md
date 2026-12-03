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

## Live integration

`npm run test:integration` makes one unauthenticated GET request to the public GitHub API for `nodejs/node`. It first verifies that an ungranted request is denied by `ConnectorManager`, then grants the named read operation and verifies the returned public repository metadata.

The live check performs no GitHub writes and requires no token or secret. Network availability and GitHub's unauthenticated API rate limit are external dependencies of this optional integration check.

## Certification boundary

This validates one real, public, read-only GitHub API path. It does not certify private repository access, OAuth, token handling, GitHub write operations, arbitrary HTTP services, or remote ChatGPT connectivity.
