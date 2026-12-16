import { test } from "node:test";
import assert from "node:assert/strict";
import { loadQueryConfig } from "./config.js";

const base = {
  DATABASE_URL: "postgresql://monitor:monitor-dev@localhost:5432/monitor",
  JWT_ISSUER: "https://idp.example.test/realms/monitor",
  JWT_AUDIENCE: "monitor-query",
};

test("loads a configuration that uses a JWKS URL", () => {
  const config = loadQueryConfig({ ...base, JWT_JWKS_URL: "https://idp.example.test/keys" });
  assert.equal(config.port, 8080);
  assert.deepEqual(config.key, { kind: "jwks", url: "https://idp.example.test/keys" });
});

test("loads a configuration that uses a public key file", () => {
  const config = loadQueryConfig({ ...base, JWT_PUBLIC_KEY_FILE: "/keys/public.pem", QUERY_PORT: "9000" });
  assert.equal(config.port, 9000);
  assert.deepEqual(config.key, { kind: "publicKeyFile", path: "/keys/public.pem" });
});

test("lists every missing setting at once", () => {
  assert.throws(() => loadQueryConfig({ JWT_PUBLIC_KEY_FILE: "/keys/public.pem" }), (error: Error) => {
    assert.match(error.message, /DATABASE_URL is required/);
    assert.match(error.message, /JWT_ISSUER is required/);
    assert.match(error.message, /JWT_AUDIENCE is required/);
    return true;
  });
});

test("refuses both key sources and refuses no key source", () => {
  assert.throws(() => loadQueryConfig({ ...base, JWT_JWKS_URL: "https://x", JWT_PUBLIC_KEY_FILE: "/k" }), /not both/);
  assert.throws(() => loadQueryConfig(base), /JWT_JWKS_URL or JWT_PUBLIC_KEY_FILE/);
});

test("refuses a port that is not a valid port number", () => {
  assert.throws(() => loadQueryConfig({ ...base, JWT_JWKS_URL: "https://x", QUERY_PORT: "70000" }), /QUERY_PORT/);
  assert.throws(() => loadQueryConfig({ ...base, JWT_JWKS_URL: "https://x", QUERY_PORT: "abc" }), /QUERY_PORT/);
});
