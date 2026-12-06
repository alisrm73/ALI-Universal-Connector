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
- MCP STDIO client adapter and a curated read-only ALI-QX connector; tool calls pass through the same permission manager.
- Safe adapter-declared channel metadata discovery without exposing raw transport channels.
- Stateless Streamable HTTP MCP endpoint with mandatory caller-supplied authentication and Host/Origin allowlists.
- Core policy logic remains dependency-light; the MCP adapter uses the official open-source Model Context Protocol TypeScript SDK and Zod 4.
- Platform-neutral credential vault boundary requiring an explicitly configured OS-backed or encrypted provider; no insecure fallback is available.

## Adapter contract
Each adapter declares a stable connector ID, display name and version; its supported operations; the access level of each operation (read, write, or admin); and a handler for each declared operation. Adapters must not receive broader permissions than the operations granted to them. New integrations are added as separate adapters rather than hard-coded into the core.

## MCP boundary
MCP exposes operations declared by application connectors. The universal connector provides a stateless Streamable HTTP server for MCP hosts and an MCP STDIO client for local application servers. The ALI-QX connector consumes the existing ALI-QX STDIO server and exposes a curated read-only tool set. All external tool calls pass through ConnectorManager; no MCP handler receives direct access to application handlers or TransportManager invocation. HTTP use requires an authentication callback that returns a principal ID, plus configured Host and Origin allowlists. `createBearerToken()` issues a random 256-bit opaque token with an expiry of at most 30 days; `createBearerTokenAuthenticator()` verifies explicitly provisioned token records and returns only the associated principal ID. Tokens must be delivered and stored by the host securely; the connector does not persist them, expose them in URLs, or provide an insecure fallback. Revocation is performed by removing a token record and rebuilding the authenticator.

## Security rules
1. No operation is allowed by default.
2. Write and admin operations require explicit approval for each invocation.
3. Credential secrets are never stored in manifests, source control, ordinary settings, audit logs, or error messages.
4. Credential storage requires a configured OS-backed or encrypted provider; no plaintext fallback exists.
5. Never log secrets or include them in errors.
6. No arbitrary shell execution or unrestricted code execution in the core.
7. Network access belongs in individual adapters and must use narrowly scoped endpoints and permissions. The default HTTPS JSON transport resolves every DNS answer, rejects non-public IPv4/IPv6 destinations, and pins the socket lookup to a validated address while retaining TLS hostname verification; redirects remain disabled. Every DNS answer must be public; mixed public/private answer sets fail closed. An explicitly injected custom fetch implementation is a trusted host override and must enforce equivalent network controls.
8. Revoking a grant must immediately prevent subsequent calls through the manager.
9. Remote MCP exposure requires a trusted HTTPS front end or supported secure tunnel, strict host/origin validation, and real request authentication.

## Free-first policy
The core and its tests do not require a paid API or subscription. Protocol support uses open-source packages and standards. Optional hosting, tunnel, or third-party application services must not become mandatory dependencies of the connector core.

## Development stages
1. Core registry, permission policy and automated tests — implemented.
2. Transport lifecycle and operation schema validation — implemented.
3. MCP server adapter over stateless Streamable HTTP — implemented and locally verified.
4. Read-only ALI-QX MCP client connector — implemented and tested; ALI-QX repository remains unchanged.
5. Production authentication integration, remote deployment and additional application connectors — remaining.

## Explicit non-goals for this milestone
- No automatic connection to user accounts.
- No bundled platform credential provider yet.
- No plaintext credential storage or insecure fallback.
- No unrestricted browser, filesystem, shell or network access.
- No changes to the ALI-QX repository.
- No APK build or Android application work.

## Multi-protocol provider layer
- `ConnectorDiscovery` accepts trusted provider objects, including class instances, while preserving their method receiver.
- `McpStdioConnectorProvider` discovers tools from explicitly configured local MCP STDIO servers. Only tools marked `readOnlyHint: true` are classified as read; other tools default to write, and destructive tools are classified as admin.
- `HttpApiConnectorProvider` converts explicitly described HTTPS JSON API operations into ordinary connector operations. GET/HEAD are classified as `read`, POST/PUT/PATCH as `write`, and DELETE as `admin`. Mutating methods must be deliberately enabled in the HTTP transport's `allowedMethods`; write/admin calls still require an explicit principal grant and per-invocation approval. The provider does not itself implement OAuth, credential acquisition, or arbitrary per-request authorization headers.
- The Render MCP host accepts multiple trusted HTTPS JSON API definitions through `MCP_HTTP_APIS`, with an explicit `MCP_HTTP_ALLOWED_HOSTS` allowlist. `MCP_HTTP_ALLOWED_METHODS` defaults to GET/HEAD. The legacy GitHub API definition remains only as a backwards-compatible default when no custom definitions are supplied. The host grants discovered read operations to its authenticated principal; write/admin operations receive no automatic grant.
- Both providers produce ordinary connector definitions. Registration remains atomic, new connectors receive no grants, and calls continue through `ConnectorManager` and the registered transport.
- The default HTTP JSON transport rejects private, loopback, link-local, reserved, multicast, documentation, and other non-global DNS answers for IPv4 and IPv6. It validates all returned addresses and pins the connection to one validated address, preventing a second DNS resolution from redirecting the socket to an internal target. TLS SNI and certificate verification continue to use the configured hostname. Custom injected fetch implementations are trusted overrides and are outside this default transport guarantee.\n- HTTP API provider operations support GET/HEAD (`read`), POST/PUT/PATCH (`write`), and DELETE (`admin`). Mutating methods must be enabled in the transport's `allowedMethods`; write/admin calls require an explicit principal grant and per-invocation approval. POST/PUT/PATCH may send one schema-validated JSON body parameter within the configured request-size limit. OAuth, credential acquisition, and arbitrary per-request headers are not provided.
