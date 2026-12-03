const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const APPLICATION_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const SUPPORTED_PROTOCOLS = new Set([
  "mcp-stdio",
  "mcp-streamable-http",
  "https-json"
]);
const DEFAULT_MAX_CANDIDATES = 100;
const DEFAULT_MAX_CANDIDATE_BYTES = 16 * 1024;
const DEFAULT_TIMEOUT_MS = 5000;

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function requireBoundedString(value, label, maxLength, { optional = false } = {}) {
  if (optional && value === undefined) return;
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new TypeError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
}

function cloneJson(value, label) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must contain JSON-serializable data.`);
  }
  if (serialized === undefined) {
    throw new TypeError(`${label} must contain JSON-serializable data.`);
  }
  return { value: JSON.parse(serialized), bytes: Buffer.byteLength(serialized, "utf8") };
}

function validateCandidate(candidate, sourceId, maxBytes) {
  if (!isPlainObject(candidate)) {
    throw new TypeError("Each application candidate must be a plain object.");
  }

  const allowedKeys = new Set([
    "id", "name", "version", "platform", "applicationId",
    "sourceType", "evidence", "capabilities", "requirements"
  ]);
  for (const key of Object.keys(candidate)) {
    if (!allowedKeys.has(key)) throw new TypeError(`Unknown application candidate field: ${key}`);
  }

  requireBoundedString(candidate.id, "Candidate id", 128);
  if (!APPLICATION_ID_PATTERN.test(candidate.id)) {
    throw new TypeError("Candidate id contains unsupported characters.");
  }
  requireBoundedString(candidate.name, "Candidate name", 256);
  requireBoundedString(candidate.sourceType, "Candidate sourceType", 64);
  requireBoundedString(candidate.platform, "Candidate platform", 64, { optional: true });
  requireBoundedString(candidate.applicationId, "Candidate applicationId", 256, { optional: true });
  requireBoundedString(candidate.version, "Candidate version", 128, { optional: true });

  if (!Array.isArray(candidate.evidence) || candidate.evidence.length > 20) {
    throw new TypeError("Candidate evidence must be an array containing at most 20 entries.");
  }
  for (const entry of candidate.evidence) {
    if (!isPlainObject(entry)) throw new TypeError("Each evidence entry must be a plain object.");
    const keys = Object.keys(entry);
    if (keys.some(key => !["kind", "observed", "detail"].includes(key))) {
      throw new TypeError("Evidence entries contain an unsupported field.");
    }
    requireBoundedString(entry.kind, "Evidence kind", 64);
    if (typeof entry.observed !== "boolean") {
      throw new TypeError("Evidence observed must be a boolean.");
    }
    requireBoundedString(entry.detail, "Evidence detail", 512, { optional: true });
  }

  if (!Array.isArray(candidate.capabilities) || candidate.capabilities.length > 10) {
    throw new TypeError("Candidate capabilities must be an array containing at most 10 entries.");
  }
  for (const capability of candidate.capabilities) {
    if (!isPlainObject(capability)) throw new TypeError("Each capability must be a plain object.");
    if (Object.keys(capability).some(key => !["protocol", "evidenceIndex"].includes(key))) {
      throw new TypeError("Capabilities may contain only protocol and evidenceIndex.");
    }
    if (!SUPPORTED_PROTOCOLS.has(capability.protocol)) {
      throw new TypeError("Candidate declares an unsupported integration protocol.");
    }
    if (!Number.isInteger(capability.evidenceIndex)
      || capability.evidenceIndex < 0
      || capability.evidenceIndex >= candidate.evidence.length
      || candidate.evidence[capability.evidenceIndex].observed !== true) {
      throw new TypeError("Each capability must reference observed evidence.");
    }
  }

  if (candidate.requirements !== undefined) {
    if (!Array.isArray(candidate.requirements) || candidate.requirements.length > 20) {
      throw new TypeError("Candidate requirements must be an array containing at most 20 entries.");
    }
    for (const requirement of candidate.requirements) {
      requireBoundedString(requirement, "Candidate requirement", 256);
    }
  }

  const cloned = cloneJson(candidate, "Application candidate");
  if (cloned.bytes > maxBytes) {
    throw new RangeError(`Application candidate exceeds the ${maxBytes}-byte limit.`);
  }

  return Object.freeze({
    ...cloned.value,
    sourceId,
    candidateKey: `${sourceId}:${candidate.id}`,
    capabilities: Object.freeze(cloned.value.capabilities.map(item => Object.freeze(item))),
    evidence: Object.freeze(cloned.value.evidence.map(item => Object.freeze(item))),
    ...(cloned.value.requirements
      ? { requirements: Object.freeze([...cloned.value.requirements]) }
      : {})
  });
}

/**
 * Collects application metadata from explicitly registered, trusted host sources.
 * This class does not execute discovered applications, connect to protocols,
 * register connectors, or grant permissions.
 */
export class ApplicationDiscovery {
  #sources = new Map();
  #inFlight = new Set();
  #controllers = new Map();
  #closed = false;
  #maxCandidates;
  #maxCandidateBytes;
  #timeoutMs;

  constructor({
    sources = [],
    maxCandidates = DEFAULT_MAX_CANDIDATES,
    maxCandidateBytes = DEFAULT_MAX_CANDIDATE_BYTES,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = {}) {
    if (!Array.isArray(sources)) throw new TypeError("Application discovery sources must be an array.");
    if (!Number.isInteger(maxCandidates) || maxCandidates < 1 || maxCandidates > 1000) {
      throw new TypeError("maxCandidates must be an integer between 1 and 1000.");
    }
    if (!Number.isInteger(maxCandidateBytes) || maxCandidateBytes < 256 || maxCandidateBytes > 1024 * 1024) {
      throw new TypeError("maxCandidateBytes must be an integer between 256 and 1048576.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw new TypeError("timeoutMs must be an integer between 1 and 120000.");
    }

    this.#maxCandidates = maxCandidates;
    this.#maxCandidateBytes = maxCandidateBytes;
    this.#timeoutMs = timeoutMs;
    for (const entry of sources) {
      if (!isPlainObject(entry)) throw new TypeError("Each source registration must be a plain object.");
      this.registerSource(entry.id, entry.source);
    }
  }

  registerSource(sourceId, source) {
    if (this.#closed) throw new Error("Application discovery is closed.");
    if (typeof sourceId !== "string" || !SOURCE_ID_PATTERN.test(sourceId)) {
      throw new TypeError("Source id must be 2-64 lowercase letters, digits, dots, underscores or hyphens.");
    }
    if (source === null || typeof source !== "object" || Array.isArray(source)
      || typeof source.discover !== "function") {
      throw new TypeError("A discovery source must implement discover({ signal }).");
    }
    if (source.close !== undefined && typeof source.close !== "function") {
      throw new TypeError("A discovery source close property must be a function.");
    }
    if (this.#sources.has(sourceId)) throw new Error(`Application discovery source "${sourceId}" is already registered.`);

    this.#sources.set(sourceId, Object.freeze({
      discover: options => source.discover(options),
      ...(source.close ? { close: () => source.close() } : {})
    }));
    return sourceId;
  }

  listSources() {
    return [...this.#sources.keys()];
  }

  async #discoverSource(sourceId, source) {
    if (this.#inFlight.has(sourceId)) {
      throw new Error(`Application discovery is already running for source "${sourceId}".`);
    }
    this.#inFlight.add(sourceId);
    const controller = new AbortController();
    this.#controllers.set(sourceId, controller);
    let timeout;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => source.discover({ signal: controller.signal })),
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            controller.abort();
            reject(new Error(`Application discovery source "${sourceId}" timed out.`));
          }, this.#timeoutMs);
        })
      ]);
      if (this.#closed) throw new Error("Application discovery is closed.");
      if (!Array.isArray(result)) {
        throw new TypeError(`Application discovery source "${sourceId}" must return an array.`);
      }
      if (result.length > this.#maxCandidates) {
        throw new RangeError(`Application discovery source "${sourceId}" returned more than ${this.#maxCandidates} candidates.`);
      }

      const seen = new Set();
      const candidates = result.map(candidate => {
        const validated = validateCandidate(candidate, sourceId, this.#maxCandidateBytes);
        if (seen.has(validated.id)) {
          throw new Error(`Application discovery source "${sourceId}" returned duplicate candidate id "${validated.id}".`);
        }
        seen.add(validated.id);
        return validated;
      });
      return { sourceId, discovered: candidates.length, candidates, error: null };
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      this.#inFlight.delete(sourceId);
      this.#controllers.delete(sourceId);
    }
  }

  async discover(sourceId) {
    if (this.#closed) throw new Error("Application discovery is closed.");
    const entries = sourceId === undefined
      ? [...this.#sources.entries()]
      : [[sourceId, this.#sources.get(sourceId)]];
    if (entries.length === 1 && entries[0][1] === undefined) {
      throw new Error(`Unknown application discovery source: ${entries[0][0]}`);
    }

    const results = await Promise.all(entries.map(async ([id, source]) => {
      try {
        return await this.#discoverSource(id, source);
      } catch (error) {
        return {
          sourceId: id,
          discovered: 0,
          candidates: [],
          error: error instanceof Error ? error.message : "Unknown discovery source error."
        };
      }
    }));

    const candidates = results.flatMap(result => result.candidates);
    return {
      discovered: candidates.length,
      candidates,
      errors: results.filter(result => result.error !== null)
        .map(({ sourceId: id, error }) => ({ sourceId: id, error })),
      sources: results.map(({ sourceId: id, discovered, error }) => ({
        sourceId: id, discovered, error
      }))
    };
  }

  async close() {
    if (this.#closed) return false;
    this.#closed = true;
    for (const controller of this.#controllers.values()) controller.abort();
    const results = await Promise.allSettled(
      [...this.#sources.values()].map(source => source.close?.())
    );
    if (results.some(result => result.status === "rejected")) {
      throw new Error("One or more application discovery sources failed to close.");
    }
    return true;
  }
}
