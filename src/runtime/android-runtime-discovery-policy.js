export const ANDROID_RUNTIME_DISCOVERY_RETRY_DELAY_MS = 15_000;

export function shouldRefreshAndroidRuntime({
  fingerprint,
  activeFingerprint,
  hasFailures,
  nextRetryAt,
  now
}) {
  if (typeof fingerprint !== "string" ||
      !Number.isFinite(now) ||
      !Number.isFinite(nextRetryAt)) {
    throw new TypeError("Android runtime refresh policy input is invalid.");
  }
  return fingerprint !== activeFingerprint || (hasFailures === true && now >= nextRetryAt);
}

export function nextAndroidRuntimeRetryAt({
  hasFailures,
  now,
  retryDelayMs = ANDROID_RUNTIME_DISCOVERY_RETRY_DELAY_MS
}) {
  if (!Number.isFinite(now) || !Number.isFinite(retryDelayMs) || retryDelayMs < 1) {
    throw new TypeError("Android runtime retry timing is invalid.");
  }
  return hasFailures === true ? now + retryDelayMs : 0;
}
