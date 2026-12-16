import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { bearerToken, createTokenVerifier } from "./auth.js";

const ISSUER = "https://idp.example.test/realms/monitor";
const AUDIENCE = "monitor-query";

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const verify = createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, key: publicKey });
  const sign = (claims: Record<string, unknown>, options: { expiresIn?: string; issuer?: string } = {}) => {
    let jwt = new SignJWT(claims).setProtectedHeader({ alg: "RS256" }).setIssuer(options.issuer ?? ISSUER).setAudience(AUDIENCE).setIssuedAt();
    jwt = jwt.setExpirationTime(options.expiresIn ?? "5m");
    return jwt.sign(privateKey);
  };
  return { verify, sign };
}

test("a valid token yields the tenant and the known roles", async () => {
  const { verify, sign } = await setup();
  const identity = await verify(await sign({ tenant_id: "tenant-a", roles: ["operator", "auditor"] }));
  assert.equal(identity.tenantId, "tenant-a");
  assert.deepEqual(identity.roles, ["operator"]);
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
