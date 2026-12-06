import test from "node:test";
import assert from "node:assert/strict";
import {
  cloneJsonValue,
  createRuntimeId,
  decodeBase64,
  encodeBase64,
  utf8ByteLength
} from "../src/core/runtime-compat.js";

test("createRuntimeId fails closed when Web Crypto UUID generation is unavailable", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
    assert.throws(() => createRuntimeId(), /Secure random UUID generation is unavailable/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "crypto", descriptor);
    else delete globalThis.crypto;
  }
});

test("Base64 helpers round-trip binary bytes and reject non-canonical input", () => {
  const values = [
    new Uint8Array([0]),
    new Uint8Array([0, 1, 2, 253, 254, 255]),
    new Uint8Array(Array.from({ length: 255 }, (_, index) => index))
  ];
  for (const value of values) {
    const encoded = encodeBase64(value);
    assert.deepEqual(decodeBase64(encoded), value);
  }
  assert.throws(() => decodeBase64("AB=="), /canonical/);
  assert.throws(() => decodeBase64("not base64"), /canonical/);
});

test("UTF-8 byte length handles ASCII, multibyte text, and surrogate pairs", () => {
  assert.equal(utf8ByteLength("hello"), 5);
  assert.equal(utf8ByteLength("مرحبا"), 10);
  assert.equal(utf8ByteLength("A😀B"), 6);
  assert.equal(utf8ByteLength("\uD800"), 3);
});

test("JSON clone returns independent nested data", () => {
  const original = { nested: [{ value: 1 }] };
  const cloned = cloneJsonValue(original);
  cloned.nested[0].value = 2;
  assert.equal(original.nested[0].value, 1);
});

test("JSON clone preserves prototype-named keys without prototype pollution", () => {
  const original = JSON.parse('{"__proto__":{"polluted":true}}');
  const cloned = cloneJsonValue(original);
  assert.equal(Object.getPrototypeOf(cloned), Object.prototype);
  assert.equal(Object.hasOwn(cloned, "__proto__"), true);
  assert.equal(cloned.__proto__.polluted, true);
  assert.equal({}.polluted, undefined);
});

test("runtime ID provider returns non-empty unique identifiers", () => {
  const first = createRuntimeId();
  const second = createRuntimeId();
  assert.equal(typeof first, "string");
  assert.ok(first.length > 0);
  assert.notEqual(first, second);
});
