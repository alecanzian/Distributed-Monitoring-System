import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** A random URL-safe secret (tokens and credentials). */
export function newSecret(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

/** The stored form of a secret: only its hash is kept by the central side. */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Compare two secrets without leaking how many leading characters match. */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
