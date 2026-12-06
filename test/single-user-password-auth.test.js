import test from "node:test";
import assert from "node:assert/strict";
import {
  createPasswordHash,
  createSingleUserPasswordAuth
} from "../src/auth/single-user-password-auth.js";

const email = "alisrm73@gmail.com";
const principalId = "owner:test";
const password = "Ab12Cd34";

test("single-user password login issues a short-lived opaque bearer session", async () => {
  const passwordHash = await createPasswordHash(password);
  const auth = createSingleUserPasswordAuth({ email, passwordHash, principalId });
  const request = { socket: { remoteAddress: "127.0.0.1" } };

  const result = await auth.login(request, { email, password });
  assert.equal(result.statusCode, 200);
  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(result.tokenType, "Bearer");
  assert.ok(result.expiresAt > Math.floor(Date.now() / 1000));

  const identity = await auth.authenticateRequest({
    headers: { authorization: `Bearer ${result.token}` }
  });
  assert.deepEqual(identity, { principalId });
});

test("single-user password login rejects wrong email and password", async () => {
  const passwordHash = await createPasswordHash(password);
  const auth = createSingleUserPasswordAuth({ email, passwordHash, principalId });
  const request = { socket: { remoteAddress: "127.0.0.1" } };

  assert.equal((await auth.login(request, { email: "other@example.com", password })).statusCode, 401);
  assert.equal((await auth.login(request, { email, password: "wrong000" })).statusCode, 401);
});

test("single-user password login rate-limits repeated failures", async () => {
  const passwordHash = await createPasswordHash(password);
  const auth = createSingleUserPasswordAuth({ email, passwordHash, principalId });
  const request = { socket: { remoteAddress: "192.0.2.10" } };

  for (let index = 0; index < 5; index += 1) {
    assert.equal((await auth.login(request, { email, password: "Wrong000" })).statusCode, 401);
  }
  const limited = await auth.login(request, { email, password });
  assert.equal(limited.statusCode, 429);
  assert.ok(limited.retryAfter > 0);
});

test("single-user password login validates email, hash and password format", async () => {
  const passwordHash = await createPasswordHash(password);
  assert.throws(() => createSingleUserPasswordAuth({
    email: "ALI@example.com", passwordHash, principalId
  }), /lowercase email/);
  assert.throws(() => createSingleUserPasswordAuth({
    email, passwordHash: "plaintext", principalId
  }), /unsupported format/);
  await assert.rejects(createPasswordHash("short"), /exactly 8/);
});

test("single-user password login rate-limits by Render edge client IP, not the shared proxy socket", async () => {
  const passwordHash = await createPasswordHash(password);
  const auth = createSingleUserPasswordAuth({ email, passwordHash, principalId });
  const sharedSocket = { remoteAddress: "10.0.0.8" };

  for (let index = 0; index < 5; index += 1) {
    const failed = await auth.login({
      socket: sharedSocket,
      headers: {
        "cf-connecting-ip": "198.51.100.10",
        "x-forwarded-for": `192.0.2.${index + 1}`
      }
    }, { email, password: "Wrong000" });
    assert.equal(failed.statusCode, 401);
  }

  const sameClient = await auth.login({
    socket: sharedSocket,
    headers: {
      "cf-connecting-ip": "198.51.100.10",
      "x-forwarded-for": "203.0.113.99"
    }
  }, { email, password });
  assert.equal(sameClient.statusCode, 429);

  const differentClient = await auth.login({
    socket: sharedSocket,
    headers: { "cf-connecting-ip": "198.51.100.11" }
  }, { email, password });
  assert.equal(differentClient.statusCode, 200);
});
