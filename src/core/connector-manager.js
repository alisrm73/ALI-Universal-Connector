import { validateValue } from "./schema-validator.js";
import { randomUUID } from "node:crypto";
import { INTERNAL_TRANSPORT_CAPABILITY } from "./internal-transport-capability.js";

export class ConnectorManager {
  constructor({ registry, policy, transportManager, requestApproval = async () => false, authorize }) {
    if (!registry || !policy) throw new TypeError("A registry and permission policy are required.");
    if (transportManager !== undefined && typeof transportManager.invoke !== "function") {
      throw new TypeError("A valid transport manager is required.");
    }
    if (typeof requestApproval !== "function") throw new TypeError("An approval handler is required.");
    if (authorize !== undefined && typeof authorize !== "function") {
      throw new TypeError("An authorization handler must be a function.");
    }
    this.registry = registry;
    this.policy = policy;
    this.transportManager = transportManager;
    this.requestApproval = requestApproval;
    this.authorize = authorize;
  }

  async invoke(connectorId, operation, input = {}, context = {}) {
    const signal = context.signal;
    if (signal !== undefined && !(signal instanceof AbortSignal)) {
      throw new TypeError("signal must be an AbortSignal.");
    }
    const throwIfAborted = () => {
      if (signal?.aborted) {
        const error = new Error("Connector operation was cancelled.");
        error.name = "AbortError";
        error.code = "CONNECTOR_CANCELLED";
        throw error;
      }
    };
    throwIfAborted();

    const manifest = this.registry.get(connectorId);
    if (!manifest) throw new Error(`Unknown connector: ${connectorId}`);
    const definition = manifest.operations[operation];
    if (!definition) throw new Error(`Operation "${operation}" is not declared by connector "${connectorId}".`);

    const principalId = context.principalId ?? "user:default";
    if (typeof principalId !== "string" || !principalId.trim()) throw new TypeError("A valid principal id is required.");
    const requestId = context.requestId ?? randomUUID();
    const resourceScope = context.resourceScope;

    if (this.authorize) {
      const authorized = await this.authorize({ principalId, connectorId, operation, resourceScope });
      throwIfAborted();
      if (authorized !== true) throw new Error(`Permission denied: ${connectorId}.${operation}`);
    }
    if (!this.policy.allows(connectorId, operation, { principalId, resourceScope })) {
      throw new Error(`Permission denied: ${connectorId}.${operation}`);
    }

    validateValue(input, definition.inputSchema, `input for ${connectorId}.${operation}`);

    const approvalRequired = definition.access === "write"
      || definition.access === "admin"
      || definition.approval === "required"
      || definition.approval === "policy";

    if (approvalRequired) {
      throwIfAborted();
      const approval = this.requestApproval({
        requestId, principalId, connectorId, connectorName: manifest.name,
        operation, access: definition.access, resourceScope: resourceScope ?? null,
        signal
      });
      const approved = signal ? await new Promise((resolve, reject) => {
        const onAbort = () => {
          const error = new Error("Connector operation was cancelled.");
          error.name = "AbortError";
          error.code = "CONNECTOR_CANCELLED";
          reject(error);
        };
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
        Promise.resolve(approval).then(
          value => { signal.removeEventListener("abort", onAbort); resolve(value); },
          error => { signal.removeEventListener("abort", onAbort); reject(error); }
        );
      }) : await approval;
      throwIfAborted();
      if (approved !== true) throw new Error(`Approval required: ${connectorId}.${operation}`);
    }

    const handler = this.registry.getHandler(connectorId, operation);
    if (!handler) throw new Error(`Handler unavailable: ${connectorId}.${operation}`);

    const invokeTransport = this.transportManager
      ? (channelId, request) => this.transportManager.invoke(
          channelId, request, INTERNAL_TRANSPORT_CAPABILITY, { signal }
        )
      : undefined;

    throwIfAborted();
    const result = await handler(input, { requestId, principalId, resourceScope, signal, invokeTransport });
    throwIfAborted();
    validateValue(result, definition.outputSchema, `output from ${connectorId}.${operation}`);
    return result;
  }
}
