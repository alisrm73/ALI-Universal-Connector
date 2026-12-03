# ALI-QX Custom STDIO Compatibility

## Purpose

ALI-QX currently exposes a custom newline-delimited JSON-RPC dialect over STDIO. It does not use the standard MCP `initialize` handshake expected by the generic `@modelcontextprotocol/client` transport.

The `AliQxStdioTransportAdapter` is an explicit compatibility transport for that dialect. It is implemented only in ALI-Universal-Connector; it does not change or patch ALI-QX.

## Protocol contract

The adapter:

1. Starts only an explicitly configured, allowlisted process with `shell: false`.
2. Sends `server/discover` using protocol version `2026-07-28`.
3. Includes both required metadata fields in every request:
   - `params._meta["io.modelcontextprotocol/protocolVersion"]`
   - `params._meta["io.modelcontextprotocol/clientCapabilities"]`
4. Reads server identity from `result._meta["io.modelcontextprotocol/serverInfo"]`.
5. Sends `tools/list` and validates the returned tool definitions.
6. Keeps the child process alive for later `tools/call` requests, using the same required metadata.
7. Closes the child process when the connector runtime closes.

It does not send the standard `initialize` or `notifications/initialized` messages.

## Runtime configuration

Use the separate `aliQxStdio` provider so this custom protocol is not confused with standard MCP STDIO:

```js
const runtime = createUniversalConnectorRuntime({
  aliQxStdio: {
    allowedCommands: ["node"],
    allowedEnvironmentKeys: [],
    servers: [{
      id: "ali-qx",
      name: "ALI-QX",
      version: "0.1.0",
      config: {
        command: "node",
        args: ["/absolute/path/to/ALI-QX/integrations/mcp-server/src/stdio.js"],
        cwd: "/absolute/path/to/ALI-QX/integrations/mcp-server"
      }
    }]
  }
});

try {
  const discovered = await runtime.discover("ali-qx.stdio");
  // Discovery reads server metadata and tool schemas; it does not call tools.
} finally {
  await runtime.close();
}
```

If the Termux project registry is intentionally enabled, add `ALI_QX_MCP_REGISTRY_DIR` to `allowedEnvironmentKeys` and supply its value in the server config's `env`. It remains opt-in; the adapter does not scan Downloads, home directories, or the device.

## Safety boundaries

- Process commands, executable paths, working directories, arguments, and environment keys are validated.
- No shell is used.
- Discovery performs only `server/discover` and `tools/list`; it does not invoke QX tools.
- MCP tools without explicit read-only annotations or configured access overrides default to `write` through the existing provider. Discovery does not grant permissions.
- ConnectorManager permission policy remains in force. Write operations still require the existing approval path.
- The adapter does not grant Android permissions, enumerate Android packages, or claim that ChatGPT is directly connected to the phone.
- ALI-QX files and source remain unchanged.

## Limits

The adapter accepts newline-delimited JSON-RPC responses up to 2 MiB, a bounded tool list, and a configurable per-request timeout. It supports the custom ALI-QX STDIO dialect described above, not arbitrary MCP dialects.


## ALI-QX operation access classification

The universal runtime applies a reviewed access override table to the dedicated
`aliQxStdio` provider because the current ALI-QX custom server does not publish
sufficient read-only annotations.

| Access | Operations |
| --- | --- |
| Read | `qx_environment_list`, `qx_project_select`, `qx_project_manifest_validate`, `qx_project_diagnose`, `qx_repair_propose`, `qx_repair_preview` |
| Write | `qx_project_draft_create`, `qx_project_review_submit`, `qx_project_approve`, `qx_project_list`, `qx_smart_test` |
| Admin | `qx_repair_execute` |

`qx_project_list` remains write because the current Termux provider may clean up
stale temporary files while listing projects. Separating that cleanup into its
own operation is deferred until a later ALI-QX change is explicitly authorized.
The reviewed ALI-QX overrides take precedence over per-server overrides; unknown
tools continue to default to write. A server-provided `destructiveHint` remains
admin under the generic MCP provider's existing rule.

This is classification only. It does not invoke tools, change ALI-QX, or grant
permissions. The existing permission and approval gates remain in force.
