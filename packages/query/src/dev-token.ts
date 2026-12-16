import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { exportPKCS8, exportSPKI, generateKeyPair, importPKCS8, SignJWT } from "jose";
import { ROLES, type Role } from "./auth.js";

export interface DevKeys {
  privateKeyPem: string;
  publicKeyPem: string;
}

/**
 * Loads the local signing key pair from the directory, or creates it on first use.
 * The private key is written with owner-only permissions and must never be committed.
 */
export async function ensureDevKeys(dir: string): Promise<DevKeys> {
  const privatePath = join(dir, "private.pem");
  const publicPath = join(dir, "public.pem");
  try {
    return {
      privateKeyPem: await readFile(privatePath, "utf8"),
      publicKeyPem: await readFile(publicPath, "utf8"),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const { privateKey, publicKey } = await generateKeyPair("RS256", { modulusLength: 2048, extractable: true });
  const keys: DevKeys = {
    privateKeyPem: await exportPKCS8(privateKey),
    publicKeyPem: await exportSPKI(publicKey),
  };
  await mkdir(dir, { recursive: true });
  await writeFile(privatePath, keys.privateKeyPem, { mode: 0o600 });
  await writeFile(publicPath, keys.publicKeyPem);
  return keys;
}

export interface DevTokenRequest {
  privateKeyPem: string;
  issuer: string;
  audience: string;
  subject: string;
  tenant: string;
  roles: Role[];
  ttlSeconds: number;
}

/** Signs an access token shaped like the ones the identity provider issues in production. */
export async function issueDevToken(request: DevTokenRequest): Promise<string> {
  if (request.subject.trim() === "") throw new RangeError("subject is required");
  if (request.tenant.trim() === "") throw new RangeError("tenant is required");
  if (!Number.isInteger(request.ttlSeconds) || request.ttlSeconds <= 0) {
    throw new RangeError("ttlSeconds must be a positive integer");
  }
  for (const role of request.roles) {
    if (!(ROLES as readonly string[]).includes(role)) throw new RangeError(`unknown role: ${role}`);
  }

  const key = await importPKCS8(request.privateKeyPem, "RS256");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ tenant_id: request.tenant, roles: request.roles })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(request.issuer)
    .setAudience(request.audience)
    .setSubject(request.subject)
    .setIssuedAt(now)
    .setExpirationTime(now + request.ttlSeconds)
    .sign(key);
}
