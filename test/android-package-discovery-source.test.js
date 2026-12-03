import test from "node:test";
import assert from "node:assert/strict";
import { AndroidPackageDiscoverySource, ApplicationDiscovery } from "../src/index.js";

function app(overrides = {}) {
  return {
    packageName: "com.example.notes",
    label: "Notes",
    versionName: "2.4.1",
    enabled: true,
    launchable: true,
    intentActions: ["com.example.notes.OPEN"],
    ...overrides
  };
}

test("adapts Android PackageManager records into metadata-only candidates", async () => {
  let calls = 0;
  const source = new AndroidPackageDiscoverySource({
    listInstalledApplications: async () => { calls += 1; return [app()]; }
  });
  const discovery = new ApplicationDiscovery({ sources: [{ id: "android.packages", source }] });
  const result = await discovery.discover();

  assert.equal(calls, 1);
  assert.equal(result.discovered, 1);
  const candidate = result.candidates[0];
  assert.equal(candidate.applicationId, "com.example.notes");
  assert.equal(candidate.platform, "android");
  assert.equal(candidate.sourceType, "android-package-manager");
  assert.equal(candidate.version, "2.4.1");
  assert.deepEqual(candidate.capabilities, []);
  assert.ok(candidate.evidence.some(item => item.kind === "android-package-manager-installed" && item.observed));
  assert.ok(candidate.evidence.some(item => item.kind === "android-declared-intent-actions"));
  assert.match(candidate.requirements[0], /discovery evidence only/);
  await discovery.close();
});

test("does not claim an integration protocol from package or intent metadata", async () => {
  const source = new AndroidPackageDiscoverySource({
    listInstalledApplications: async () => [app()]
  });
  const result = await source.discover();
  assert.deepEqual(result[0].capabilities, []);
});

test("reports disabled applications and missing integration declarations", async () => {
  const source = new AndroidPackageDiscoverySource({
    listInstalledApplications: async () => [app({ enabled: false, intentActions: [] })]
  });
  const [candidate] = await source.discover();
  assert.ok(candidate.requirements.some(item => /disabled/.test(item)));
  assert.ok(candidate.requirements.some(item => /No declared integration intent/.test(item)));
});

test("validates Android package identifiers, labels, and host record shape", async () => {
  for (const invalid of [
    app({ packageName: "not-a-package" }),
    app({ label: "" }),
    app({ enabled: "yes" }),
    app({ unexpected: true }),
    app({ intentActions: [""] })
  ]) {
    const source = new AndroidPackageDiscoverySource({
      listInstalledApplications: async () => [invalid]
    });
    await assert.rejects(source.discover());
  }
});

test("rejects duplicate package records and excessive host results", async () => {
  const duplicate = new AndroidPackageDiscoverySource({
    listInstalledApplications: async () => [app(), app()]
  });
  await assert.rejects(duplicate.discover(), /duplicate package/);

  const excessive = new AndroidPackageDiscoverySource({
    listInstalledApplications: async () => Array.from({ length: 501 }, (_, index) =>
      app({ packageName: `com.example.app${index}` }))
  });
  await assert.rejects(excessive.discover(), /at most 500/);
});

test("passes cancellation to the Android host and stops on abort", async () => {
  let receivedSignal;
  const source = new AndroidPackageDiscoverySource({
    listInstalledApplications: async ({ signal }) => {
      receivedSignal = signal;
      return [];
    }
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(source.discover({ signal: controller.signal }), /aborted/);
  assert.equal(receivedSignal, undefined);
});

test("requires an explicit Android host PackageManager adapter", () => {
  assert.throws(() => new AndroidPackageDiscoverySource(), /Android host callback/);
});
