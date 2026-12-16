import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import type { AddressInfo } from "node:net";
import {
  bearerToken,
  createTokenVerifier,
  ForbiddenError,
  hasRole,
  requireRole,
  resolverFromBearer,
  type Identity,
} from "./auth.js";
import { createQueryServer } from "./server.js";

const ISSUER = "https://idp.example.test/realms/monitor";
const AUDIENCE = "monitor-query";

async function setupKeys() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const verify = createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, key: publicKey });
  return { verify, privateKey };
}

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const verify = createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, key: publicKey });
  const sign = (claims: Record<string, unknown>, options: { expiresIn?: string; issuer?: string } = {}) => {
    const subject = typeof claims.sub === "string" ? claims.sub : "user-1";
    const jwt = new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setSubject(subject)
      .setExpirationTime(options.expiresIn ?? "5m");
    return jwt.sign(privateKey);
  };
  return { verify, sign };
}

test("a valid token yields the tenant and the known roles", async () => {
  const { verify, sign } = await setup();
  const identity = await verify(await sign({ tenant_id: "tenant-a", roles: ["operator", "auditor"] }));
  assert.equal(identity.tenantId, "tenant-a");
  assert.equal(identity.subject, "user-1");
  assert.deepEqual(identity.roles, ["operator"]);
});

test("a token without a subject is rejected", async () => {
  const { verify, privateKey } = await setupKeys();
  const noSubject = await new SignJWT({ tenant_id: "tenant-a" })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime("5m")
    .sign(privateKey);
  await assert.rejects(verify(noSubject), /no subject/);
});

test("a token without a tenant is rejected", async () => {
  const { verify, sign } = await setup();
  await assert.rejects(verify(await sign({ roles: ["operator"] })), /no tenant/);
});

test("an expired token is rejected", async () => {
  const { verify, sign } = await setup();
  await assert.rejects(verify(await sign({ tenant_id: "tenant-a" }, { expiresIn: "-1m" })));
});

test("a token from another issuer is rejected", async () => {
  const { verify, sign } = await setup();
  await assert.rejects(verify(await sign({ tenant_id: "tenant-a" }, { issuer: "https://evil.example.test" })));
});

test("a token signed with another key is rejected", async () => {
  const { verify } = await setup();
  const other = await generateKeyPair("RS256");
  const forged = await new SignJWT({ tenant_id: "tenant-a" })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime("5m")
    .sign(other.privateKey);
  await assert.rejects(verify(forged));
});

test("a token with no roles gets an empty role list", async () => {
  const { verify, sign } = await setup();
  const identity = await verify(await sign({ tenant_id: "tenant-a" }));
  assert.deepEqual(identity.roles, []);
});

test("reads the bearer token from the Authorization header", () => {
  assert.equal(bearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assert.equal(bearerToken("bearer abc"), "abc");
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken(undefined), null);
});

test("the server answers 401 without a token and reads data only with a valid one", async () => {
  const { verify, sign } = await setup();
  const rows: string[] = [];
  const server = createQueryServer({
    source: { async rows(_text, values) { rows.push(String(values[0])); return [{ metric: "metric.00" }]; } },
    resolveTenant: resolverFromBearer(verify),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const path = "/history?machine=m1&from=0&to=60000";
  try {
    assert.equal((await fetch(`${base}${path}`)).status, 401);
    assert.equal((await fetch(`${base}${path}`, { headers: { authorization: "Bearer not.a.token" } })).status, 401);
    const good = await sign({ tenant_id: "tenant-a" });
    const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${good}` } });
    assert.equal(res.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  assert.deepEqual(rows, ["tenant-a"]);
});

test("an operator passes the operator check, a manager does not (R6)", () => {
  const operator: Identity = { tenantId: "tenant-a", subject: "user-1", roles: ["operator"] };
  const manager: Identity = { tenantId: "tenant-a", subject: "user-2", roles: ["manager"] };
  assert.equal(hasRole(operator, "operator"), true);
  assert.equal(hasRole(manager, "operator"), false);
  assert.doesNotThrow(() => requireRole(operator, "operator"));
  assert.throws(() => requireRole(manager, "operator"), ForbiddenError);
});

test("a caller with no roles is refused every role-gated action", () => {
  const nobody: Identity = { tenantId: "tenant-a", subject: "user-3", roles: [] };
  assert.throws(() => requireRole(nobody, "operator"), ForbiddenError);
  assert.throws(() => requireRole(nobody, "manager"), ForbiddenError);
});
