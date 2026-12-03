import test from "node:test";
import assert from "node:assert/strict";
import { CredentialVault } from "../src/core/credential-vault.js";

function createProvider() {
  const entries = new Map();
  return {
    securityLevel: "encrypted",
    async store({ reference, scope, secret }) {
      entries.set(reference, { scope: structuredClone(scope), secret: new Uint8Array(secret) });
    },
    async retrieve({ reference, scope }) {
      const entry = entries.get(reference);
      if (!entry || entry.scope.principalId !== scope.principalId
        || entry.scope.connectorId !== scope.connectorId) return null;
      return new Uint8Array(entry.secret);
    },
    async delete({ reference, scope }) {
      const entry = entries.get(reference);
      if (entry && entry.scope.principalId === scope.principalId
        && entry.scope.connectorId === scope.connectorId) {
        entry.secret.fill(0);
        entries.delete(reference);
      }
    },
    entries
  };
}

test("requires an explicitly configured secure provider", () => {
  assert.throws(() => new CredentialVault(), /secure credential provider is required/);
  assert.throws(() => new CredentialVault({ provider: { securityLevel: "plaintext" } }), /securityLevel/);
  assert.throws(() => new CredentialVault({ provider: { securityLevel: "encrypted" } }), /implement store/);
});

test("stores bytes and returns a reference without returning the secret", async () => {
  const provider = createProvider();
  const vault = new CredentialVault({ provider });
  const input = new Uint8Array([115, 101, 99, 114, 101, 116]);
  const result = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "access-token", secret: input
  });

  assert.match(result.reference, /^credential:v1:/);
  assert.deepEqual(result.scope, {
    principalId: "user:1", connectorId: "mail.app", name: "access-token"
  });
  assert.equal(Object.hasOwn(result, "secret"), false);
  assert.deepEqual([...provider.entries.get(result.reference).secret], [...input]);
});

test("rejects empty or non-byte secrets", async () => {
  const vault = new CredentialVault({ provider: createProvider() });
  await assert.rejects(vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token", secret: "plaintext"
  }), /Uint8Array/);
  await assert.rejects(vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token", secret: new Uint8Array()
  }), /non-empty/);
});

test("exposes secret bytes only inside a scoped callback and zeroes them afterwards", async () => {
  const vault = new CredentialVault({ provider: createProvider() });
  const saved = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token",
    secret: new Uint8Array([1, 2, 3])
  });
  let observed;
  const result = await vault.withCredential({
    reference: saved.reference, principalId: "user:1", connectorId: "mail.app"
  }, async secret => {
    observed = secret;
    assert.deepEqual([...secret], [1, 2, 3]);
    return "used";
  });

  assert.equal(result, "used");
  assert.deepEqual([...observed], [0, 0, 0]);
});

test("does not return credentials across principal or connector scopes", async () => {
  const vault = new CredentialVault({ provider: createProvider() });
  const saved = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token",
    secret: new Uint8Array([1])
  });
  await assert.rejects(vault.withCredential({
    reference: saved.reference, principalId: "user:2", connectorId: "mail.app"
  }, async () => true), error => error.code === "CREDENTIAL_NOT_FOUND");
  await assert.rejects(vault.withCredential({
    reference: saved.reference, principalId: "user:1", connectorId: "calendar.app"
  }, async () => true), error => error.code === "CREDENTIAL_NOT_FOUND");
});

test("deletes only within the matching principal and connector scope", async () => {
  const provider = createProvider();
  const vault = new CredentialVault({ provider });
  const saved = await vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token",
    secret: new Uint8Array([7, 8])
  });
  await vault.delete({
    reference: saved.reference, principalId: "user:2", connectorId: "mail.app"
  });
  assert.equal(provider.entries.has(saved.reference), true);
  await vault.delete({
    reference: saved.reference, principalId: "user:1", connectorId: "mail.app"
  });
  assert.equal(provider.entries.has(saved.reference), false);
});

test("does not leak provider error messages", async () => {
  const provider = createProvider();
  provider.store = async () => { throw new Error("secret-value leaked"); };
  const vault = new CredentialVault({ provider });
  await assert.rejects(vault.store({
    principalId: "user:1", connectorId: "mail.app", name: "token",
    secret: new Uint8Array([1])
  }), error => error.code === "CREDENTIAL_STORE_FAILED" && !error.message.includes("secret-value"));
});
