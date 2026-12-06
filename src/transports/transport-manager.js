import { randomUUID } from "node:crypto";
import { INTERNAL_TRANSPORT_CAPABILITY } from "../core/internal-transport-capability.js";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export class TransportManager {
  #channels = new Map();

  constructor({ registry } = {}) {
    if (!registry || typeof registry.get !== "function") {
      throw new TypeError("A transport registry is required.");
    }
    this.registry = registry;
  }

  async connect(transportId, config = {}, context = {}) {
    const adapter = this.registry.get(transportId);
    if (!adapter) throw new Error(`Unknown transport: ${transportId}`);
    const valid = await adapter.validateConfig(config, context);
    if (valid !== true) throw new Error(`Invalid transport configuration: ${transportId}`);

    const channel = await adapter.connect(config, context);
    if (channel === undefined || channel === null) {
      throw new Error(`Transport did not create a channel: ${transportId}`);
    }

    const channelId = randomUUID();
    this.#channels.set(channelId, { transportId, adapter, channel, state: "open" });
    return { channelId, transportId };
  }

  async describe(channelId) {
    const entry = this.#channels.get(channelId);
    if (!entry || entry.state !== "open") {
      throw new Error("Transport channel is unavailable.");
    }
    if (typeof entry.adapter.describe !== "function") {
      return { channelId, transportId: entry.transportId };
    }
    const metadata = await entry.adapter.describe(entry.channel);
    if (!isPlainObject(metadata)) {
      throw new TypeError("Transport adapter metadata must be a plain object.");
    }
    return structuredClone(metadata);
  }

  async invoke(channelId, request, capability, { signal } = {}) {
    if (capability !== INTERNAL_TRANSPORT_CAPABILITY) {
      throw new Error("Direct transport invocation is forbidden; use ConnectorManager.");
    }
    const entry = this.#channels.get(channelId);
    if (!entry || entry.state !== "open") throw new Error("Transport channel is unavailable.");
    if (!request || typeof request !== "object" || Array.isArray(request)) {
      throw new TypeError("A normalized transport request is required.");
    }
    if (signal !== undefined && !(signal instanceof AbortSignal)) {
      throw new TypeError("signal must be an AbortSignal.");
    }
    if (signal?.aborted) {
      const error = new Error("Transport invocation was cancelled.");
      error.name = "AbortError";
      error.code = "TRANSPORT_CANCELLED";
      throw error;
    }
    return entry.adapter.invoke(entry.channel, request, { signal });
  }

  async health(channelId) {
    const entry = this.#channels.get(channelId);
    if (!entry || entry.state !== "open") throw new Error("Transport channel is unavailable.");
    return entry.adapter.health(entry.channel);
  }

  async close(channelId) {
    const entry = this.#channels.get(channelId);
    if (!entry) return false;

    // Remove first: a failing adapter close must not leave a callable channel.
    this.#channels.delete(channelId);
    entry.state = "closed";
    await entry.adapter.close(entry.channel);
    return true;
  }

  get openChannelCount() {
    return this.#channels.size;
  }
}
