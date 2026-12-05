import { validateValue } from "./schema-validator.js";
import { createRuntimeId } from "./runtime-compat.js";
import { INTERNAL_TRANSPORT_CAPABILITY } from "./internal-transport-capability.js";

export class ConnectorManager {
  constructor({ registry, policy, transportManager, requestApproval = async () => false, createId = createRuntimeId }) {
    if (!registry || !policy) throw new TypeError("A registry and permission policy are required.");
    if (transportManager !== undefined && typeof transportManager.invoke !== "function") {
      throw new TypeError("A valid transport manager is required.");
    }
    if (typeof requestApproval !== "function") throw new TypeError("An approval handler is required.");
    if (typeof createId !== "function") throw new TypeError("An ID provider is required.");
    this.registry = registry;
    this.policy = policy;
    this.transportManager = transportManager;
    this.requestApproval = requestApproval;
    this.createId = createId;
  }

  async invoke(connectorId, operation, input = {}, context = {}) {
    const manifest = this.registry.get(connectorId);
    if (!manifest) throw new Error(`Unknown connector: ${connectorId}`);
    const definition = manifest.operations[operation];
    if (!definition) throw new Error(`Operation "${operation}" is not declared by connector "${connectorId}".`);

    const principalId = context.principalId ?? "user:default";
    if (typeof principalId !== "string" || !principalId.trim()) throw new TypeError("A valid principal id is required.");
    const requestId = context.requestId ?? this.createId();
    const resourceScope = context.resourceScope;

    if (!this.policy.allows(connectorId, operation, { principalId, resourceScope })) {
      throw new Error(`Permission denied: ${connectorId}.${operation}`);
    }

    validateValue(input, definition.inputSchema, `input for ${connectorId}.${operation}`);

    const approvalRequired = definition.access === "write"
      || definition.access === "admin"
      || definition.approval === "required"
      || definition.approval === "policy";

    if (approvalRequired) {
      const approved = await this.requestApproval({
        requestId, principalId, connectorId, connectorName: manifest.name,
        operation, access: definition.access, resourceScope: resourceScope ?? null
      });
      if (approved !== true) throw new Error(`Approval required: ${connectorId}.${operation}`);
    }

    const handler = this.registry.getHandler(connectorId, operation);
    if (!handler) throw new Error(`Handler unavailable: ${connectorId}.${operation}`);

    const invokeTransport = this.transportManager
      ? (channelId, request) => this.transportManager.invoke(
          channelId, request, INTERNAL_TRANSPORT_CAPABILITY
        )
      : undefined;

    const result = await handler(input, { requestId, principalId, resourceScope, invokeTransport });
    validateValue(result, definition.outputSchema, `output from ${connectorId}.${operation}`);
    return result;
  }
}
