import test from "node:test";
import assert from "node:assert/strict";
import { createAndroidKeystoreCredentialProvider } from "../src/providers/android-keystore-provider.js";
import { CredentialVault } from "../src/core/credential-vault.js";

function createNativeModule() {
  const records = new Map();
  return {
    records,
    async storeCredential(reference, principalId, connectorId, secretBase64) {
      records.set(reference, { principalId, connectorId, secretBase64 });
    },
    async retrieveCredential(reference, principalId, connectorId) {
      const entry = records.get(reference);
      if (!entry || entry.principalId !== principalId || entry.connectorId !== connectorId) return null;
      return entry.secretBase64;
    },
    async deleteCredential(reference, principalId, connectorId) {
      const entry = records.get(reference);
      if (entry && entry.principalId === principalId && entry.connectorId === connectorId) {
        records.delete(reference);
      }
    }
  };
}

test("Android Keystore adapter declares OS-backed security and uses the native module", async () => {
  const nativeModule = createNativeModule();
  const provider = createAndroidKeystoreCredentialProvider({ credentialBridge: nativeModule });
  assert.equal(provider.securityLevel, "os-backed");

  const vault = new CredentialVault({ provider });
  const input = new Uint8Array([0, 1, 2, 253, 254, 255]);
  const saved = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "access-token", secret: input
  });

  await vault.withCredential({
    reference: saved.reference, principalId: "user:1", connectorId: "mail.app"
  }, async secret => assert.deepEqual([...secret], [...input]));

  assert.equal(nativeModule.records.has(saved.reference), true);
  await provider.delete({
    reference: saved.reference,
    scope: { principalId: "user:2", connectorId: "mail.app" }
  });
  assert.equal(nativeModule.records.has(saved.reference), true);
  await vault.delete({
    reference: saved.reference, principalId: "user:1", connectorId: "mail.app"
  });
  assert.equal(nativeModule.records.has(saved.reference), false);
});

test("Android Keystore adapter denies missing or out-of-scope credentials", async () => {
  const provider = createAndroidKeystoreCredentialProvider({ credentialBridge: createNativeModule() });
  const vault = new CredentialVault({ provider });
  const saved = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token", secret: new Uint8Array([9, 8, 7])
  });

  await assert.rejects(vault.withCredential({
    reference: saved.reference, principalId: "user:2", connectorId: "mail.app"
  }, async () => true), error => error.code === "CREDENTIAL_NOT_FOUND");
});

test("Android Keystore adapter requires all native methods", () => {
  assert.throws(() => createAndroidKeystoreCredentialProvider(), /credential bridge is required/);
  assert.throws(
    () => createAndroidKeystoreCredentialProvider({ nativeModule: {} }),
    /credential bridge must implement storeCredential/
  );
});


test("Android Keystore adapter rejects secrets larger than 1 MiB", async () => {
  const provider = createAndroidKeystoreCredentialProvider({ credentialBridge: createNativeModule() });
  await assert.rejects(provider.store({
    reference: "ref", scope: { principalId: "p", connectorId: "c" },
    secret: new Uint8Array(1024 * 1024 + 1)
  }), /no larger than 1 MiB/);
});
