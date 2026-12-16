import { fileURLToPath } from "node:url";
import { ensureDevKeys, issueDevToken } from "./dev-token.js";
import { ROLES, type Role } from "./auth.js";

/**
 * Prints a development access token to stdout. Settings the token must match are the
 * same ones the local query API reads. The key pair lives in DEV_KEY_DIR.
 *
 *   npm run dev-token -w @monitor/query -- --tenant tenant-a --role operator
 */
function option(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`--${name} needs a value`);
  return value;
}

async function main(): Promise<void> {
  const tenant = option("tenant");
  if (tenant === undefined) throw new Error("--tenant is required");

  const role = option("role", "operator") as Role;
  if (!(ROLES as readonly string[]).includes(role)) throw new Error(`--role must be one of ${ROLES.join(", ")}`);

  const keys = await ensureDevKeys(process.env.DEV_KEY_DIR ?? fileURLToPath(new URL("../../../deploy/dev/keys", import.meta.url)));
  const token = await issueDevToken({
    privateKeyPem: keys.privateKeyPem,
    issuer: process.env.JWT_ISSUER ?? "monitor-dev",
    audience: process.env.JWT_AUDIENCE ?? "monitor-query",
    subject: option("subject", `dev-${tenant}-${role}`) ?? `dev-${tenant}-${role}`,
    tenant,
    roles: [role],
    ttlSeconds: Number(option("ttl", "28800")),
  });
  process.stdout.write(`${token}\n`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
