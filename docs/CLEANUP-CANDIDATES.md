# Cleanup Candidates — Review Only

- Repository: `alisrm73/ALI-Universal-Connector`
- Baseline: `main` at `6217638096f08540da151f142bb38711ab3d1bfb`
- Audit branch: `docs/repository-audit-build-cleanup-plan`
- Status: candidate register only. Nothing listed here has been deleted, moved, renamed, or merged.
- Rule: every candidate requires path-level dependency/history review and explicit user approval before cleanup.

## Decision codes

- **KEEP** — core source, security boundary, tests, build files, evidence or needed documentation.
- **REVIEW** — inspect content, usage, imports, workflow references, git history and branch uniqueness.
- **CONSOLIDATE** — possible documentation/test organization improvement, only after preserving all unique evidence.
- **MOVE** — possible separation into experiments/archive; preserve history and active references.
- **DELETE CANDIDATE** — no actual path currently approved for deletion. This category is intentionally empty until a full path inventory and dependency check proves an item obsolete.

## Main branch candidates

| Path or scope | Proposed action | Why it needs review | Risk / prerequisite |
|---|---|---|---|
| `README.md` | REVIEW / improve, not delete | Reported very short (139 bytes); lacks useful install/run/build and status guidance | Preserve project identity and add accurate quickstart; avoid documenting unverified features |
| `docs/ANDROID-NODE24-TERMUX-VALIDATION-LOG.md` | KEEP, then REVIEW for consolidation | Validation history is evidence; newer branch updates add to it | Never discard dated results; label environment, SHA, commands, limitations |
| `docs/ANDROID-NODEJS-MOBILE-COMPATIBILITY.md` | KEEP, REVIEW | Compatibility notes and prerequisites are important to runtime decisions | Check accuracy against chosen architecture and versions |
| Android Host and React Native Bridge source | KEEP | Core app/security/runtime components | No cleanup without dependency graph and tests |
| JavaScript and Android test files | KEEP | Safety net and integration proof | Do not remove tests just to shrink repository |
| CI workflow files | KEEP, REVIEW for duplication | Build/test reproducibility and branch validation | Retain required checks; don't disable failing checks as a cleanup shortcut |
| Test fixtures, scripts and permission policy assets | KEEP pending usage check | May be required by tests or runtime | Verify imports/workflow usage before considering any removal |
| Build outputs, APKs, archives, caches | REVIEW only if found | May be generated or obsolete, but may also be test fixtures/evidence | First verify exact paths, size, provenance, references and recovery copy |

## Experimental branch handling (not deletion requests)

| Branch | Suggested handling | What must be preserved/reviewed |
|---|---|---|
| `experiment/android-nodejs24-libnode` | KEEP as experiment or archive after review | JNI/C++, libnode fetch script, smoke app, permission-policy asset, ABI/build notes |
| `experiment/android-real-host-two-app-lab` | KEEP as lab until architecture decision | Two-app/loopback tests, TCP bridge, React Native channel, test server and CI workflow |
| `feat/android-node24-keystore-provider` | REVIEW for unique changes; no deletion | Keystore provider, credential-vault integration, bridge changes, tests/docs |
| `feat/android-node24-runtime-foundation` | REVIEW; likely runtime foundation candidate | Node24 runtime module, TCP bridge, build scripts, host modifications, tests |
| `feat/android-node24-universal-host-app` | REVIEW for overlap with main and runtime branch | Trust store, validation log and Universal Runtime test |
| `feat/android-react-native-host-app` | KEEP pending CI diagnosis and branch plan | App UI, native app, Node24 runtime, bridge, workflows and docs |

## Potential consolidation opportunities (not yet confirmed duplicates)

1. Node24 runtime/bridge implementations across:
   - `android-node24-smoke/` on experiment branches
   - `android-host/node24-runtime/`
   - `android-host/react-native-bridge/`
   - `experiments/node24-react-native-channel/`

   **Do not remove any of these based on similar names.** They may represent distinct integration approaches or test stages. First choose the target architecture, compare behavior/API/security/tests, then identify the one implementation to keep and the unique test/evidence to preserve.

2. Android host documentation and Node24 validation logs:
   - Compare README sections and docs across branches.
   - Consolidate repeated setup instructions only after preserving branch-specific test results, commit SHAs and known limitations.

3. CI workflows:
   - Review overlap among Android host, React Native host app, Node24 runtime and integration workflows.
   - Keep separate workflows if they validate distinct build layers or environments.
   - Do not delete/disable workflows just because they fail; diagnose failures first.

## Required checks before approving any deletion/move

For every exact candidate path, record:
- Path and current branch/commit.
- File type and size.
- `git log` history and whether it is the only copy of an implementation or test.
- Imports, references, scripts, workflow uses, docs links and package/build configuration references.
- Whether tests fail if removed or relocated.
- Whether the content contains unique validation evidence or recovery instructions.
- Replacement destination (if moved) and links updated.
- Backup/tag or recovery commit.
- Expected space saved and actual impact.
- Exact user-approved action.

## Cleanup execution plan

1. Produce a final exact-path inventory with KEEP / REVIEW / MOVE / DELETE CANDIDATE decisions.
2. Resolve all REVIEW items using source references, branch diffs, history and test coverage.
3. Propose a separate cleanup commit on this documentation/audit branch or a dedicated cleanup branch; never work directly on `main`.
4. Show the exact diff and expected impact before executing cleanup.
5. Wait for explicit approval of the concrete paths/actions.
6. Apply only approved operations.
7. Run focused tests, full required test suite and build checks; record failures without hiding them.
8. Verify `git status --short`, final SHA, branch diff, and restore procedure.
9. Keep branches until their unique work has been accounted for and the user approves any deletion.

## Current deletion status

**No file, folder, branch, dependency, APK, or Termux package is approved for deletion by this document.** The next cleanup stage is evidence collection and exact-path review, not deletion.
