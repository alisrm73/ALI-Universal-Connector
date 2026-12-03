# JSON Schema Compatibility

## Purpose

The connector schema validator supports the JSON Schema constructs used by discovered MCP tools while retaining strict validation of unsupported schema forms.

## Supported compatibility additions

- Union `type` arrays containing one or more unique supported type names, including `["string", "null"]`.
- Schema-valued `additionalProperties`, recursively validated as a schema and applied to every undeclared object property.
- Boolean `additionalProperties` behavior remains unchanged: `false` rejects undeclared properties, while `true` permits them without an additional constraint.

Malformed or unsupported type arrays and invalid `additionalProperties` definitions are rejected during connector registration. Values of undeclared properties are validated against the supplied additional-properties schema at invocation time.

## Regression coverage

Tests cover valid nullable string values, valid strings, mismatched union values, additional properties matching and failing their schema, and malformed schema declarations.

## CI verification and stable merge

- GitHub Actions run [47109701205](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47109701205) completed successfully.
- Unit tests: **112 passed, 0 failed**.
- Live integration tests: **5 passed, 0 failed**.
- Pull request [#26](https://github.com/alisrm73/ALI-Universal-Connector/pull/26) was squash-merged into `main`.
- Merge commit: `c5f11071364e2fd73d628f87b97e73a0ae84f3ea`.
- The change is limited to the universal connector and its tests. No ALI-QX files were modified.
