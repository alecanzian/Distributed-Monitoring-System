import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importSPKI } from "jose";
import { createTokenVerifier } from "./auth.js";
import { ensureDevKeys, issueDevToken } from "./dev-token.js";

async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "dev-keys-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("creates a key pair once and reuses it on later calls", async () => {
  await withDir(async (dir) => {
    const first = await ensureDevKeys(join(dir, "keys"));
    const second = await ensureDevKeys(join(dir, "keys"));
    assert.equal(first.privateKeyPem, second.privateKeyPem);
    assert.match(first.publicKeyPem, /BEGIN PUBLIC KEY/);
  });
});

test("a token it issues verifies with the matching public key, and carries tenant and role", async () => {
  await withDir(async (dir) => {
    const keys = await ensureDevKeys(join(dir, "keys"));
    const token = await issueDevToken({
      privateKeyPem: keys.privateKeyPem,
      issuer: "monitor-dev",
      audience: "monitor-query",
      subject: "dev-manager",
      tenant: "tenant-a",
      roles: ["manager"],
      ttlSeconds: 600,
    });
    const verify = createTokenVerifier({
      issuer: "monitor-dev",
      audience: "monitor-query",
      key: await importSPKI(keys.publicKeyPem, "RS256"),
    });
    assert.deepEqual(await verify(token), { tenantId: "tenant-a", subject: "dev-manager", roles: ["manager"] });
  });
});

test("refuses a tenant, a role or a lifetime that makes no sense", async () => {
  await withDir(async (dir) => {
    const keys = await ensureDevKeys(join(dir, "keys"));
    const base = { privateKeyPem: keys.privateKeyPem, issuer: "i", audience: "a", subject: "s", tenant: "t", roles: ["operator" as const], ttlSeconds: 60 };
    await assert.rejects(issueDevToken({ ...base, subject: " " }), RangeError);
    await assert.rejects(issueDevToken({ ...base, tenant: " " }), RangeError);
    await assert.rejects(issueDevToken({ ...base, roles: ["admin" as never] }), RangeError);
    await assert.rejects(issueDevToken({ ...base, ttlSeconds: 0 }), RangeError);
  });
});
