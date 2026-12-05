# Repository Audit and Build Plan

- Repository: `alisrm73/ALI-Universal-Connector`
- Audit scope: this repository only; no other repository was inspected.
- Baseline branch: `main`
- Baseline commit inspected: `6217638096f08540da151f142bb38711ab3d1bfb`
- Documentation branch: `docs/repository-audit-build-cleanup-plan`
- Status: planning/audit document; no source-code changes, deletions, branch merges, or APK builds were performed.
- Audit date: 2026-12-05

## Evidence labels

- **Present:** path/component/branch exists in repository evidence.
- **Test evidence:** test or CI result is visible, but does not automatically prove complete product behavior.
- **Needs verification:** implementation exists but end-to-end or device proof is not established.
- **Not established:** no evidence in this audit proves completion; this is not a claim that no work exists anywhere.

## Main branch overview

The GitHub tree audit reported 143 files and 47 directories on `main`. The current tree contains JavaScript connector/runtime code, tests, Android Host and React Native Bridge modules, documentation, and build workflows.

Existing component areas include:
- Connector Core and Registry
- Permission Policy and approval gate
- Credential Vault
- HTTP JSON transport
- MCP STDIO and Streamable HTTP
- GitHub read connector
- Android Discovery Host
- Android Keystore credential provider
- Android MCP service trust store
- Android session-host foundation
- React Native Android bridge
- Universal Runtime

These are repository components, not a declaration that the complete Android product is release-ready.

## Readiness classification

### Present with test/documentation evidence
- JavaScript connector/runtime foundation and automated tests.
- Android host and bridge source plus host/bridge test coverage.
- Keystore provider and deny-by-default MCP trust-store work.
- CI workflows for JavaScript and Android host/bridge compilation and tests.

### Present, end-to-end readiness not established
- Complete Android app experience and production-ready approval UI.
- Full Node.js Mobile 24/libnode runtime embedded and integrated with all connector features.
- Real service/account authorization and lifecycle management.
- Full on-device connector execution, reliability, and recovery.
- APK distribution/signing/install and real-device validation.

### Not established by this audit
- A release APK built from the current main commit and installed on a physical Android device.
- A complete user-facing approval/trust management UI.
- Full production integration of Node.js Mobile 24 into the final app.
- A complete setup, threat model, deployment, backup/recovery, and user guide.

## Branch inventory and comparison

Branch comparisons were made against `main`:

| Branch | Comparison | Scope seen in changed files | Audit direction |
|---|---|---|---|
| `experiment/android-nodejs24-libnode` | diverged; 19 ahead, 9 behind | Native libnode smoke app, JNI/C++, fetch script and permission-policy asset | Keep as isolated experiment pending runtime and dependency review |
| `experiment/android-real-host-two-app-lab` | diverged; 62 ahead, 2 behind | Node24 smoke app, React Native host, TCP channel/bridge, loopback integration | Keep as lab; assess which evidence/code is reusable |
| `feat/android-node24-keystore-provider` | diverged; 37 ahead, 2 behind | Android Keystore provider, host/bridge changes, docs and tests | Review unique changes and conflicts before any integration |
| `feat/android-node24-runtime-foundation` | ahead; 8 commits, 0 behind | Node24 runtime foundation, TCP bridge, host adjustments, tests/docs | Candidate for detailed focused review |
| `feat/android-node24-universal-host-app` | diverged; 13 ahead, 1 behind | MCP trust store, validation log, Universal Runtime test | Review overlap with newer main and other branches |
| `feat/android-react-native-host-app` | ahead; 33 commits, 0 behind | React Native app UI, Android app modules, Node24 runtime/bridge and workflows | Needs CI failure diagnosis and app/runtime integration review |

No branch was merged, deleted, or modified during this audit.

## CI/build evidence and gaps

- Main has a visible successful Connector Tests workflow run (#454) reported in the audit history.
- Main has documented JavaScript test evidence of 172 passing tests in a Termux validation record. This is recorded evidence, not a fresh execution in this audit.
- Android host/Keystore emulator test evidence exists in the project history.
- Recent runs associated with `feat/android-react-native-host-app` include failures in Connector Tests, Android React Native Host App Compile Check, and Android Discovery Host. The detailed job logs and root causes must be inspected before repair.
- Existing Android workflow evidence includes JDK 17, Android SDK platform/build tools 35, Gradle 8.9, host unit tests, host debug assembly, React Native bridge debug assembly, and emulator connected tests.
- `package.json` declares Node >=20, `npm test` using Node's test runner, and an integration-test script.
- The repository tree audit did not establish the presence of a Gradle Wrapper in `main`; verify this before selecting a reproducible build path.
- Do not install dependencies, download SDK/NDK/libnode, or trigger costly builds until the branch/build strategy and free storage/quota are checked.

## Proposed repair/build sequence

1. **Freeze baseline and audit evidence**
   - Record current main SHA, branch SHAs, workflow IDs/results, and tree inventory.
   - Preserve existing branches and historical validation logs.
2. **Inspect failing workflow logs**
   - Read failed step output and classify each failure as source, configuration, dependency, runner, SDK, or test issue.
   - Do not guess root cause from the workflow conclusion alone.
3. **Repair the smallest failing unit on its own branch**
   - Make a minimal, scoped change only after reviewing exact files and dependencies.
   - Run the focused test/build first; then the relevant suite.
   - Record commit SHA, exact commands, exit codes, and Git status.
4. **Review Node24/React Native architecture**
   - Decide whether Node24 is a native embedded runtime, separate process/service, or experimental TCP bridge in each branch.
   - Document security boundary, lifecycle, cancellation, permissions, and failure behavior.
   - Avoid duplicate runtime/bridge implementations without a chosen architecture.
5. **Establish reproducible Android build**
   - Confirm Gradle Wrapper or documented pinned Gradle strategy.
   - Pin JDK, SDK, build-tools, NDK, CMake, Node, npm, React Native/Gradle plugins, and libnode source/artifact hashes.
   - Check licenses, artifact provenance, ABI, API level, and free-tier download/build constraints.
6. **Build in layers**
   - JavaScript unit tests.
   - Android host unit tests.
   - Android bridge compilation/tests.
   - Runtime smoke test.
   - Host/app assembleDebug.
   - Emulator integration tests.
   - APK signature/install/launch and connector/trust/approval smoke tests on a real device.
7. **Release readiness gate**
   - No critical test failures.
   - Deny-by-default trust and explicit user approval verified.
   - Secrets are not logged or stored insecurely.
   - App lifecycle, errors, revocation, offline behavior and recovery documented.
   - APK provenance, SHA-256, signing type, install/launch result and device test evidence recorded.
8. **Cleanup only after validation**
   - Apply only approved entries from `CLEANUP-CANDIDATES.md`.
   - Keep recovery copy/tag and record every removed/moved path.
   - Run tests/build and review `git status --short` after cleanup.

## Termux tool inventory (read-only, to be run later by the user)

This repository audit cannot inspect installed tools on the user's Android/Termux device directly. A separate read-only inventory command should check versions and paths for:
- `termux-info`, `uname`, `df`, `du`
- `git`, `curl`, `wget`, `jq`, `python`
- `node`, `npm`
- `java`, `javac`, `gradle`
- `adb`, `aapt`, `apksigner`, `zipalign`
- `sdkmanager`, `ndk-build`, `cmake`, `ninja`
- Termux package list and Android SDK/NDK locations, if present

The inventory must not install, upgrade, remove, or clean packages. After repository cleanup is reviewed, use the results to decide which tools are needed for each branch and whether a phone-side APK build is feasible.

## Guardrails

- No other repository is in scope.
- Do not modify `main`.
- Do not merge or delete branches without separate explicit approval.
- Do not delete code, tests, docs, build artifacts, or tools based on filename alone.
- No paid service or dependency is assumed.
- No APK build or package installation was performed as part of this document commit.
