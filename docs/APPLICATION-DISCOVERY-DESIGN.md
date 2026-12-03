# Application Discovery — Design Contract

## Purpose

Add a platform-neutral discovery layer so a host can find installed or reachable applications, determine whether each application exposes a supported integration interface, and prepare a connector candidate for explicit registration.

The target is useful automatic discovery and safe connection setup. Discovery must not imply that every installed application is connectable.

## Current implementation boundary

The current universal runtime discovers connectors only from provider definitions configured by the host. It does not scan Android packages, inspect arbitrary application data, search the filesystem, or discover unknown network services automatically.

This design introduces a separate discovery lifecycle without changing the existing connector registration, transport, permission, or approval guarantees.

## Required lifecycle

Every candidate must move through distinct states:

1. **Application discovered** — a trusted discovery source reports an application identity and basic metadata.
2. **Integration capability detected** — a source or capability probe provides evidence of a supported interface, such as MCP STDIO, MCP Streamable HTTP, or a declared HTTPS JSON API.
3. **Connector candidate described** — the host has enough validated metadata and an explicit provider configuration to describe a possible connector.
4. **Connector registered** — a trusted provider loads the definition and the existing registry validates it atomically.
5. **Connection established** — the selected transport opens a channel and completes protocol discovery.
6. **Permission granted** — the principal receives an explicit operation grant.
7. **Operation approved** — each write/admin invocation receives its required per-call approval.

These states must not be collapsed. In particular, discovering an application or interface must never automatically grant permissions.

## Discovery source contract

The core should accept trusted, host-supplied discovery sources through a narrow interface. A source may enumerate application candidates and report capability evidence. It must not be allowed to register executable code, invoke application operations, grant permissions, or bypass the existing transport manager.

A candidate should contain only bounded metadata, for example:

- stable source-scoped candidate ID;
- display name and optional version;
- platform/package identity when supplied by the host;
- source type and evidence describing how it was found;
- declared integration capabilities, if actually observed;
- optional user-facing setup requirements.

A capability report must distinguish observed evidence from an unverified suggestion. A package name or application label alone is not proof of an MCP or HTTP integration.

The core must validate candidate shape, enforce result-count and size limits, reject duplicate candidate IDs within a source run, and return source errors without silently treating failed probes as successful discovery.

## Supported discovery-source families

### Android host source

A future Android host adapter may use only platform APIs and permissions actually available to that host to enumerate eligible installed packages, inspect declared intents/deep links, and expose approved integration entry points.

The Node.js core cannot enumerate Android packages by itself. Android package discovery therefore belongs in a separately implemented host adapter. It must not use unrestricted shell execution or infer that an app is connectable merely because it is installed.

### Local MCP configuration source

A host may supply explicitly selected MCP server configurations or scan only narrowly configured, user-approved configuration locations. The source must not execute arbitrary discovered commands during enumeration.

Executable paths, arguments, working directories, environment keys, and server definitions remain subject to the existing transport allowlists and validation. Discovery should first describe a candidate; protocol connection and tools/list happen only in the later connection phase.

### Remote MCP / HTTPS capability source

Remote discovery must start from explicit trusted catalogs, user-supplied endpoints, or host-provided known service records. It must not scan arbitrary IP ranges, perform unrestricted network probing, or treat a domain's existence as proof of a supported integration.

MCP Streamable HTTP continues to require HTTPS and the existing host allowlist. HTTPS JSON APIs require an explicit API description and allowed host. Authentication/OAuth is not introduced by this discovery design.

### Provider catalog source

A catalog may describe known provider packages or integration templates. Catalog entries are untrusted metadata until the host validates and installs a trusted provider implementation. The core must never dynamically import or execute code solely because a catalog advertised it.

## Automatic connection policy

The desired user experience is automatic discovery and, where safe and useful, automatic preparation/connection to an already trusted and explicitly configured integration.

Automatic connection is allowed only when all required conditions are already satisfied:

- the discovery source is trusted and enabled by the host;
- the candidate exposes a supported protocol with sufficient evidence;
- its endpoint or executable configuration passes the applicable allowlists;
- the host has the platform permission needed to reach it;
- the provider implementation is already trusted and installed.

If any condition is missing, report the candidate and the exact missing requirement rather than silently skipping the distinction or attempting a broader access path.

No discovery path may silently install an application/provider, request or grant Android permissions, acquire account credentials, or approve write/admin operations.

## Security and privacy requirements

- Discovery is metadata-only until the explicit connection phase.
- No arbitrary shell commands, code loading, filesystem traversal, or network scanning.
- Use source-specific allowlists and bounded timeouts/results.
- Treat application names, package metadata, catalogs, and remote descriptions as untrusted input.
- Do not expose private app data or secrets in candidate metadata or logs.
- Do not grant operation permissions during discovery or registration.
- Keep existing per-operation grant, schema validation, and write/admin approval checks mandatory.
- Support source-level enable/disable and close/cancellation lifecycle.
- Make partial source failures visible and isolated; one unavailable source must not erase successful results from other sources.

## Incremental implementation plan

1. Add and test the platform-neutral discovery-source contract and candidate validation. No Android APIs or real device scanning in this step.
2. Add a local MCP configuration source that consumes only explicitly supplied/approved configuration records; test candidate discovery separately from process execution.
3. Add capability verification for configured MCP STDIO and Streamable HTTP candidates using the existing transports and allowlists.
4. Define the Android host adapter boundary. Implement it only when a real Android host component exists; do not claim package scanning from the Node.js core.
5. Add optional trusted provider-catalog ingestion with strict metadata validation and no dynamic code execution.
6. Integrate candidate selection with the existing provider registration lifecycle while preserving explicit permission grants and per-call approval.

## Acceptance criteria

- Discovery can report an installed/reachable application candidate without registering or connecting it.
- Capability detection reports only evidence actually observed.
- Unverified candidates remain candidates and are not represented as working connectors.
- No candidate receives permission grants as a side effect of discovery or registration.
- No process or network request is started during metadata-only enumeration.
- Source limits, malformed metadata, duplicate IDs, timeouts, and source failures are covered by tests.
- Existing connector, transport, permission, approval, and live integration tests remain green.
- Documentation clearly states that Android package enumeration requires a future Android host adapter.


## Step 1 implementation status

The platform-neutral metadata discovery contract is implemented in `src/core/application-discovery.js` and exported as `ApplicationDiscovery`.

A host registers trusted source objects with `discover({ signal })`. Each source returns candidate metadata only. The core validates candidate fields, protocol capability claims against observed evidence, per-source duplicate IDs, candidate counts, serialized byte limits, and bounded execution time. Source failures are isolated in the aggregate result so successful sources remain visible. A source may implement `close()`; closing the discovery manager aborts active source signals and closes registered sources.

Example:

```js
const applicationDiscovery = new ApplicationDiscovery({
  sources: [{
    id: "host.packages",
    source: {
      discover: async ({ signal }) => {
        // Return metadata from an authorized host API.
        // Do not execute discovered applications or connect to them here.
        return [];
      },
      close: async () => {}
    }
  }]
});

const result = await applicationDiscovery.discover();
```

This first step is deliberately separate from `ConnectorDiscovery`: application candidates are not connector manifests and are not registered as connectors. It does not scan Android packages itself, start MCP processes, make network requests, or grant permissions. Those behaviors require later host/provider adapters and separate tests.

The focused automated tests are in `test/application-discovery.test.js`.


### CI verification — PR #29

- Pull request: https://github.com/alisrm73/ALI-Universal-Connector/pull/29
- GitHub Actions run: `47115367616` (Connector Tests, run 198)
- Unit tests: 126 passed, 0 failed.
- Live integration tests: 2 passed, 0 failed, 3 skipped because the GitHub unauthenticated API rate limit was exhausted for the runner.
- Pull request merged by squash; merge commit: `d0d85539eda70d300b90e03760f260103cd2d12d`.

The skipped live tests are an external rate-limit limitation, not test failures. The live MCP Stateless and Streamable HTTP checks passed.


## Step 2 implementation — approved local MCP configuration source

`LocalMcpConfigDiscoverySource` is implemented in `src/sources/local-mcp-config-discovery-source.js`.

- It accepts only host-supplied records marked `approved: true`.
- It supports local MCP STDIO configuration metadata and validates the command, bounded argument list, working directory, and bounded environment map.
- It rejects unknown config fields, including shell execution options.
- It reports the declared MCP STDIO interface as a configured capability backed by the explicit approved-config evidence.
- It never spawns the configured process or performs MCP handshake/tool discovery.
- Candidate metadata excludes the command, arguments, working directory, and environment values. The host can retrieve a defensive copy of the explicitly approved configuration from the source object for a later, separately controlled connection phase.
- Tests verify no configuration details leak into candidate metadata, approval is required, invalid records are rejected, and returned configuration copies cannot mutate source state.

This source discovers configured integration candidates, not arbitrary installed applications. Android package enumeration remains a separate future host adapter.


### CI verification — PR #30

- Pull request: https://github.com/alisrm73/ALI-Universal-Connector/pull/30
- GitHub Actions run: `47115786702` (Connector Tests, run 206)
- Unit tests: 133 passed, 0 failed.
- Live integration tests: 5 passed, 0 failed, 0 skipped.
- Pull request merged by squash; merge commit: `5f0789ac0f88603348e3f0a4820930e9c36b851b`.
