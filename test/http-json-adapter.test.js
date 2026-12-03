import test from "node:test";
import assert from "node:assert/strict";
import { HttpJsonTransportAdapter } from "../src/index.js";

function jsonResponse(value, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

function adapter(options = {}) {
  const calls = [];
  const instance = new HttpJsonTransportAdapter({
    allowedHosts: ["api.example.test"],
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({ ok: true });
    },
    ...options
  });
  return { instance, calls };
}

test("requires an explicit valid lowercase host allowlist", () => {
  assert.throws(() => new HttpJsonTransportAdapter(), /allowlisted/);
  assert.throws(() => new HttpJsonTransportAdapter({ allowedHosts: ["API.EXAMPLE.TEST"] }), /allowlisted/);
  assert.throws(() => new HttpJsonTransportAdapter({ allowedHosts: ["api.example.test/path"] }), /allowlisted/);
});

test("validates HTTPS origin and exact allowlisted hostname", () => {
  const { instance } = adapter();
  assert.equal(instance.validateConfig({ baseUrl: "https://api.example.test" }), true);
  assert.equal(instance.validateConfig({ baseUrl: "http://api.example.test" }), false);
  assert.equal(instance.validateConfig({ baseUrl: "https://other.example.test" }), false);
  assert.equal(instance.validateConfig({ baseUrl: "https://user:pass@api.example.test" }), false);
  assert.equal(instance.validateConfig({ baseUrl: "https://api.example.test/path" }), false);
  assert.equal(instance.validateConfig({ baseUrl: "https://api.example.test/?token=x" }), false);
  assert.equal(instance.validateConfig({ baseUrl: "https://api.example.test/#fragment" }), false);
});

test("rejects invalid method, timeout, response-size and fetch configuration", () => {
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.example.test"], allowedMethods: ["TRACE"]
  }), /methods/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.example.test"], timeoutMs: 0
  }), /timeoutMs/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.example.test"], maxResponseBytes: 0
  }), /maxResponseBytes/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.example.test"], fetchImpl: null
  }), /Fetch-compatible/);
});

test("connects only to the validated origin and normalizes its root URL", async () => {
  const { instance } = adapter();
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  assert.deepEqual(channel, { baseUrl: "https://api.example.test/" });
  await assert.rejects(instance.connect({ baseUrl: "http://api.example.test" }), /invalid/);
});

test("performs an allowlisted GET and parses JSON", async () => {
  const { instance, calls } = adapter();
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  const result = await instance.invoke(channel, { method: "GET", path: "/v1/status" });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/v1/status");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.redirect, "manual");
  assert.equal(calls[0].init.headers.accept, "application/json");
});

test("rejects methods that are not explicitly allowlisted", async () => {
  const { instance, calls } = adapter();
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "POST", path: "/v1/items" }),
    /not allowlisted/
  );
  assert.equal(calls.length, 0);
});

test("rejects unsafe paths, request bodies and custom headers", async () => {
  const { instance, calls } = adapter();
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  for (const path of ["relative", "//evil.example/path", "/bad\\path", "/bad\0path", "/path#fragment"]) {
    await assert.rejects(instance.invoke(channel, { method: "GET", path }));
  }
  await assert.rejects(instance.invoke(channel, {
    method: "GET", path: "/items", body: "{}"
  }), /bodies and headers/);
  await assert.rejects(instance.invoke(channel, {
    method: "GET", path: "/items", headers: { authorization: "secret" }
  }), /bodies and headers/);
  assert.equal(calls.length, 0);
});

test("rejects redirects instead of following them", async () => {
  const { instance } = adapter({
    fetchImpl: async () => new Response(null, {
      status: 302, headers: { location: "https://elsewhere.example/" }
    })
  });
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "GET", path: "/redirect" }),
    error => error.code === "HTTP_REDIRECT_REJECTED"
  );
});

test("reports HTTP status failures without exposing response bodies", async () => {
  const { instance } = adapter({
    fetchImpl: async () => new Response("sensitive upstream body", { status: 500 })
  });
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "GET", path: "/failure" }),
    error => error.code === "HTTP_STATUS_ERROR" &&
      error.status === 500 &&
      !error.message.includes("sensitive upstream body")
  );
});

test("identifies only an explicit exhausted unauthenticated rate-limit response", async () => {
  const { instance } = adapter({
    fetchImpl: async () => new Response("rate limited", {
      status: 403,
      headers: { "x-ratelimit-remaining": "0" }
    })
  });
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "GET", path: "/rate-limited" }),
    error => error.code === "HTTP_STATUS_ERROR" && error.rateLimited === true
  );
});

test("rejects non-JSON and malformed JSON responses", async () => {
  const { instance: nonJson } = adapter({
    fetchImpl: async () => new Response("plain text", {
      headers: { "content-type": "text/plain" }
    })
  });
  const channelA = await nonJson.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    nonJson.invoke(channelA, { method: "GET", path: "/text" }),
    error => error.code === "HTTP_CONTENT_TYPE_INVALID"
  );

  const { instance: malformed } = adapter({
    fetchImpl: async () => new Response("{invalid", {
      headers: { "content-type": "application/json" }
    })
  });
  const channelB = await malformed.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    malformed.invoke(channelB, { method: "GET", path: "/malformed" }),
    error => error.code === "HTTP_JSON_INVALID"
  );
});

test("enforces the configured response-size limit while streaming", async () => {
  const { instance } = adapter({
    maxResponseBytes: 8,
    fetchImpl: async () => jsonResponse({ message: "this response is too large" })
  });
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "GET", path: "/large" }),
    error => error.code === "HTTP_RESPONSE_TOO_LARGE"
  );
});

test("returns null for HEAD and 204 responses", async () => {
  const { instance: headAdapter } = adapter({
    allowedMethods: ["GET", "HEAD"],
    fetchImpl: async () => new Response(null, { status: 200 })
  });
  const headChannel = await headAdapter.connect({ baseUrl: "https://api.example.test" });
  assert.equal(await headAdapter.invoke(headChannel, {
    method: "HEAD", path: "/resource"
  }), null);

  const { instance: noContent } = adapter({
    fetchImpl: async () => new Response(null, { status: 204 })
  });
  const noContentChannel = await noContent.connect({ baseUrl: "https://api.example.test" });
  assert.equal(await noContent.invoke(noContentChannel, {
    method: "GET", path: "/empty"
  }), null);
});

test("health checks the configured origin through the same safe GET path", async () => {
  const { instance, calls } = adapter();
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  assert.deepEqual(await instance.health(channel), { connected: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/");
});

test("maps fetch failures to a safe transport error", async () => {
  const { instance } = adapter({
    fetchImpl: async () => { throw new Error("private network detail"); }
  });
  const channel = await instance.connect({ baseUrl: "https://api.example.test" });
  await assert.rejects(
    instance.invoke(channel, { method: "GET", path: "/offline" }),
    error => error.code === "HTTP_TRANSPORT_ERROR" &&
      !error.message.includes("private network detail")
  );
});
