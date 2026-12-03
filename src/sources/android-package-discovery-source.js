const PACKAGE_SEGMENT_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const MAX_PACKAGES = 500;
const MAX_INTENT_ACTIONS = 32;

function isValidPackageName(value) {
  return typeof value === "string"
    && value.length <= 255
    && value.split(".").length >= 2
    && value.split(".").every(segment => PACKAGE_SEGMENT_PATTERN.test(segment));
}

function requireText(value, label, maxLength, { optional = false } = {}) {
  if (optional && value === undefined) return;
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new TypeError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
}

/**
 * Adapts an Android host's PackageManager inventory into application candidates.
 *
 * The host must provide listInstalledApplications(), implemented with Android
 * PackageManager APIs and the host's declared package-visibility permissions.
 * This Node.js source never shells out to Android tools and never launches apps.
 * Package installation or intent metadata is not proof of an MCP/HTTP API.
 */
export class AndroidPackageDiscoverySource {
  #listInstalledApplications;

  constructor({ listInstalledApplications } = {}) {
    if (typeof listInstalledApplications !== "function") {
      throw new TypeError("listInstalledApplications must be an Android host callback.");
    }
    this.#listInstalledApplications = listInstalledApplications;
  }

  async discover({ signal } = {}) {
    if (signal?.aborted) throw new Error("Android package discovery was aborted.");

    const packages = await this.#listInstalledApplications({ signal });
    if (signal?.aborted) throw new Error("Android package discovery was aborted.");
    if (!Array.isArray(packages) || packages.length > MAX_PACKAGES) {
      throw new TypeError(`Android host must return an array of at most ${MAX_PACKAGES} installed applications.`);
    }

    const seen = new Set();
    return packages.map((application) => {
      if (application === null || typeof application !== "object" || Array.isArray(application)) {
        throw new TypeError("Each Android application record must be an object.");
      }
      const allowed = new Set([
        "packageName", "label", "versionName", "enabled", "launchable", "intentActions"
      ]);
      if (Object.keys(application).some(key => !allowed.has(key))) {
        throw new TypeError("Android application record contains an unsupported field.");
      }

      requireText(application.packageName, "Android packageName", 255);
      if (!isValidPackageName(application.packageName)) {
        throw new TypeError("Android packageName is not a valid Java package identifier.");
      }
      if (seen.has(application.packageName)) {
        throw new Error(`Android host returned duplicate package "${application.packageName}".`);
      }
      seen.add(application.packageName);

      requireText(application.label, "Android application label", 256);
      requireText(application.versionName, "Android versionName", 128, { optional: true });
      if (application.enabled !== undefined && typeof application.enabled !== "boolean") {
        throw new TypeError("Android enabled must be a boolean.");
      }
      if (application.launchable !== undefined && typeof application.launchable !== "boolean") {
        throw new TypeError("Android launchable must be a boolean.");
      }

      const actions = application.intentActions ?? [];
      if (!Array.isArray(actions) || actions.length > MAX_INTENT_ACTIONS) {
        throw new TypeError(`Android intentActions must contain at most ${MAX_INTENT_ACTIONS} entries.`);
      }
      for (const action of actions) {
        requireText(action, "Android intent action", 256);
      }

      const evidence = [{
        kind: "android-package-manager-installed",
        observed: true,
        detail: "The Android host PackageManager reported this installed package."
      }];
      if (application.launchable === true) {
        evidence.push({
          kind: "android-launchable-entry-point",
          observed: true,
          detail: "The Android host reported an eligible launchable entry point."
        });
      }
      if (actions.length > 0) {
        evidence.push({
          kind: "android-declared-intent-actions",
          observed: true,
          detail: `Android manifest declares intent actions: ${actions.join(", ")}`
        });
      }

      const requirements = [];
      if (application.enabled === false) requirements.push("Application is disabled on this device.");
      if (actions.length === 0) {
        requirements.push("No declared integration intent was reported; a supported API must be verified separately.");
      } else {
        requirements.push("Declared Android intent actions are discovery evidence only; verify the target protocol before connecting.");
      }

      return {
        id: application.packageName,
        name: application.label,
        platform: "android",
        applicationId: application.packageName,
        sourceType: "android-package-manager",
        ...(application.versionName === undefined ? {} : { version: application.versionName }),
        evidence,
        capabilities: [],
        ...(requirements.length > 0 ? { requirements } : {})
      };
    });
  }
}
