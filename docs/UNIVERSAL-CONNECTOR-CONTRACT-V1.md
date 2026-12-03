# Universal Connector Contract v1
## Status
Implemented connector foundation, MCP Streamable HTTP server, and a permission-gated read-only ALI-QX MCP client connector, merged into `main` on 2026-12-03 (latest functional merge: `b45ea9e03c83275da0b7a890d036abec563fefa1`).
This document defines the boundary between the connector core, transport adapters, application connectors, and the permission system. The connector core and transport lifecycle foundation described below are implemented; production integrations and the remaining gaps in Section 12 are not claimed as complete.

## 1. Design goals
- One stable contract for different external applications and services.
- Keep transport details outside the connector core.
- Deny access by default; grant only named capabilities and operations.
- Separate permission grants from per-action approval.
- Never expose credentials to connector handlers unless a connector explicitly needs a scoped credential.
- Keep the core usable without a paid API, hosted service, or mandatory AI provider.
- Make every adapter replaceable and independently testable.

## 2. Architecture boundaries
1. **Connector Core** — validates manifests, stores registered connectors, resolves operations, enforces policy, and dispatches calls.
2. **Transport Adapter** — establishes and manages a communication channel (for example HTTPS API, MCP, local process/stdio, or a future supported protocol). It translates transport messages into the core invocation contract. A transport adapter must not grant permissions.
3. **Application Connector** — describes one external application and implements its declared operations using an approved transport adapter.
4. **Credential Vault** — stores secrets outside manifests, logs, and ordinary connector metadata. The core receives only a credential handle or a narrowly scoped credential provider.
5. **Permission Policy** — decides whether a connector operation is allowed for the current principal and resource scope.
6. **Approval Gate** — asks for explicit user approval for operations classified as sensitive or mutating. Approval is not a substitute for a permission grant.
7. **Audit Record** — records the decision and operation metadata without recording secret values or sensitive payloads.

## 3. Connector manifest
Every connector must declare a manifest with:
- `id`: stable, unique, lowercase identifier.
- `name`: human-readable name.
- `version`: connector contract/version identifier.
- `description`: optional purpose.
- `provider`: optional application/vendor identity.
- `transports`: supported transport identifiers and required configuration schema; never include secret values.
- `capabilities`: explicit high-level capability identifiers.
- `operations`: a non-empty map of operation definitions.

Each operation definition must include:
- `access`: one of `read`, `write`, or `admin`.
- `description`: what the operation does.
- `inputSchema` and `outputSchema`: optional during migration, but both are required before production connector certification. When present, they are validated at registration and enforced on every invocation.
- `resourceScopes`: the resource types/identifiers the operation may access.
- `approval`: `never`, `required`, or `policy`; policy may require approval based on context.
- `idempotency`: whether safe retry is supported.

Unknown manifest fields may be retained as namespaced metadata, but must never weaken security decisions. An operation not declared in the manifest is not callable.

## 4. Invocation contract
A normalized invocation contains:
- `requestId`: unique request identifier.
- `connectorId` and `operation`.
- `principal`: the user or authorized agent on whose behalf the call is made.
- `input`: schema-validated operation input.
- `resourceScope`: explicit target resource(s), where applicable.
- `deadline` and optional cancellation signal.
- `credentialRef`: optional opaque reference, never a raw secret in logs.

A normalized result contains either:
- `ok: true`, `data`, and safe metadata; or
- `ok: false`, a stable error `code`, safe `message`, and optional retry guidance.

Transport-specific envelopes must not leak into application connector handlers.

## 5. Transport contract
A transport adapter must implement a small lifecycle:
- `validateConfig(config)` — reject invalid or unsafe configuration.
- `connect(config, context)` — establish a channel without granting permissions.
- `invoke(channel, request)` — send one normalized request and return a normalized response.
- `health(channel)` — report connectivity without exposing credentials.
- `close(channel)` — release resources.

Requirements:
- HTTPS adapters must validate TLS certificates and must not silently downgrade to plaintext.
- Local-process adapters must use an explicit executable and argument list; never interpolate untrusted input into a shell command.
- MCP adapters must treat tool descriptions and remote responses as untrusted data and enforce local policy before dispatch.
- Network destinations must be constrained by connector configuration and an allowlist/policy to reduce SSRF risk.
- Timeouts, payload limits, cancellation, and bounded concurrency are mandatory defaults.
- A disconnected or unavailable transport fails closed; it must not fall back to a less secure transport automatically.

## 6. Permission model
Permissions are granted to a principal for a specific connector, operation, and optional resource scope.
- Default: deny.
- Grants are keyed by principal, connector, operation, and optional resource scope. Omitting the scope on a grant means connector-wide access; supplying a scope limits the grant to an exact flat key/value scope match.
- A connector registration does not grant permission.
- A transport connection does not grant permission.
- Granting `read` does not grant `write` or `admin`.
- `admin` is separate and must never be implied by `write`.
- Grants must be revocable; revocation takes effect before the next invocation.
- A connector cannot grant permissions to itself or another connector.
- Scope mismatch is a denial.
- Unknown operations and unknown permission levels are denials.

## 7. Approval model
Approval is a separate, explicit gate:
- Mutating operations (`write`) require approval by default.
- Destructive, external-publication, financial, account-security, or broad administrative actions require approval even if a future policy marks other writes as low-risk.
- Approval must identify the connector, operation, target/resource, and material effect.
- Approval is bound to one invocation and expires; it cannot be reused for another request.
- Missing, denied, expired, or ambiguous approval means no handler is called.
- The system must not infer approval from a prior grant, connection, or user silence.

## 8. Credentials and data handling
- Secrets are never stored in manifests, source control, ordinary settings, audit logs, or error messages.
- Use an OS-backed secure store where available; otherwise require an explicitly configured encrypted vault. Do not invent a plaintext fallback.
- Tokens should be scoped, short-lived where supported, and refreshable without exposing refresh tokens to application code.
- Redact authorization headers, cookies, tokens, and configured sensitive fields from logs.
- Disconnect/revoke must clear in-memory credential material and invalidate the relevant session where supported.
- Data collection is limited to the declared operation and resource scope.

## 9. Errors and audit
Stable error categories include: `CONNECTOR_NOT_FOUND`, `OPERATION_NOT_DECLARED`, `INVALID_MANIFEST`, `INVALID_INPUT`, `PERMISSION_DENIED`, `SCOPE_DENIED`, `APPROVAL_REQUIRED`, `APPROVAL_DENIED`, `TRANSPORT_UNAVAILABLE`, `TIMEOUT`, `RATE_LIMITED`, and `REMOTE_ERROR`.
Audit records include request ID, timestamp, principal, connector, operation, resource scope, decision, and result category. They must exclude secrets and avoid storing full payloads by default.

## 10. Versioning and compatibility
- This document is contract version `1`.
- Manifest, transport, and invocation versions are explicit and independently evolvable.
- Breaking changes require a new major contract version and migration notes.
- Connectors must declare supported contract versions; incompatible connectors are rejected rather than guessed into compatibility.

## 11. Acceptance criteria before production use
- Invalid manifests and undeclared operations are rejected.
- No access is possible without an explicit grant.
- Read, write, and admin permissions are independently enforced.
- A write without a one-time approval never reaches its handler.
- Revocation and resource-scope restrictions are tested.
- Transport failures, timeouts, oversized payloads, and cancellation fail safely.
- Credentials are absent from logs, errors, manifests, and test snapshots.
- Each transport adapter has isolated tests and does not bypass core policy.

## 12. Current implementation gap
The current foundation supports an in-memory connector registry, separate `read`/`write`/`admin` operation classes, principal- and scope-isolated grants, revocation, and one-invocation approval for write/admin operations. A transport registry and lifecycle manager are implemented with adapter registration, configuration validation, connect, invoke, health, and close. Transport channels are addressed by opaque IDs; closing removes the channel before adapter cleanup so a cleanup failure cannot leave it callable. Transport invocation now requires an internal capability held by `ConnectorManager`; application connector handlers receive a mediated invocation function only after the core permission and approval gates pass. Calling `TransportManager.invoke` directly without that capability is rejected and covered by an integration test. The transport layer does not grant permissions. The connector core also validates operation input before approval/handler dispatch and validates handler output before returning it, when the corresponding schema is declared. The dependency-free validator currently supports `type`, `properties`, `required`, `additionalProperties` (boolean), `items`, `enum`, `const`, numeric bounds, and string/array/object size bounds. Unsupported schema keywords and malformed schemas are rejected during registration. Schemas remain optional for backwards compatibility, so production connectors must declare both input and output schemas. The MCP server adapter is implemented as described in Section 17. A constrained read-only ALI-QX application connector is implemented as described in Section 19; no other production application connectors are included yet. Durable audit records, timeouts, cancellation, bounded concurrency, and network destination/SSRF controls are not yet implemented. These remain requirements, not features claimed as complete.

## 13. Foundation verification record
- Stable baseline: `main`, package version `0.1.0`.
- Merged pull request: [#1](https://github.com/alisrm73/ALI-Universal-Connector/pull/1).
- Merge commit: `584279eb667c53a064d6a21e9cd3d7ce48f811d4`.
- Validation commit: `21e9d96919890a74a076fb8a3e57e8af65f44245`.
- GitHub Actions run: [47008807952](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47008807952) — completed successfully; all job steps, including `Run test suite`, passed.
- Scope verified by this run: Node.js test suite configured by `.github/workflows/tests.yml` on Node.js 20.
- No APK was built, generated, or attached.
- This verification establishes the current connector-core and transport foundation only. It does not certify external integrations or the outstanding production requirements listed in Section 12.

## 14. Operation schema validation verification
- Added a dependency-free schema validator with a deliberately bounded supported keyword set.
- Connector registration rejects malformed schemas and unsupported keywords.
- Declared input schemas are enforced after permission checks and before approval/handler execution.
- Declared output schemas are enforced after handler completion and before results are returned.
- Schema failures use error code `SCHEMA_VALIDATION_FAILED` and do not include the rejected payload.
- Schemas remain optional for backwards compatibility; they are required for production connector certification.
- Dedicated GitHub Actions run: [47009613438](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47009613438) — completed successfully on Node.js 20; the test-suite step and all job steps passed.
- Merged pull request: [#2](https://github.com/alisrm73/ALI-Universal-Connector/pull/2).
- Merge commit: `3c0f7cc51aa00fbad7bdb8e0118c13c4b9fbea2d`.
- Tested head commit: `dbaf5f49e2f1d6d7715d3693b69174d81946dd83`.
- No APK was built, generated, or attached.

## 15. Secure credential vault boundary
- Added a platform-neutral `CredentialVault` API requiring an explicitly configured provider that declares `os-backed` or `encrypted` security.
- There is no plaintext, filesystem, environment-variable, or in-memory production fallback. Missing or invalid providers fail closed.
- Credentials are accepted as non-empty byte arrays and are never returned by `store`; callers receive an opaque random reference and non-secret scope metadata.
- Secret use is callback-scoped through `withCredential`, bound to the principal and connector. The temporary byte array is zeroed after the callback settles.
- Provider errors are replaced with generic errors to avoid disclosing provider-supplied secret-bearing messages.
- Provider implementations remain trusted security boundaries. The security-level declaration is not cryptographic proof; each concrete provider must be reviewed and tested for protected-at-rest storage, key management, scope enforcement, deletion, and failure behavior.
- Tests use an in-memory provider strictly as a test double. No production provider is bundled or claimed complete in this milestone.
- See [Secure Credential Vault Contract](CREDENTIAL-VAULT.md) for the provider interface and limitations.

## 16. Secure credential vault verification record
- Added `CredentialVault` and exported it from the package entry point.
- Added tests for secure-provider requirement, byte-only input, opaque references, scoped retrieval/deletion, callback-scoped use, buffer zeroing, and provider-error redaction.
- GitHub Actions run: [47058272202](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47058272202) — completed successfully on Node.js 20; all job steps, including `Run test suite`, passed.
- Merged pull request: [#3](https://github.com/alisrm73/ALI-Universal-Connector/pull/3).
- Merge commit: `cb47b0258bd5d878c87f37116053f97bbc193fe4`.
- No concrete production credential provider is included; platform-specific providers remain future work.
- No APK was built, generated, or attached.

## 17. MCP server adapter implementation and verification
- Added an MCP tool bridge that exposes only operations already declared by registered connector manifests. Tool names use the `connector-id.operation` form.
- MCP input validation is generated from the connector's supported JSON Schema subset using Zod 4.
- Every MCP tool call is dispatched through `ConnectorManager.invoke` with the authenticated `principalId`; the MCP adapter does not receive or call `TransportManager` directly.
- Existing permission grants, resource-scope checks, schema checks, and per-invocation write/admin approval remain enforced by the core manager.
- Added a stateless Streamable HTTP endpoint at `/mcp` using the official Model Context Protocol TypeScript SDK. The endpoint currently accepts POST requests and JSON responses.
- HTTP startup fails unless the caller supplies an explicit `authenticateRequest` callback. The callback must return a non-empty `principalId`; missing, rejected, or invalid identities receive HTTP 401.
- Host and Origin validation use explicit allowlists. The default bind address is loopback (`127.0.0.1`); remote exposure requires deliberate configuration, a trusted HTTPS tunnel/proxy, and a real authentication callback.
- No built-in OAuth provider, public deployment, or ChatGPT account connection is included yet. The read-only ALI-QX connector is described in Section 19; additional application connectors remain future work.
- Added an end-to-end test using the official MCP client SDK: it initializes a Streamable HTTP connection, discovers the registered tool, invokes it, and verifies the authenticated principal reaches the connector manager.
- GitHub Actions run [47060318732](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47060318732) completed successfully on Node.js 20: 41 tests passed, 0 failed, 0 skipped; all job steps succeeded.
- This verification establishes local Streamable HTTP protocol interoperability and adapter-level policy dispatch. It does not certify remote ChatGPT connectivity or a production authentication provider.
- No APK was built, generated, or attached.


## 18. MCP adapter stable merge record
- Pull request [#4](https://github.com/alisrm73/ALI-Universal-Connector/pull/4) was merged into `main`.
- Merge commit: `7c71e09abf55273342b7a73f75e1918f7fe4cf66`.
- Tested head commit: `57b6d54c84ec995703389356708bf61b310e7ece`.
- Final verification run: [47060460475](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47060460475) — completed successfully on Node.js 20; 41 tests passed, 0 failed, 0 skipped, and all job steps succeeded.
- Stable baseline: `main` at merge commit `7c71e09abf55273342b7a73f75e1918f7fe4cf66`, pending this post-merge documentation commit and its CI verification.
- No APK was built, generated, or attached. No files in ALI-QX were changed.


## 19. Read-only ALI-QX MCP client connector
- Read-only inspection of ALI-QX `main` confirmed an existing MCP STDIO server using protocol revision `2026-07-28`; no ALI-QX files were modified.
- Added `McpStdioTransportAdapter` using the official MCP TypeScript client SDK and automatic modern protocol negotiation.
- The adapter requires an explicitly allowlisted executable, an absolute script path and working directory, and a limited environment-variable allowlist. The SDK launches the child process with shell execution disabled.
- Added `createAliQxConnector`, which exposes only a curated allowlist of read-only project, environment, diagnostic, proposal, and Workspace inspection tools when their schemas are supported.
- Project approval, draft/review mutation, repair execution, smart-test execution, and QX language execution are not exposed by this connector.
- Every exposed tool call passes through `ConnectorManager` and requires an explicit permission grant. The MCP transport itself does not grant permission.
- Pull request [#5](https://github.com/alisrm73/ALI-Universal-Connector/pull/5) merged as `8f683fc465838d2885a393bb06213ca193fa03f0`; verification run [47061341167](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061341167) passed 47/47 tests.
- No ALI-QX files were changed; no APK was built or attached.

## 20. Safe channel metadata and MCP error forwarding
- Added `TransportManager.describe(channelId)` to return only cloned metadata explicitly exposed by an adapter for an open channel. It does not expose the raw channel, process handle, command configuration, or internal invocation capability.
- The MCP stdio adapter reports the connected server identity and discovered tool definitions through this metadata API. This lets the ALI-QX connector be assembled after one connection without starting a second discovery process.
- Pull request [#6](https://github.com/alisrm73/ALI-Universal-Connector/pull/6) merged as `f93eb768f146cccf03e455e5296b0cd12b509922`; verification run [47061545657](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061545657) passed 49/49 tests.
- Nested MCP tool content, structured results, and `isError` are now forwarded by the outer MCP server rather than being incorrectly represented as a successful response.
- Pull request [#7](https://github.com/alisrm73/ALI-Universal-Connector/pull/7) merged as `b45ea9e03c83275da0b7a890d036abec563fefa1`; verification run [47061706947](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061706947) passed 50/50 tests.
- Current stable baseline before this documentation update: `main` at `b45ea9e03c83275da0b7a890d036abec563fefa1`.
- No APK was built, generated, or attached. No files in ALI-QX were changed.


## 13. Trusted connector discovery and registration

The optional `ConnectorDiscovery` layer accepts explicitly registered provider implementations. A provider implements:

- `discover()` — returns connector descriptors containing `id`, `name`, and `version`.
- `load(connectorId)` — returns a definition containing `manifest` and `handlers`, compatible with `ConnectorRegistry`.

Providers are executable code. They must be installed and trusted out of band; discovery does not download, import, evaluate, or execute code supplied by a descriptor or manifest. Descriptors are metadata only.

Before registration, discovery validates descriptor shape, identifier syntax, duplicate IDs, existing registry conflicts, and exact agreement between descriptor metadata and the loaded manifest. The registry then validates the complete batch—including operation access declarations, schemas, and handlers—before mutating its map through `registerMany()`. A failed batch registers nothing. Each provider is limited to 100 descriptors per discovery run, and overlapping runs for the same provider are rejected.

Discovery does not create permission grants, approve operations, or bypass `ConnectorManager`, `PermissionPolicy`, transport validation, or approval gates. Newly registered connectors remain denied by default until separately granted by policy.

This is a provider extension point, not automatic discovery of every installed application. Application-specific providers still need to be implemented and explicitly registered. No third-party application integration is claimed merely because this layer exists.


## 14. Multi-protocol connector providers

The provider layer translates protocol-specific discovery into the existing connector manifest/handler contract. Providers are explicitly instantiated and registered with `ConnectorDiscovery`; discovery does not scan arbitrary applications or execute downloaded code.

### MCP STDIO
- `McpStdioConnectorProvider` connects only through a registered transport ID and its existing allowlisted MCP STDIO adapter.
- It converts the server's declared tools into connector operations and forwards calls through the invocation context supplied by `ConnectorManager`.
- A tool is classified as read only when `annotations.readOnlyHint` is exactly `true`. Otherwise it defaults to write; `destructiveHint: true` classifies it as admin.
- Tool schemas are subsequently checked by `ConnectorRegistry` and enforced by `ConnectorManager`.
- The provider owns its connected transport channels. Calling `close()` closes those channels and invalidates the discovered definitions.

### HTTP JSON APIs
- `HttpApiConnectorProvider` consumes explicit API definitions and uses the registered HTTPS JSON transport.
- Its current operation contract is read-only and accepts only GET/HEAD. Named path parameters are URI-encoded; selected query parameters are scalar-encoded.
- HTTPS host allowlisting, same-origin path validation, redirect rejection, JSON response checks, timeouts, and response limits remain enforced by the HTTP transport.
- Authenticated APIs, arbitrary request headers, request bodies, and mutating methods are intentionally outside this provider version.

Neither provider creates permission grants or approvals. The default-deny policy remains in force, and all registered operations still require an explicit principal grant. Write/admin operations discovered through MCP continue to require per-invocation approval.


## 15. Multi-protocol provider verification and stable merge
- Added `McpStdioConnectorProvider` for explicitly configured MCP STDIO servers and `HttpApiConnectorProvider` for explicitly described read-only HTTPS JSON APIs.
- Added provider lifecycle cleanup, safe path/query parameter encoding, MCP access-hint classification, class-instance provider support, and tests confirming that discovered operations remain behind permission grants and per-invocation write approval.
- Pull request [#16](https://github.com/alisrm73/ALI-Universal-Connector/pull/16) merged into `main`.
- Merge commit: `13aa59dc664126d70ffb938b9e7a886d23178418`.
- Post-merge GitHub Actions run [47082626759](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47082626759) completed successfully: 87 unit tests passed, 0 failed, 0 skipped; 2 live read-only integration tests passed, 0 failed.
- The pull-request and pre-merge branch runs [47082493008](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47082493008) and [47082474008](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47082474008) also completed successfully.
- HTTP API provider scope remains read-only (GET/HEAD). Authenticated account APIs, arbitrary headers, request bodies, and mutating HTTP methods are not certified by this milestone.
- No ALI-QX files were changed. No APK was built, generated, or attached.


## 16. Permission-gated HTTP API write operations
- The generic HTTP API provider supports GET/HEAD as `read`, POST/PUT/PATCH as `write`, and DELETE as `admin`. Access classification is derived from the HTTP method and cannot be lowered by an API definition.
- POST/PUT/PATCH may map one validated object/array input property through `bodyParam` to a JSON request body. GET/HEAD/DELETE cannot carry a request body through this provider.
- The HTTP transport accepts JSON request bodies only for POST/PUT/PATCH, sets a fixed JSON content type, and enforces a configurable `maxRequestBytes` limit (default 1 MiB; maximum 10 MiB). Arbitrary per-request headers remain unsupported.
- Every write/admin invocation continues through `ConnectorManager`: an explicit principal grant is required, followed by per-invocation approval. A denied approval prevents transport invocation.
- This milestone does not add authentication or credential acquisition for external account APIs. It does not relax HTTPS host allowlisting, same-origin path checks, redirect rejection, response-size limits, or JSON response validation.


## 17. HTTP API write support verification and stable merge
- Added permission-derived HTTP API operation levels: GET/HEAD = read, POST/PUT/PATCH = write, DELETE = admin. API definitions cannot downgrade these levels.
- Added schema-declared object/array request body mapping for POST/PUT/PATCH, fixed JSON content type, JSON-safe value validation, and bounded request size (default 1 MiB; maximum 10 MiB).
- Arbitrary per-request headers remain unsupported. Authentication and credential acquisition are not part of this milestone.
- Tests verify that missing grants block invocation, write/admin approval is requested per call, and denied approval prevents transport invocation.
- Pull request [#17](https://github.com/alisrm73/ALI-Universal-Connector/pull/17) merged successfully into `main`.
- Merge commit: `335ae475767fa8611d55afc19f02d347d1d00af0`.
- Pre-merge unit tests: 92 passed, 0 failed, 0 skipped. Two live read-only integration tests passed.
- Post-merge GitHub Actions run [47083592012](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47083592012) completed successfully.
- No ALI-QX files were changed. No APK was built, generated, or attached.


## 18. Remote MCP Streamable HTTP client transport
- Added a separate MCP Streamable HTTP client adapter using the already-pinned official `@modelcontextprotocol/client` SDK; the existing local MCP STDIO adapter remains unchanged.
- The SDK owns MCP JSON-RPC, initialization, protocol-version negotiation, session handling, protocol headers, SSE streams, bounded reconnection, and shutdown.
- Remote endpoints require HTTPS and an explicitly allowlisted hostname. Cross-origin requests, redirects, URL credentials, non-default ports, query strings, and fragments are rejected.
- Request and response messages are bounded (2 MiB default; 10 MiB maximum), request timeouts are bounded (15 seconds default; 120 seconds maximum), and tool discovery is bounded (64 default; 256 maximum).
- Added `McpStreamableHttpConnectorProvider` to discover remote tools using the existing connector discovery and permission model.
- Explicit `readOnlyHint: true` maps to read; explicit `destructiveHint: true` maps to admin; all other remote tools default to write.
- No arbitrary request headers, OAuth flow, or credential acquisition are added. All remote tool calls continue through `ConnectorManager` and its explicit grants and per-call approval policy.
- Existing MCP STDIO behavior and the inbound MCP HTTP server are not replaced.


## 19. Remote MCP Streamable HTTP verification and stable merge
- Pull request [#18](https://github.com/alisrm73/ALI-Universal-Connector/pull/18) merged successfully into `main`.
- Merge commit: `2e0506294a1bb73fb2230de81d303018d765c257`.
- Pull-request CI [47094841195](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47094841195) completed successfully.
- Post-merge CI [47094943003](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47094943003) completed successfully; unit tests and the live read-only integration job both passed.
- The tests cover HTTPS host restrictions, rejected credentials/non-default ports/query strings, protocol negotiation, tool discovery and invocation, provider discovery, malformed calls, and bounded responses.
- No changes were made to ALI-QX. No APK was built, generated, or attached. No branches were deleted.


## 20. Remote MCP runtime composition

- Added `createMcpStreamableHttpRuntime` as the supported composition entry point for the remote MCP client path.
- The factory registers `McpStreamableHttpTransportAdapter` in a new `TransportRegistry` under `mcp.streamable-http`, creates its `TransportManager`, constructs the connector registry and `ConnectorDiscovery`, creates `McpStreamableHttpConnectorProvider`, and registers that provider with discovery.
- The factory also creates a `PermissionPolicy` and `ConnectorManager` wired to the same registries and transport manager. The caller can supply the application's approval callback; if omitted, write/admin approval is denied by default.
- No remote server is contacted until the caller explicitly calls `runtime.discover()`. Discovery does not grant permissions. Every operation still requires an explicit principal grant; write/admin calls additionally require a successful per-invocation approval.
- `runtime.close()` closes provider-owned transport channels and invalidates the discovered handlers.
- This is a library composition API, not an automatically running service or user interface. The host application must instantiate the runtime with its own HTTPS hostname allowlist, trusted server definitions, authentication/configuration flow, and approval UI.
- End-to-end tests exercise runtime construction, transport/provider registration, connector discovery, a granted read invocation, denial without a principal grant, and denial of a write invocation when approval is refused. These tests use a deterministic fake MCP server; they do not certify connectivity to a particular third-party MCP endpoint.
- Pull request [#19](https://github.com/alisrm73/ALI-Universal-Connector/pull/19) merged successfully into `main` as `eed5536fa2c8c2686a96c37fcb8ec85d2c595637`.
- Pre-merge CI [47096538586](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47096538586) passed 99/99 unit tests and 2/2 live GitHub read-only integration tests.
- Post-merge CI [47096667370](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47096667370) passed 99/99 unit tests and 2/2 live GitHub read-only integration tests.
- No ALI-QX files were changed. No APK was built, generated, or attached. No branches were deleted.


## 21. Unified multi-protocol runtime composition and verification

- Added `createUniversalConnectorRuntime` as one composition entry point for the currently implemented generic providers: MCP STDIO, MCP Streamable HTTP, and HTTPS JSON APIs.
- The factory registers the matching transport adapters and providers in shared transport/connector registries, discovery, permission policy, and connector manager. Each protocol block is optional; at least one must be configured.
- The caller explicitly supplies trusted server/API definitions and destination/process allowlists. Runtime creation does not contact any endpoint or launch a local process. The caller must invoke `runtime.discover()` (all configured providers) or `runtime.discover(providerId)` (one provider).
- All discovered operations use the same `ConnectorManager`. No permission is granted by discovery; every operation requires a principal grant. Write/admin operations additionally require a successful per-invocation approval. The default approval callback denies.
- HTTP JSON methods default to GET/HEAD. Mutating methods must be explicitly added to `allowedMethods`; provider method classification remains GET/HEAD = read, POST/PUT/PATCH = write, DELETE = admin.
- `runtime.close()` closes provider-owned channels. The host application remains responsible for configuration UX, persistence, approval UX, and any authentication mechanism supported by a particular service.
- This is generic protocol composition, not automatic scanning of every installed phone application. An application must expose MCP/HTTPS JSON or have a trusted provider/API definition implemented by the host. OAuth and arbitrary HTTP authorization headers are not included.
- Added tests for all three transport/provider registrations without opening channels, invalid/empty runtime configurations, shared discovery of remote MCP and HTTP API connectors, granted reads, and denial of a write before transport dispatch when approval is refused.
- GitHub Actions run [47099026345](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47099026345) completed successfully: 102 unit tests passed, 0 failed, 0 skipped; 2 live read-only GitHub integration tests passed.
- The remote MCP and HTTP API portions of the new composition test use deterministic fake endpoints. This verifies runtime wiring and policy flow, not connectivity to a specific third-party MCP server or arbitrary external account API. No real local STDIO server was launched by this new runtime test.
- No ALI-QX files were changed. No APK was built, generated, or attached. No branches were deleted.

- Pull request [#20](https://github.com/alisrm73/ALI-Universal-Connector/pull/20) merged into `main` using squash merge.
- Merge commit: `0d1bfa89929f4261fba7cc19546fd6e1f6b01fbb`.
- Post-merge GitHub Actions run [47099344312](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47099344312) completed successfully: 102 unit tests passed, 0 failed, 0 skipped; 2 live read-only GitHub integration tests passed.

- Added a live integration test through `createUniversalConnectorRuntime` against GitHub's public HTTPS JSON API. It verifies the real HTTP provider discovery path, denies access before a principal grant, and successfully reads public repository metadata after the grant.
- GitHub Actions run [47099580193](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47099580193) completed successfully: 102 unit tests passed and 3 live read-only integration tests passed.


## 22. Real local MCP STDIO runtime verification

- Added `test-fixtures/universal-stdio-server.js`, a deterministic local child-process fixture speaking the MCP STDIO protocol used by the current client SDK.
- Added an end-to-end test through `createUniversalConnectorRuntime`: it launches the actual Node child process, discovers its tool, verifies that invocation is denied before a principal grant, grants the declared read operation, invokes the tool successfully, and closes the runtime.
- The first CI attempt exposed an incorrect expectation in the new test about the discovery result shape. The runtime had already launched the child process and completed discovery; the assertion was corrected to check the actual `ConnectorDiscovery` result. No production runtime code change was required.
- Pull request [#21](https://github.com/alisrm73/ALI-Universal-Connector/pull/21) merged successfully.
- Merge commit: `94559ba902f238ea31456aa3655d2865947f26d1`.
- Pull-request GitHub Actions run [47100106210](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47100106210) completed successfully: 103 unit tests passed, 0 failed, 0 skipped; 3 live read-only integration tests passed.
- This verifies local MCP STDIO child-process startup, discovery, permission enforcement, tool invocation, and shutdown using the deterministic fixture. It does not yet verify a third-party production MCP server or an actual ALI-QX installation.


## 23. Live remote MCP Streamable HTTP verification

- Added `integration-tests/mcp-streamable-http.integration.js` against the public, no-auth MCP test fixture documented at `https://mcptest.io/fixtures/echo-stateful/mcp`.
- The test runs through `createUniversalConnectorRuntime` and verifies real HTTPS connection, MCP protocol negotiation, remote tool discovery, registration, denial before an explicit principal grant, and successful invocation of the remote `echo` tool after the grant.
- The remote fixture marks `echo` as read-only. The connector correctly classifies it as `read` and does not request write approval. The test sends only a deterministic echo string and does not change external data.
- The first live attempt exposed that the schema validator rejected the standard JSON Schema `description` annotation. The validator now accepts this annotation only when it is a string; it remains non-operative metadata and does not weaken value validation. A focused unit test covers both acceptance and rejection of an invalid description type.
- A subsequent test assertion was aligned with the MCP response contract: `isError` is optional and may be absent on successful results.
- Pull request [#22](https://github.com/alisrm73/ALI-Universal-Connector/pull/22) merged successfully.
- Merge commit: `40e1c711285a9c8be65e7a05a238c910c9e37904`.
- Pull-request CI [47100945262](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47100945262) completed successfully: 104 unit tests passed, 0 failed, 0 skipped; 4 live integration tests passed.
- This is the first verified end-to-end connection from the unified runtime to an independently hosted public MCP Streamable HTTP server. It validates the public no-auth read-only echo path, not OAuth, authenticated services, or arbitrary third-party production servers.


## 24. Live MCP Stateless 2026-07-28 runtime verification

- Added `integration-tests/mcp-streamable-http-stateless.integration.js` against the public no-auth fixture at `https://mcptest.io/fixtures/echo-stateless/mcp`.
- The test runs through `createUniversalConnectorRuntime` and verifies negotiation/discovery of the stateless MCP 2026-07-28 protocol, remote tool registration, denial before an explicit principal grant, and successful read-only `echo` invocation after the grant.
- The fixture interaction is read-only and sends only a deterministic echo string. No credentials or external data mutations are involved.
- The existing MCP Streamable HTTP adapter and pinned SDK worked without production-code changes; the SDK's automatic version negotiation selected the stateless protocol successfully.
- Pull request [#23](https://github.com/alisrm73/ALI-Universal-Connector/pull/23) merged successfully.
- Merge commit: `a3c3be1164e05ec310f66c53ea5f20d36b0ebced`.
- Pull-request GitHub Actions run [47103098966](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47103098966) completed successfully: 104 unit tests passed, 0 failed, 0 skipped; 5 live integration tests passed, including the stateless 2026-07-28 fixture.
- This verifies interoperability with the public stateless test fixture. It does not certify OAuth, authenticated MCP servers, or every third-party server implementation.
