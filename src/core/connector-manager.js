export class ConnectorManager {
  constructor({ registry, policy, requestApproval = async () => false }) {
    if (!registry || !policy) throw new TypeError("A registry and permission policy are required.");
    this.registry = registry;
    this.policy = policy;
    this.requestApproval = requestApproval;
  }

  async invoke(connectorId, operation, input = {}) {
    const manifest = this.registry.get(connectorId);
    if (!manifest) throw new Error(`Unknown connector: ${connectorId}`);
    const definition = manifest.operations[operation];
    if (!definition) throw new Error(`Operation "${operation}" is not declared by connector "${connectorId}".`);
    if (!this.policy.allows(connectorId, operation)) throw new Error(`Permission denied: ${connectorId}.${operation}`);

    if (definition.access === "write") {
      const approved = await this.requestApproval({ connectorId, connectorName: manifest.name, operation });
      if (approved !== true) throw new Error(`Approval required: ${connectorId}.${operation}`);
    }

    const handler = this.registry.getHandler(connectorId, operation);
    if (!handler) throw new Error(`Handler unavailable: ${connectorId}.${operation}`);
    return handler(input);
  }
}
