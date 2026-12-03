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

## Final verification record — 2026-12-03

- Feature PR #12 merged as `13c31e0c5a159e16ef087d55ef5a5f02513ce90b`.
- Its first post-merge run exposed a test-discovery issue: the live integration test was also picked up by the default unit test command, causing an extra unauthenticated GitHub request. GitHub returned HTTP 403 with its exhausted unauthenticated rate-limit header; 66 tests passed and that duplicate live test failed.
- Fix PR #13 moved the live test into the dedicated `integration-tests/` directory and made only an explicitly identified exhausted GitHub rate-limit condition a skip.
- Fix PR #13 merged as `6067a4183df2f91de40c18c5701d5954622a4e65`.
- Final post-merge workflow run `47074466887`: success.
- Final unit suite: 67 passed, 0 failed, 0 skipped.
- Final live GitHub integration: 1 passed, 0 failed, 0 skipped. The test read `nodejs/node` through the new connector after confirming permission denial before the grant.
- Final `main` commit at verification: `6067a4183df2f91de40c18c5701d5954622a4e65`.

The earlier 403 failure is retained here for traceability; it was not hidden or counted as a successful test.
