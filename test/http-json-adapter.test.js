import test from "node:test";
import assert from "node:assert/strict";
import { HttpJsonTransportAdapter } from "../src/index.js";

function jsonResponse(value, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers }
  });
}

function createAdapter(fetchImpl, options = {}) {
  return new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"],
    fetchImpl,
    ...options
  });
}

test("accepts only HTTPS configurations for explicitly allowlisted hosts", async () => {
  const adapter = createAdapter(async () => jsonResponse({}));
  assert.equal(await adapter.validateConfig({ baseUrl: "https://api.github.com" }), true);
  assert.equal(await adapter.validateConfig({ baseUrl: "http://api.github.com" }), false);
  assert.equal(await adapter.validateConfig({ baseUrl: "https://example.com" }), false);
  assert.equal(await adapter.validateConfig({ baseUrl: "https://user:pass@api.github.com" }), false);
  assert.equal(await adapter.validateConfig({ baseUrl: "https://api.github.com/path" }), false);
  assert.equal(await adapter.validateConfig({ baseUrl: "https://api.github.com:8443" }), false);
});

test("performs an allowlisted JSON GET and returns parsed data", async () => {
  let called;
  const adapter = createAdapter(async (url, options) => {
    called = { url: url.toString(), options };
    return jsonResponse({ ok: true });
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  assert.deepEqual(await adapter.invoke(channel, { method: "GET", path: "/repos/nodejs/node" }), { ok: true });
  assert.equal(called.url, "https://api.github.com/repos/nodejs/node");
  assert.equal(called.options.method, "GET");
  assert.equal(called.options.redirect, "manual");
  assert.equal(called.options.headers.accept, "application/json");
});

test("rejects unapproved methods, absolute paths, headers and request bodies", async () => {
  const adapter = createAdapter(async () => jsonResponse({}));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, { method: "POST", path: "/repos" }), /not allowlisted/);
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "https://example.com/" }), /path/);
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "//example.com/" }), /path/);
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/", headers: { authorization: "x" } }), /headers/);
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/", body: "{}" }), /bodies/);
});

test("rejects redirects instead of following them", async () => {
  const adapter = createAdapter(async () => new Response(null, {
    status: 302,
    headers: { location: "https://example.com/" }
  }));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_REDIRECT_REJECTED");
});

test("rejects non-JSON and invalid JSON responses", async () => {
  const nonJson = createAdapter(async () => new Response("html", {
    headers: { "content-type": "text/html" }
  }));
  const channel = await nonJson.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(nonJson.invoke(channel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_CONTENT_TYPE_INVALID");

  const invalidJson = createAdapter(async () => new Response("{", {
    headers: { "content-type": "application/json" }
  }));
  const invalidChannel = await invalidJson.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(invalidJson.invoke(invalidChannel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_JSON_INVALID");
});

test("enforces the response size limit while reading the body", async () => {
  const adapter = createAdapter(async () => jsonResponse({ message: "too large" }), {
    maxResponseBytes: 4
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_RESPONSE_TOO_LARGE");
});

test("reports HTTP status failures without exposing response bodies", async () => {
  const adapter = createAdapter(async () => new Response("private response details", {
    status: 404,
    headers: { "content-type": "application/json" }
  }));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_STATUS_ERROR" && error.status === 404 &&
    !error.message.includes("private response details"));
});

test("marks only explicit GitHub exhausted-rate-limit responses as rate limited", async () => {
  const limited = createAdapter(async () => jsonResponse({}, {
    status: 403,
    headers: {
      "x-ratelimit-remaining": "0",
      "x-github-request-id": "ABC123:DEF456:789",
      "x-ratelimit-reset": "1796574522",
      "x-github-media-type": "github.v3; format=json"
    }
  }));
  const channel = await limited.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(limited.invoke(channel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_STATUS_ERROR" && error.rateLimited === true &&
    error.message.includes("x-github-request-id=ABC123:DEF456:789") &&
    error.message.includes("x-ratelimit-remaining=0") &&
    error.message.includes("x-github-media-type=github.v3; format=json") &&
    !error.message.includes("private response"));

  const forbidden = createAdapter(async () => jsonResponse({}, {
    status: 403, headers: { "x-ratelimit-remaining": "12" }
  }));
  const forbiddenChannel = await forbidden.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(forbidden.invoke(forbiddenChannel, { method: "GET", path: "/" }), error =>
    error.code === "HTTP_STATUS_ERROR" && error.rateLimited === false);
});

test("health checks the configured endpoint and close is safe", async () => {
  let requests = 0;
  const adapter = createAdapter(async () => {
    requests += 1;
    return jsonResponse({ current_user_url: "https://api.github.com/user" });
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  assert.deepEqual(await adapter.health(channel), { connected: true });
  await adapter.close(channel);
  assert.equal(requests, 1);
});

test("requires an explicit valid lowercase host allowlist", () => {
  assert.throws(() => new HttpJsonTransportAdapter(), /allowlisted/);
  assert.throws(() => new HttpJsonTransportAdapter({ allowedHosts: ["API.GITHUB.COM"] }), /allowlisted/);
  assert.throws(() => new HttpJsonTransportAdapter({ allowedHosts: ["api.github.com/path"] }), /allowlisted/);
});

test("rejects invalid method, timeout, response-size and fetch configuration", () => {
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], allowedMethods: ["TRACE"]
  }), /methods/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], timeoutMs: 0
  }), /timeoutMs/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], maxResponseBytes: 0
  }), /maxResponseBytes/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], fetchImpl: null
  }), /Fetch-compatible/);
});

test("connects only to the validated origin and normalizes its root URL", async () => {
  const adapter = createAdapter(async () => jsonResponse({}));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  assert.deepEqual(channel, { baseUrl: "https://api.github.com/" });
  await assert.rejects(adapter.connect({ baseUrl: "http://api.github.com" }), /invalid/);
});

test("rejects unsafe paths without making a network request", async () => {
  let requests = 0;
  const adapter = createAdapter(async () => {
    requests += 1;
    return jsonResponse({});
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  for (const path of ["relative", "//evil.example/path", "/bad\\path", "/bad\0path", "/path#fragment"]) {
    await assert.rejects(adapter.invoke(channel, { method: "GET", path }));
  }
  await assert.rejects(adapter.invoke({ baseUrl: "https://example.com/" }, { method: "GET", path: "/" }), /allowlist/);
  await assert.rejects(adapter.invoke({ baseUrl: "https://api.github.com:8443/" }, { method: "GET", path: "/" }), /allowlist/);
  assert.equal(requests, 0);
});

test("rejects URL query strings and fragments in transport configuration", () => {
  const adapter = createAdapter(async () => jsonResponse({}));
  assert.equal(adapter.validateConfig({ baseUrl: "https://api.github.com/?token=x" }), false);
  assert.equal(adapter.validateConfig({ baseUrl: "https://api.github.com/#fragment" }), false);
});

test("returns null for allowed HEAD and HTTP 204 responses", async () => {
  const head = createAdapter(async () => new Response(null, { status: 200 }), {
    allowedMethods: ["GET", "HEAD"]
  });
  const headChannel = await head.connect({ baseUrl: "https://api.github.com" });
  assert.equal(await head.invoke(headChannel, { method: "HEAD", path: "/resource" }), null);

  const noContent = createAdapter(async () => new Response(null, { status: 204 }));
  const noContentChannel = await noContent.connect({ baseUrl: "https://api.github.com" });
  assert.equal(await noContent.invoke(noContentChannel, { method: "GET", path: "/empty" }), null);
});

test("maps fetch failures to a safe transport error", async () => {
  const adapter = createAdapter(async () => {
    throw new Error("private network detail");
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, { method: "GET", path: "/offline" }), error =>
    error.code === "HTTP_TRANSPORT_ERROR" &&
    !error.message.includes("private network detail"));
});


test("sends bounded JSON bodies only for explicitly allowlisted write methods", async () => {
  let called;
  const adapter = createAdapter(async (url, options) => {
    called = { url: url.toString(), options };
    return jsonResponse({ created: true });
  }, { allowedMethods: ["GET", "POST", "PUT", "PATCH"], maxRequestBytes: 64 });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  const body = { name: "example" };
  assert.deepEqual(await adapter.invoke(channel, {
    method: "POST", path: "/repos/example/items", body
  }), { created: true });
  assert.equal(called.options.method, "POST");
  assert.equal(called.options.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(called.options.body), body);

  await assert.rejects(adapter.invoke(channel, {
    method: "GET", path: "/repos/example/items", body
  }), /only for POST/);
  await assert.rejects(adapter.invoke(channel, {
    method: "POST", path: "/repos/example/items", body: "not-json-object"
  }), /object or array/);
  await assert.rejects(adapter.invoke(channel, {
    method: "POST", path: "/repos/example/items", body: { value: "x".repeat(100) }
  }), error => error.code === "HTTP_REQUEST_TOO_LARGE");
});

test("rejects invalid HTTP request size limits", () => {
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], maxRequestBytes: 0
  }), /maxRequestBytes/);
});


test("rejects cyclic, accessor-backed, and non-JSON request body values", async () => {
  const adapter = createAdapter(async () => jsonResponse({ ok: true }), {
    allowedMethods: ["POST"]
  });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  const cyclic = {};
  cyclic.self = cyclic;
  await assert.rejects(adapter.invoke(channel, {
    method: "POST", path: "/items", body: cyclic
  }), /unsupported value/);

  const accessor = {};
  Object.defineProperty(accessor, "secret", {
    enumerable: true,
    get() { throw new Error("getter must not execute"); }
  });
  await assert.rejects(adapter.invoke(channel, {
    method: "POST", path: "/items", body: accessor
  }), /accessor/);

  await assert.rejects(adapter.invoke(channel, {
    method: "POST", path: "/items", body: { value: 1n }
  }), /unsupported value/);
});


test("supports caller cancellation when AbortSignal.any is unavailable", async () => {
  const originalAny = AbortSignal.any;
  let receivedSignal;
  try {
    AbortSignal.any = undefined;
    const adapter = createAdapter((_url, options) => new Promise((_resolve, reject) => {
      receivedSignal = options.signal;
      options.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    }));
    const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
    const controller = new AbortController();
    const pending = adapter.invoke(channel, { method: "GET", path: "/slow" }, {
      signal: controller.signal
    });
    await new Promise(resolve => setImmediate(resolve));
    controller.abort();
    await assert.rejects(pending, error =>
      error.name === "AbortError" && error.code === "HTTP_CANCELLED"
    );
    assert.equal(receivedSignal.aborted, true);
  } finally {
    AbortSignal.any = originalAny;
  }
});

test("aborts an in-flight HTTP JSON request when its caller cancels", async () => {
  let receivedSignal;
  const adapter = createAdapter((_url, options) => new Promise((_resolve, reject) => {
    receivedSignal = options.signal;
    options.signal.addEventListener("abort", () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    }, { once: true });
  }));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  const controller = new AbortController();
  const pending = adapter.invoke(channel, { method: "GET", path: "/slow" }, {
    signal: controller.signal
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(receivedSignal);
  assert.equal(receivedSignal.aborted, false);
  controller.abort();
  await assert.rejects(pending, error =>
    error.name === "AbortError" && error.code === "HTTP_CANCELLED"
  );
  assert.equal(receivedSignal.aborted, true);
});


test("removes caller abort listeners after a successful HTTP request without AbortSignal.any", async () => {
  const originalAny = AbortSignal.any;
  const originalAdd = AbortSignal.prototype.addEventListener;
  const originalRemove = AbortSignal.prototype.removeEventListener;
  const controller = new AbortController();
  let added = 0;
  let removed = 0;
  try {
    AbortSignal.any = undefined;
    AbortSignal.prototype.addEventListener = function(type, listener, options) {
      if (this === controller.signal && type === "abort") added += 1;
      return originalAdd.call(this, type, listener, options);
    };
    AbortSignal.prototype.removeEventListener = function(type, listener, options) {
      if (this === controller.signal && type === "abort") removed += 1;
      return originalRemove.call(this, type, listener, options);
    };
    const adapter = createAdapter(async () => jsonResponse({ ok: true }));
    const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
    assert.deepEqual(await adapter.invoke(channel, { method: "GET", path: "/" }, {
      signal: controller.signal
    }), { ok: true });
    assert.equal(added, 1);
    assert.equal(removed, 1);
  } finally {
    AbortSignal.any = originalAny;
    AbortSignal.prototype.addEventListener = originalAdd;
    AbortSignal.prototype.removeEventListener = originalRemove;
  }
});


test("allows only an internally supplied bounded Authorization header when explicitly enabled", async () => {
  let sentHeaders;
  const adapter = createAdapter(async (_url, options) => {
    sentHeaders = options.headers;
    return jsonResponse({ ok: true });
  }, { allowAuthorizationHeader: true });
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  assert.deepEqual(await adapter.invoke(channel, {
    method: "GET",
    path: "/user",
    headers: { Authorization: "Bearer safe-token" }
  }), { ok: true });
  assert.equal(sentHeaders.authorization, "Bearer safe-token");
  await assert.rejects(adapter.invoke(channel, {
    method: "GET", path: "/user", headers: { "X-Other": "value" }
  }), /Authorization header/);
  await assert.rejects(adapter.invoke(channel, {
    method: "GET", path: "/user", headers: { Authorization: "Bearer bad" + String.fromCharCode(13, 10) + "Injected: yes" }
  }), /Authorization header/);
});

test("rejects Authorization headers unless the adapter was explicitly configured for vault-backed auth", async () => {
  const adapter = createAdapter(async () => jsonResponse({ ok: true }));
  const channel = await adapter.connect({ baseUrl: "https://api.github.com" });
  await assert.rejects(adapter.invoke(channel, {
    method: "GET", path: "/user", headers: { Authorization: "Bearer token" }
  }), /Authorization header/);
  assert.throws(() => new HttpJsonTransportAdapter({
    allowedHosts: ["api.github.com"], allowAuthorizationHeader: "yes"
  }), /allowAuthorizationHeader/);
});
