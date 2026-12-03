# MCP STDIO Generic Environment Verification

Date: 2026-12-03

## Scope

This change removes the ALI-QX environment-variable default from the generic MCP STDIO transport. The default environment allowlist is now empty. An application must explicitly pass the environment variable names it needs through `allowedEnvironmentKeys`.

The transport no longer applies ALI-QX-specific path validation. Generic transport validation still requires allowlisted keys, string values, a maximum value length of 4096 characters, and rejects null bytes.

The ALI-QX composition example explicitly opts into `ALI_QX_MCP_REGISTRY_DIR`. The ALI-QX repository itself was not modified.

## Changes

- `src/transports/mcp-stdio-adapter.js`: empty default environment allowlist; removed ALI-QX-specific registry path rule.
- `docs/MCP-SERVER.md`: documented the default-deny behavior and explicit ALI-QX opt-in.
- `test/mcp-stdio-environment.test.js`: added coverage for default denial, explicit per-application allowlisting, and bounded string values.

## Verification

- Pull request: [#11](https://github.com/alisrm73/ALI-Universal-Connector/pull/11)
- Merged commit: `abcb4b07bf582d2487c2e143da51c902fe68e0d7`
- Pull-request branch verification: [workflow run 47071785403](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47071785403) — success.
- Post-merge verification: [workflow run 47071888121](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47071888121) — success.
- Post-merge test result: 56 passed, 0 failed, 0 skipped.
- Runtime: GitHub Actions, Node.js 20.20.2.

An initial run failed because the null-byte test input was escaped incorrectly. The test was corrected to contain an actual null byte, then the branch run and post-merge run both passed. The failed run is retained in Actions history and was not treated as a successful verification.

## Boundaries

- Only `ALI-Universal-Connector` was changed.
- No ALI-QX source files were changed.
- No Android APK was built, generated, or installed.
- This verifies the generic environment allowlist and regression suite; it does not newly verify remote ChatGPT connectivity or a permanent background connection.
