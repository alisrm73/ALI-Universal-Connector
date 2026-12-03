# Generic Application Connector Template

## Purpose

Use `createConnector()` to define an application connector without coupling it to ALI-QX or to a particular transport. The template creates a standard manifest/handler pair that can be registered with the existing `ConnectorRegistry`.

## Boundaries

- The generic connector factory contains no ALI-QX imports, paths, commands, or environment variables.
- Application-specific behavior belongs in the connector's handlers.
- Transport-specific communication belongs in a registered transport adapter.
- The factory does not connect to an application, grant permissions, or approve actions.
- `ConnectorManager` remains responsible for permission checks, input/output schema validation, and write/admin approval.
- Register each connector with a unique ID. Each connector receives its own explicit permission grants.

## Minimal example

```js
import {
  createConnector,
  ConnectorRegistry,
  PermissionPolicy,
  ConnectorManager
} from "ali-universal-connector";

const inventory = createConnector({
  id: "inventory.example",
  name: "Example Inventory",
  version: "1.0.0",
  description: "Example application connector",
  operations: {
    getItem: {
      access: "read",
      approval: "never",
      inputSchema: {
        type: "object",
        properties: { itemId: { type: "string", minLength: 1 } },
        required: ["itemId"],
        additionalProperties: false
      },
      outputSchema: {
        type: "object",
        properties: { itemId: { type: "string" }, name: { type: "string" } },
        required: ["itemId", "name"],
        additionalProperties: false
      }
    }
  },
  handlers: {
    getItem: async ({ itemId }, context) => {
      // Call the application's approved API/client here.
      // Keep secrets out of manifests, logs, and returned metadata.
      return { itemId, name: "Example item" };
    }
  }
});

const registry = new ConnectorRegistry();
registry.register(inventory.manifest, inventory.handlers);

const policy = new PermissionPolicy();
policy.grant({
  principalId: "user:owner",
  connectorId: "inventory.example",
  operations: ["getItem"]
});

const manager = new ConnectorManager({ registry, policy });
const item = await manager.invoke(
  "inventory.example",
  "getItem",
  { itemId: "item-123" },
  { principalId: "user:owner" }
);
```

## Adding another application

Call `createConnector()` again with a different connector ID, its own operation schemas, and its own handlers. Register it with the same registry. No ALI-QX code or generic core code needs to be changed merely to add another application definition.

## Certification boundary

This template is a reusable definition helper, not a production certification of an application integration. Each real connector still needs:
- Reviewed endpoint/process configuration and transport adapter selection.
- Explicit least-privilege permission grants.
- Input and output schemas for every production operation.
- Tests for successful calls, invalid data, permission denial, transport failure, and approval behavior for mutating operations.
- A review of authentication, rate limits, timeouts, audit requirements, and application-specific side effects.
