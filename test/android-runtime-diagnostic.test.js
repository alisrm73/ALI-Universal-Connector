import test from "node:test";
import assert from "node:assert/strict";
import { androidRuntimeDiagnosticCode } from "../src/runtime/android-runtime-diagnostic.js";

test("classifies network failures without returning their message", () => {
  assert.equal(androidRuntimeDiagnosticCode(new Error("fetch failed: https://user:secret@example.test")), "network_error");
});

test("classifies HTTP response failures", () => {
  assert.equal(androidRuntimeDiagnosticCode({ code: "HTTP_STATUS_ERROR", message: "HTTP 401" }), "http_error");
});

test("classifies MCP protocol failures", () => {
  assert.equal(androidRuntimeDiagnosticCode("MCP initialize response was invalid"), "protocol_error");
});

test("classifies invalid saved configuration", () => {
  assert.equal(androidRuntimeDiagnosticCode(new TypeError("Invalid approved HTTPS API configuration.")), "invalid_config");
});

test("uses a safe stage fallback for unknown failures", () => {
  assert.equal(androidRuntimeDiagnosticCode(new Error("opaque failure"), { stage: "integration_config" }), "host_bridge_error");
  assert.equal(androidRuntimeDiagnosticCode(new Error("opaque failure"), { stage: "provider_discovery" }), "provider_discovery_error");
  assert.equal(androidRuntimeDiagnosticCode(new Error("opaque failure"), { stage: "status_report" }), "runtime_sync_error");
});
