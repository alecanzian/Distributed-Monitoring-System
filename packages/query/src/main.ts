import { readFile } from "node:fs/promises";
import { createRemoteJWKSet, importSPKI, type JWTVerifyGetKey, type KeyLike } from "jose";
import { createTokenVerifier, identityFromBearer, resolverFromBearer } from "./auth.js";
import { loadQueryConfig } from "./config.js";
import { pgRowSourceFromUrl } from "./pg-source.js";
import { createQueryServer } from "./server.js";

/**
 * Query API entry point. Settings come from the environment, validated before anything
 * starts. Shuts down on SIGINT or SIGTERM: the server stops accepting requests and the
 * database pool closes.
 */
async function main(): Promise<void> {
  const config = loadQueryConfig(process.env);

  const key: KeyLike | JWTVerifyGetKey =
    config.key.kind === "jwks"
      ? createRemoteJWKSet(new URL(config.key.url))
      : await importSPKI(await readFile(config.key.path, "utf8"), "RS256");

  const verify = createTokenVerifier({ issuer: config.issuer, audience: config.audience, key });
  const { source, close } = pgRowSourceFromUrl(config.databaseUrl);
  const server = createQueryServer({
    source,
    resolveTenant: resolverFromBearer(verify),
    resolveIdentity: identityFromBearer(verify),
    onRefusal: (entry) => console.error(JSON.stringify(entry)),
  });

  await new Promise<void>((resolve) => server.listen(config.port, "0.0.0.0", () => resolve()));
  console.error(JSON.stringify({ level: "info", msg: "query API listening", port: config.port }));

  const shutdown = async (signal: string): Promise<void> => {
    console.error(JSON.stringify({ level: "info", msg: "shutting down", signal }));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ level: "error", msg: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
