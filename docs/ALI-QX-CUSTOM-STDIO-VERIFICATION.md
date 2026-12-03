# ALI-QX Custom STDIO Compatibility Verification

## Change record

- Pull request: #32 — Add ALI-QX custom STDIO compatibility transport
- Merge commit: `b7bd620155edcd7e728c3c71abd0478cf4943d93`
- Target: `main`
- Scope: ALI-Universal-Connector only; no ALI-QX repository files were changed.

## Automated verification

GitHub Actions completed successfully for PR #32:

- Unit tests: 143 passed, 0 failed, 0 skipped.
- Live integration tests: 5 passed, 0 failed, 0 skipped.
- The workflow completed both the unit suite and the existing read-only live integration suite.

## Verified behavior

Fixture-backed tests confirm that the adapter:

- Uses ALI-QX's `server/discover` and `tools/list` handshake for protocol `2026-07-28`.
- Sends both required `params._meta` fields on every request.
- Keeps a persistent STDIO child process for subsequent calls.
- Does not invoke any QX tool during discovery.
- Enforces command, argument, working-directory, and environment allowlists.
- Leaves unannotated operations as `write` unless an explicit per-server access override is supplied.
- Preserves ConnectorManager permission checks before tool invocation.

## Remaining real-device verification

The automated fixture tests do not prove that the user's current Termux installation can connect to the actual ALI-QX server. That separate local verification remains pending.

The next device test must use the new `aliQxStdio` runtime provider and perform discovery only (`server/discover` + `tools/list`). It must not call any ALI-QX tools. The ALI-QX registry environment remains disabled unless the user explicitly configures it.
