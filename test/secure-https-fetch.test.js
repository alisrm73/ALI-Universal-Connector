import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import {
  createPinnedHttpsResponse,
  isPublicIpAddress
} from "../src/transports/secure-https-fetch.js";

test("accepts globally routable IPv4 and IPv6 addresses", () => {
  for (const address of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "2001:4860:4860::8888"]) {
    assert.equal(isPublicIpAddress(address), true, address);
  }
});

test("rejects private, local, reserved, documentation and non-global addresses", () => {
  for (const address of [
    "0.1.2.3", "10.0.0.1", "100.64.0.1", "127.0.0.1",
    "169.254.1.1", "172.16.0.1", "192.0.0.1", "192.0.2.1",
    "192.168.1.1", "198.18.0.1", "198.51.100.1", "203.0.113.1",
    "224.0.0.1", "240.0.0.1", "::", "::1", "::ffff:127.0.0.1",
    "fc00::1", "fe80::1", "ff02::1", "2001:db8::1", "2002::1", "3fff::1"
  ]) {
    assert.equal(isPublicIpAddress(address), false, address);
  }
});

test("rejects DNS answers containing private or mixed public/private addresses before connecting", async () => {
  let requests = 0;
  for (const records of [
    [{ address: "127.0.0.1", family: 4 }],
    [
      { address: "1.1.1.1", family: 4 },
      { address: "10.0.0.8", family: 4 }
    ],
    []
  ]) {
    await assert.rejects(createPinnedHttpsResponse("https://api.example.test/data", {}, {
      lookupImpl: async () => records,
      requestImpl: () => { requests += 1; throw new Error("must not connect"); }
    }));
  }
  assert.equal(requests, 0);
});

test("pins the socket lookup to a validated address while retaining hostname TLS identity", async () => {
  let requestOptions;
  const response = await createPinnedHttpsResponse("https://api.example.test/data", {
    method: "GET",
    headers: { accept: "application/json" }
  }, {
    lookupImpl: async () => [
      { address: "1.1.1.1", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 }
    ],
    requestImpl: (url, options) => {
      requestOptions = { url, options };
      const request = new EventEmitter();
      request.end = () => {
        options.lookup(url.hostname, { all: true }, (error, addresses) => {
          assert.ifError(error);
          assert.deepEqual(addresses, [{ address: "1.1.1.1", family: 4 }]);
          const incoming = new PassThrough();
          incoming.statusCode = 200;
          incoming.statusMessage = "OK";
          incoming.rawHeaders = ["content-type", "application/json"];
          request.emit("response", incoming);
          incoming.end('{"ok":true}');
        });
      };
      return request;
    }
  });

  assert.equal(requestOptions.options.servername, "api.example.test");
  assert.equal(requestOptions.options.rejectUnauthorized, true);
  assert.deepEqual(await response.json(), { ok: true });
});

test("normalizes Fetch Headers before passing them to the native HTTPS request", async () => {
  let requestOptions;
  const response = await createPinnedHttpsResponse("https://api.example.test/mcp", {
    method: "POST",
    headers: new Headers({
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    }),
    body: JSON.stringify({ jsonrpc: "2.0", method: "initialize", id: 1 })
  }, {
    lookupImpl: async () => [{ address: "1.1.1.1", family: 4 }],
    requestImpl: (_url, options) => {
      requestOptions = options;
      const request = new EventEmitter();
      request.end = body => {
        assert.match(body, /"method":"initialize"/);
        const incoming = new PassThrough();
        incoming.statusCode = 200;
        incoming.statusMessage = "OK";
        incoming.rawHeaders = ["content-type", "application/json"];
        request.emit("response", incoming);
        incoming.end('{"ok":true}');
      };
      return request;
    }
  });

  assert.equal(requestOptions.headers["content-type"], "application/json");
  assert.equal(requestOptions.headers.accept, "application/json, text/event-stream");
  assert.deepEqual(await response.json(), { ok: true });
});

test("rejects non-HTTPS targets before DNS lookup", async () => {
  let lookups = 0;
  await assert.rejects(createPinnedHttpsResponse("http://api.example.test/data", {}, {
    lookupImpl: async () => { lookups += 1; return []; }
  }), /HTTPS/);
  assert.equal(lookups, 0);
});
