# ALI Universal Connector — Architecture

## Goal
Build a standalone, modular layer that connects ALI products to external applications and services through explicit adapters. The project is free/open-source-first and must not require a paid API or subscription for its core functionality.

## Current foundation
- Connector registry with unique IDs and declared operations.
- Permission policy that denies access by default.
- Read operations require an explicit permission grant.
- Write operations require both an explicit permission grant and per-call approval.
- Dependency-free Node.js runtime; tests use the built-in Node test runner.
- Optional per-operation input/output schemas are validated at registration and enforced by the connector manager using a bounded, dependency-free JSON-schema subset.
- Platform-neutral credential vault boundary requiring an explicitly configured OS-backed or encrypted provider; no insecure fallback is available.

## Adapter contract
Each adapter declares a stable connector ID, display name and version; its supported operations; the access level of each operation (read or write); and a handler for each declared operation. Adapters must not receive broader permissions than the operations granted to them. New integrations are added as separate adapters rather than hard-coded into the core.

## Security rules
1. No operation is allowed by default.
2. Write operations require explicit approval for each invocation.
3. Credential secrets are never stored in manifests, source control, ordinary settings, audit logs, or error messages.
4. Credential storage requires a configured OS-backed or encrypted provider; no plaintext fallback exists.
5. Never log secrets or include them in errors.
6. No arbitrary shell execution or unrestricted code execution in the core.
7. Network access belongs in individual adapters and must use narrowly scoped endpoints and permissions.
8. Revoking a grant must immediately prevent subsequent calls through the manager.

## Free-first policy
The core has no runtime dependencies and uses Node.js built-in functionality only. Optional adapters may use free/open protocols and services. A paid provider or API must never be mandatory for the core.

## Development stages
1. Core registry, permission policy and automated tests.
2. Adapter interface and local mock integrations.
3. Platform-neutral secure credential vault contract (implemented); concrete platform providers remain separate.
4. Real integrations selected by the owner, tested independently.
5. Optional ALI-QX integration only after this repository is complete and approved.

## Explicit non-goals for this milestone
- No automatic connection to user accounts.
- No bundled platform credential provider yet.
- No plaintext credential storage or insecure fallback.
- No unrestricted browser, filesystem, shell or network access.
- No changes to the ALI-QX repository.
