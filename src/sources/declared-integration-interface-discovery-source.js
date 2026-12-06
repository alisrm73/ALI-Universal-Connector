const SUPPORTED_PROTOCOLS = new Set([
  "mcp-stdio",
  "mcp-streamable-http",
  "https-json",
  "android-messenger-mcp"
]);
const MAX_APPLICATIONS = 500;
const MAX_INTERFACES_PER_APPLICATION = 20;
const MAX_TEXT = 512;

function requireText(value, label, maxLength = MAX_TEXT) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new TypeError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
}

/**
 * Normalizes integration-interface evidence supplied by a trusted native host.
 *
 * The host is responsible for inspecting application-declared integration
 * metadata or an explicitly configured local interface. This source does not
 * probe arbitrary network ports, launch applications, execute commands,
 * connect to endpoints, or infer protocols from package names or intents.
 */
export class DeclaredIntegrationInterfaceDiscoverySource {
  #inspectIntegrationInterfaces;

  constructor({ inspectIntegrationInterfaces } = {}) {
    if (typeof inspectIntegrationInterfaces !== "function") {
      throw new TypeError("inspectIntegrationInterfaces must be a trusted host callback.");
    }
    this.#inspectIntegrationInterfaces = inspectIntegrationInterfaces;
  }

  async discover({ signal } = {}) {
    if (signal?.aborted) throw new Error("Integration interface discovery was aborted.");

    const applications = await this.#inspectIntegrationInterfaces({ signal });
    if (signal?.aborted) throw new Error("Integration interface discovery was aborted.");
    if (!Array.isArray(applications) || applications.length > MAX_APPLICATIONS) {
      throw new TypeError(`The host must return an array of at most ${MAX_APPLICATIONS} applications.`);
    }

    const seenApplications = new Set();
    return applications.map(application => {
      if (application === null || typeof application !== "object" || Array.isArray(application)) {
        throw new TypeError("Each integration application record must be an object.");
      }
      const allowedApplicationKeys = new Set([
        "applicationId", "name", "version", "platform", "interfaces"
      ]);
      if (Object.keys(application).some(key => !allowedApplicationKeys.has(key))) {
        throw new TypeError("Integration application record contains an unsupported field.");
      }

      requireText(application.applicationId, "Application id", 256);
      requireText(application.name, "Application name");
      requireText(application.platform, "Application platform", 64);
      if (application.version !== undefined) requireText(application.version, "Application version", 128);
      if (seenApplications.has(application.applicationId)) {
        throw new Error(`Duplicate integration application "${application.applicationId}".`);
      }
      seenApplications.add(application.applicationId);

      if (!Array.isArray(application.interfaces)
        || application.interfaces.length > MAX_INTERFACES_PER_APPLICATION) {
        throw new TypeError(`Application "${application.applicationId}" must declare at most ${MAX_INTERFACES_PER_APPLICATION} interfaces.`);
      }

      const seenInterfaces = new Set();
      const evidence = [];
      const capabilities = [];
      for (const integrationInterface of application.interfaces) {
        if (integrationInterface === null || typeof integrationInterface !== "object"
          || Array.isArray(integrationInterface)) {
          throw new TypeError("Each integration interface must be an object.");
        }
        const allowedInterfaceKeys = new Set(["id", "serverId", "protocol", "verified", "detail", "serviceClass"]);
        if (Object.keys(integrationInterface).some(key => !allowedInterfaceKeys.has(key))) {
          throw new TypeError("Integration interface contains an unsupported field.");
        }
        requireText(integrationInterface.id, "Integration interface id", 128);
        if (integrationInterface.serverId !== undefined) requireText(integrationInterface.serverId, "Integration server id", 128);
        if (seenInterfaces.has(integrationInterface.id)) {
          throw new Error(`Duplicate integration interface "${integrationInterface.id}".`);
        }
        seenInterfaces.add(integrationInterface.id);
        if (!SUPPORTED_PROTOCOLS.has(integrationInterface.protocol)) {
          throw new TypeError(`Unsupported integration protocol "${integrationInterface.protocol}".`);
        }
        if (typeof integrationInterface.verified !== "boolean") {
          throw new TypeError("Integration interface verified must be a boolean.");
        }
        if (integrationInterface.detail !== undefined) {
          requireText(integrationInterface.detail, "Integration interface detail");
        }
        if (integrationInterface.protocol === "android-messenger-mcp") {
          requireText(integrationInterface.serviceClass, "Android Messenger service class", 256);
        } else if (integrationInterface.serviceClass !== undefined) {
          throw new TypeError("serviceClass is only valid for android-messenger-mcp.");
        }

        const evidenceIndex = evidence.length;
        evidence.push({
          kind: "host-inspected-integration-interface",
          observed: integrationInterface.verified,
          ...(integrationInterface.serverId === undefined ? {} : { serverId: integrationInterface.serverId }),
          ...(integrationInterface.serviceClass === undefined
            ? {}
            : { serviceClass: integrationInterface.serviceClass }),
          detail: integrationInterface.detail
            ?? `Trusted host inspected interface "${integrationInterface.id}" for ${integrationInterface.protocol}.`
        });
        if (integrationInterface.verified) {
          capabilities.push({ protocol: integrationInterface.protocol, evidenceIndex });
        }
      }

      const requirements = capabilities.length === 0
        ? ["No supported integration protocol has been verified by the host."]
        : ["Protocol support is verified; connection still requires a separately approved provider configuration and host permissions."];

      return {
        id: application.applicationId,
        name: application.name,
        platform: application.platform,
        applicationId: application.applicationId,
        sourceType: "declared-integration-interface",
        ...(application.version === undefined ? {} : { version: application.version }),
        evidence,
        capabilities,
        requirements
      };
    });
  }
}
