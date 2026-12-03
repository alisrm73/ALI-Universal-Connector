"use strict";

/**
 * React Native-side request dispatcher.
 *
 * Install once after importing nodejs-mobile-react-native. The host app must
 * register AliUniversalConnectorAndroidHostPackage in its React Native host.
 */
export function installAndroidHostNodeBridge({ nodejs, nativeModule }) {
  if (!nodejs?.channel?.addListener || !nodejs?.channel?.post) {
    throw new TypeError("nodejs-mobile-react-native channel is required.");
  }
  if (!nativeModule ||
      typeof nativeModule.listInstalledApplications !== "function" ||
      typeof nativeModule.inspectIntegrationInterfaces !== "function") {
    throw new TypeError("AliUniversalConnectorAndroidHost native module is required.");
  }

  let closed = false;
  const listener = async request => {
    if (closed || !request || !Number.isSafeInteger(request.id)) return;
    try {
      let result;
      if (request.operation === "listInstalledApplications") {
        result = await nativeModule.listInstalledApplications();
      } else if (request.operation === "inspectIntegrationInterfaces") {
        result = await nativeModule.inspectIntegrationInterfaces();
      } else {
        throw new Error("Unsupported Android discovery operation.");
      }
      nodejs.channel.post("ali-android-host-response", {
        id: request.id,
        ok: true,
        result
      });
    } catch (error) {
      nodejs.channel.post("ali-android-host-response", {
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : "Android discovery failed."
      });
    }
  };

  nodejs.channel.addListener("ali-android-host-request", listener);
  return () => {
    closed = true;
    if (typeof nodejs.channel.removeListener === "function") {
      nodejs.channel.removeListener("ali-android-host-request", listener);
    }
  };
}
