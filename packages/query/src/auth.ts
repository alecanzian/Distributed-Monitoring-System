import type { IncomingMessage } from "node:http";
import { jwtVerify, type JWTVerifyGetKey, type KeyLike } from "jose";

/** The two roles from the requirements (R6). Anything else in a token is ignored. */
export const ROLES = ["operator", "manager"] as const;
export type Role = (typeof ROLES)[number];

/** The verified identity of a caller. The tenant is taken only from the signed token. */
export interface Identity {
  tenantId: string;
  /** Who the caller is, from the token's subject claim. Recorded as the actor of writes. */
  subject: string;
  roles: Role[];
}

export interface VerifierOptions {
  /** The OIDC issuer the token must come from. */
  issuer: string;
  /** The audience this API must be named in. */
  audience: string;
  /** A public key, or a key lookup such as a remote JWKS set in production. */
  key: KeyLike | JWTVerifyGetKey;
}

/** Name of the claim carrying the tenant, configured on the identity provider. */
const TENANT_CLAIM = "tenant_id";
const ROLES_CLAIM = "roles";
const SUBJECT_CLAIM = "sub";

/**
 * Creates a verifier for signed access tokens. It pins the algorithm to RS256, so a token
 * cannot choose a weaker one, and it rejects a token without a tenant.
 * Throws when the token is invalid, expired, from another issuer or for another audience.
 */
export function createTokenVerifier(options: VerifierOptions): (token: string) => Promise<Identity> {
  return async (token: string): Promise<Identity> => {
    const checks = { issuer: options.issuer, audience: options.audience, algorithms: ["RS256"] };
    // jose has separate overloads for a fixed key and a key lookup, so each is called on its own.
    const { payload } =
      typeof options.key === "function"
        ? await jwtVerify(token, options.key, checks)
        : await jwtVerify(token, options.key, checks);

    const tenant = payload[TENANT_CLAIM];
    if (typeof tenant !== "string" || tenant.length === 0) {
      throw new Error("token has no tenant");
    }

    const subject = payload[SUBJECT_CLAIM];
    if (typeof subject !== "string" || subject.length === 0) {
      throw new Error("token has no subject");
    }

    const claimed = payload[ROLES_CLAIM];
    const roles = Array.isArray(claimed)
      ? claimed.filter((role): role is Role => (ROLES as readonly string[]).includes(role as string))
      : [];

    return { tenantId: tenant, subject, roles };
  };
}

/**
 * Resolves the full verified identity of a request, or null when the token is missing or invalid.
 * Write routes use this, since they need the caller's roles and subject as well as the tenant.
 */
export function identityFromBearer(
  verify: (token: string) => Promise<Identity>,
): (req: IncomingMessage) => Promise<Identity | null> {
  return async (req) => {
    const token = bearerToken(req.headers.authorization);
    if (token === null) return null;
    try {
      return await verify(token);
    } catch {
      return null;
    }
  };
}

/** Returns the token from an "Authorization: Bearer <token>" header, or null if there is none. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/**
 * Turns a token verifier into the server's tenant resolver. A missing, invalid or expired
 * token resolves to null, so the server answers 401 and never reads data for it.
 */
export function resolverFromBearer(verify: (token: string) => Promise<Identity>): (req: IncomingMessage) => Promise<string | null> {
  return async (req) => {
    const token = bearerToken(req.headers.authorization);
    if (token === null) return null;
    try {
      return (await verify(token)).tenantId;
    } catch {
      return null;
    }
  };
}

/** Thrown when a caller lacks the role an action requires. Routes answer it with 403. */
export class ForbiddenError extends Error {
  constructor(role: Role) {
    super(`requires the ${role} role`);
    this.name = "ForbiddenError";
  }
}

/** True when the verified identity carries the role. */
export function hasRole(identity: Identity, role: Role): boolean {
  return identity.roles.includes(role);
}

/** Throws ForbiddenError unless the identity carries the role. Operator-only actions call this first (R6). */
export function requireRole(identity: Identity, role: Role): void {
  if (!hasRole(identity, role)) throw new ForbiddenError(role);
}
