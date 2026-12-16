/** Where the verifier gets the public keys that sign access tokens. Exactly one is set. */
export type KeySource = { kind: "jwks"; url: string } | { kind: "publicKeyFile"; path: string };

export interface QueryConfig {
  databaseUrl: string;
  port: number;
  issuer: string;
  audience: string;
  key: KeySource;
}

/**
 * Reads the query API settings from the environment and reports every problem at once.
 * Production sets JWT_JWKS_URL to the identity provider's key set. Local development sets
 * JWT_PUBLIC_KEY_FILE to a PEM file produced by the dev token tool.
 */
export function loadQueryConfig(env: Record<string, string | undefined>): QueryConfig {
  const problems: string[] = [];
  const required = (name: string): string => {
    const value = env[name];
    if (value === undefined || value.trim() === "") {
      problems.push(`${name} is required`);
      return "";
    }
    return value.trim();
  };

  const databaseUrl = required("DATABASE_URL");
  const issuer = required("JWT_ISSUER");
  const audience = required("JWT_AUDIENCE");

  const jwks = env.JWT_JWKS_URL?.trim() ?? "";
  const file = env.JWT_PUBLIC_KEY_FILE?.trim() ?? "";
  if (jwks !== "" && file !== "") problems.push("set either JWT_JWKS_URL or JWT_PUBLIC_KEY_FILE, not both");
  if (jwks === "" && file === "") problems.push("set JWT_JWKS_URL or JWT_PUBLIC_KEY_FILE");

  const rawPort = env.QUERY_PORT?.trim() ?? "8080";
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push("QUERY_PORT must be a port number");

  if (problems.length > 0) throw new Error(`invalid query API settings: ${problems.join("; ")}`);

  const key: KeySource = jwks !== "" ? { kind: "jwks", url: jwks } : { kind: "publicKeyFile", path: file };
  return { databaseUrl, port, issuer, audience, key };
}
