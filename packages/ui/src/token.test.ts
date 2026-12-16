import { test } from "node:test";
import assert from "node:assert/strict";
import { createTokenStore } from "./token.js";

test("starts with no token", () => {
  assert.equal(createTokenStore().get(), null);
});

test("stores a token, trimmed of surrounding spaces", () => {
  const store = createTokenStore();
  store.set("  abc.def.ghi  ");
  assert.equal(store.get(), "abc.def.ghi");
});

test("refuses an empty token", () => {
  const store = createTokenStore();
  assert.throws(() => store.set("   "), RangeError);
  assert.equal(store.get(), null);
});

test("clear removes the token", () => {
  const store = createTokenStore();
  store.set("abc");
  store.clear();
  assert.equal(store.get(), null);
});

test("listeners hear every change until they unsubscribe", () => {
  const store = createTokenStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });
  store.set("abc");
  store.clear();
  unsubscribe();
  store.set("def");
  assert.equal(calls, 2);
});
