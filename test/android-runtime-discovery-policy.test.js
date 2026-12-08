import test from "node:test";
import assert from "node:assert/strict";
import {
  nextAndroidRuntimeRetryAt,
  shouldRefreshAndroidRuntime
} from "../src/runtime/android-runtime-discovery-policy.js";

test("Android runtime refreshes immediately when approved configuration changes", () => {
  assert.equal(shouldRefreshAndroidRuntime({
    fingerprint: "new",
    activeFingerprint: "old",
    hasFailures: false,
    nextRetryAt: 0,
    now: 1000
  }), true);
});

test("Android runtime retries a degraded provider after the retry deadline without config changes", () => {
  const state = {
    fingerprint: "same",
    activeFingerprint: "same",
    hasFailures: true,
    nextRetryAt: 15_000,
    now: 14_999
  };
  assert.equal(shouldRefreshAndroidRuntime(state), false);
  assert.equal(shouldRefreshAndroidRuntime({ ...state, now: 15_000 }), true);
});

test("Android runtime does not periodically rebuild a healthy runtime", () => {
  assert.equal(shouldRefreshAndroidRuntime({
    fingerprint: "same",
    activeFingerprint: "same",
    hasFailures: false,
    nextRetryAt: 0,
    now: 60_000
  }), false);
});

test("Android runtime schedules another bounded retry while a provider remains degraded", () => {
  assert.equal(nextAndroidRuntimeRetryAt({
    hasFailures: true,
    now: 10_000
  }), 25_000);
  assert.equal(nextAndroidRuntimeRetryAt({
    hasFailures: false,
    now: 10_000
  }), 0);
});
