# Declared Integration Interface Discovery Verification

## Pull request

- PR: #35 — Discover declared application integration interfaces
- URL: https://github.com/alisrm73/ALI-Universal-Connector/pull/35
- Source branch: `feat/integration-interface-discovery`
- Verified head: `7f4375f74c6fbac6852bda81ecb71d82e4eeb1e7`
- Squash merge commit on `main`: `f43dd5acd74b10e0f3fdfd57452eb59f0e9221bd`

## CI verification

GitHub Actions run: [Connector Tests #262](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47134106061)

- Unit tests: 153 passed, 0 failed, 0 skipped.
- Live integration tests: 5 passed, 0 failed, 0 skipped.
- Job conclusion: success.

## Delivered behavior

- Adds a trusted-host adapter for inspecting application-declared integration interfaces.
- Recognizes only implemented protocols: MCP STDIO, MCP Streamable HTTP, and HTTPS JSON.
- Emits a protocol capability only when the host explicitly marks the interface as verified.
- Keeps unverified declarations as evidence without granting capabilities.
- Validates application/interface identifiers, supported fields, counts, and payload bounds; supports cancellation.

## Safety and implementation boundary

Discovery does not probe arbitrary network endpoints, launch applications, execute commands, establish protocol connections, register connectors, or grant permissions. Android package metadata and intent declarations alone do not prove that an application supports an integration protocol.

This source requires a trusted host callback. It is not a native Android host implementation and does not yet enumerate or inspect installed applications on the device. A future native Android host must provide the callback using permitted Android APIs and declared/configured integration metadata.

ALI-QX was not modified or invoked by this change.
