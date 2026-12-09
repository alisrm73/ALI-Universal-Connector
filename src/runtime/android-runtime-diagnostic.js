const NETWORK_PATTERN = /ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|fetch failed|network|socket hang up/i;
const HTTP_PATTERN = /HTTP_STATUS_ERROR|HTTP status|status code|HTTP [45][0-9]{2}|status: [45][0-9]{2}/i;
const PROTOCOL_PATTERN = /MCP|protocol|JSON.?RPC|initialize|tools list|invalid response/i;
const CONFIG_PATTERN = /invalid .*config|malformed|configuration|allowlist|approved.*config/i;

/**
 * Return only an allowlisted diagnostic code. Never forward provider messages,
 * endpoint URLs, headers, or credentials to the Android UI.
 */
export function androidRuntimeDiagnosticCode(error, { stage = "provider_discovery" } = {}) {
  const details = [
    typeof error === "string" ? error : "",
    typeof error?.code === "string" ? error.code : "",
    typeof error?.name === "string" ? error.name : "",
    typeof error?.message === "string" ? error.message : ""
  ].join(" ");
  if (NETWORK_PATTERN.test(details)) return "network_error";
  if (HTTP_PATTERN.test(details)) return "http_error";
  if (CONFIG_PATTERN.test(details)) return "invalid_config";
  if (PROTOCOL_PATTERN.test(details)) return "protocol_error";
  if (stage === "integration_config" || stage === "application_interfaces") {
    return "host_bridge_error";
  }
  if (stage === "provider_discovery") return "provider_discovery_error";
  return "runtime_sync_error";
}
