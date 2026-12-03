# ALI Universal Connector — Architecture

## Goal
Build a standalone, modular layer that connects ALI products to external applications and services through explicit adapters. The project is free/open-source-first and must not require a paid API or subscription for its core functionality.

## Current foundation
- Connector registry with unique IDs and declared operations.
- Permission policy that denies access by default.
- Read operations require an explicit permission grant.
- Write and admin operations require explicit permission grants and per-invocation approval.
- Transport registry and lifecycle manager for approved adapters.
- Input and output schema validation using a bounded, dependency-free JSON Schema subset.
- MCP tool bridge that exposes only declared operations and routes every call through ConnectorManager.
- Stateless Streamable HTTP MCP endpoint with mandatory caller-supplied authentication and Host/Origin allowlists.
- Core policy logic remains dependency-light; the MCP adapter uses the official open-source Model Context Protocol TypeScript SDK and Zod 4.
- Platform-neutral credential vault boundary requiring an explicitly configured OS-backed or encrypted provider; no insecure fallback is available.

## Adapter contract
Each adapter declares a stable connector ID, display name and version; its supported operations; the access level of each operation (read, write, or admin); and a handler for each declared operation. Adapters must not receive broader permissions than the operations granted to them. New integrations are added as separate adapters rather than hard-coded into the core.

## MCP boundary
MCP exposes the operations already declared by application connectors. It is not itself an application connector and does not provide ALI-QX functionality. All MCP calls pass through ConnectorManager; no MCP handler receives direct access to TransportManager or application handlers. HTTP use requires an explicit authentication callback that returns a principal ID, plus configured Host and Origin allowlists.

## Security rules
1. No operation is allowed by default.
2. Write and admin operations require explicit approval for each invocation.
3. Credential secrets are never stored in manifests, source control, ordinary settings, audit logs, or error messages.
4. Credential storage requires a configured OS-backed or encrypted provider; no plaintext fallback exists.
5. Never log secrets or include them in errors.
6. No arbitrary shell execution or unrestricted code execution in the core.
7. Network access belongs in individual adapters and must use narrowly scoped endpoints and permissions.
8. Revoking a grant must immediately prevent subsequent calls through the manager.
9. Remote MCP exposure requires a trusted HTTPS front end or supported secure tunnel, strict host/origin validation, and real request authentication.

## Free-first policy
The core and its tests do not require a paid API or subscription. Protocol support uses open-source packages and standards. Optional hosting, tunnel, or third-party application services must not become mandatory dependencies of the connector core.

## Development stages
1. Core registry, permission policy and automated tests — implemented.
2. Transport lifecycle and operation schema validation — implemented.
3. MCP server adapter over stateless Streamable HTTP — implemented and locally verified.
4. Authentication integration, remote deployment and real application connectors — remaining.
5. ALI-QX application connector — only after the standalone connector is complete and approved; ALI-QX remains read-only during this project.

## Explicit non-goals for this milestone
- No automatic connection to user accounts.
- No bundled platform credential provider yet.
- No plaintext credential storage or insecure fallback.
- No unrestricted browser, filesystem, shell or network access.
- No changes to the ALI-QX repository.
- No APK build or Android application work.
