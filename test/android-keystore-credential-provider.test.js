import test from "node:test";
import assert from "node:assert/strict";
import { AndroidKeystoreCredentialProvider } from "../src/platform/android-keystore-credential-provider.js";

function createNativeModule() {
  const entries = new Map();
  return {
    entries,
    async storeCredential(reference, principalId, connectorId, name, secretBase64) {
      entries.set(reference, {
        principalId,
        connectorId,
        name,
        secretBase64
      });
    },
    async retrieveCredential(reference, principalId, connectorId) {
      const entry = entries.get(reference);
      if (!entry || entry.principalId !== principalId || entry.connectorId !== connectorId) return null;
      return entry.secretBase64;
    },
    async deleteCredential(reference, principalId, connectorId) {
      const entry = entries.get(reference);
      if (entry && entry.principalId === principalId && entry.connectorId === connectorId) {
        entries.delete(reference);
      }
    }
  };
}

test("Android Keystore adapter declares OS-backed security and round-trips bytes through native bridge", async () => {
  const nativeModule = createNativeModule();
  const provider = new AndroidKeystoreCredentialProvider({ nativeModule });
  const secret = new Uint8Array([0, 1, 2, 127, 128, 255]);
  const reference = "credential:v1:12345678-1234-1234-1234-123456789abc";
  await provider.store({
    reference,
    scope: { principalId: "user:1", connectorId: "mail.app", name: "access-token" },
    secret
  });

  assert.equal(provider.securityLevel, "os-backed");
  assert.deepEqual([...await provider.retrieve({
    reference,
    scope: { principalId: "user:1", connectorId: "mail.app" }
  })], [...secret]);
  assert.equal(await provider.retrieve({
    reference,
    scope: { principalId: "user:2", connectorId: "mail.app" }
  }), null);
});

test("Android Keystore adapter deletes only a matching principal and connector scope", async () => {
  const nativeModule = createNativeModule();
  const provider = new AndroidKeystoreCredentialProvider({ nativeModule });
  const reference = "credential:v1:12345678-1234-1234-1234-123456789abc";
  await provider.store({
    reference,
    scope: { principalId: "user:1", connectorId: "mail.app", name: "token" },
    secret: new Uint8Array([7, 8, 9])
  });

  await provider.delete({ reference, scope: { principalId: "user:2", connectorId: "mail.app" } });
  assert.equal(nativeModule.entries.has(reference), true);
  await provider.delete({ reference, scope: { principalId: "user:1", connectorId: "mail.app" } });
  assert.equal(nativeModule.entries.has(reference), false);
});

test("Android Keystore adapter rejects an incomplete native bridge", () => {
  assert.throws(() => new AndroidKeystoreCredentialProvider(), /native module is required/);
  assert.throws(() => new AndroidKeystoreCredentialProvider({ nativeModule: {} }), /storeCredential/);
});
