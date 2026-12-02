import { readJsonFile, writeJsonFile } from "./json-file.js";
import { hashSecret, newSecret } from "./secrets.js";
import type { AgentConfig, AgentSource } from "./types.js";

/** Enrollment tokens are valid for this long after they are issued (24 h). */
export const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

interface Enrollable {
  tokenHash?: string;
  tokenExpiresAt?: number;
  credentialHash?: string;
}

interface SiteRecord extends Enrollable {}

interface AgentRecord extends Enrollable {
  site: string;
  machineId: string;
  intervalMs: number;
  source: AgentSource;
}

interface RegistryFile {
  sites: Record<string, SiteRecord>;
  agents: Record<string, AgentRecord>;
}

export interface IssuedToken {
  token: string;
  expiresAt: number;
}

export interface SiteEnrollment {
  site: string;
  credential: string;
}

export function agentKey(site: string, machineId: string): string {
  return `${site}/${machineId}`;
}

function assertName(value: string, what: string): void {
  if (!NAME.test(value)) {
    throw new Error(`invalid ${what} name "${value}": use lowercase letters, digits and dashes`);
  }
}

function assertSource(source: unknown): asserts source is AgentSource {
  const s = source as AgentSource | null;
  if (typeof s === "object" && s !== null && s.kind === "simulated") return;
  if (typeof s === "object" && s !== null && s.kind === "node_exporter" && /^https?:\/\/\S+$/.test(s.url)) return;
  throw new Error('source must be {"kind":"simulated"} or {"kind":"node_exporter","url":"http(s)://..."}');
}

/**
 * Central registry of sites and machines. Tokens are single-use and expire;
 * credentials are issued when a token is used. Only hashes are stored.
 * Saved to a JSON file when a path is given.
 */
export class Registry {
  private data: RegistryFile;

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly path?: string,
  ) {
    this.data = path ? readJsonFile<RegistryFile>(path, { sites: {}, agents: {} }) : { sites: {}, agents: {} };
  }

  createSite(name: string): IssuedToken {
    assertName(name, "site");
    if (this.data.sites[name]) throw new Error(`site ${name} already exists`);
    const issued = this.issue();
    this.data.sites[name] = { tokenHash: issued.hash, tokenExpiresAt: issued.expiresAt };
    this.save();
    return { token: issued.token, expiresAt: issued.expiresAt };
  }

  createAgent(
    site: string,
    machineId: string,
    intervalMs: number,
    source: AgentSource = { kind: "simulated" },
  ): IssuedToken & { agentId: string } {
    assertName(machineId, "machine");
    if (!this.data.sites[site]) throw new Error(`unknown site ${site}`);
    if (!Number.isInteger(intervalMs) || intervalMs < 1000) {
      throw new Error("intervalMs must be an integer of at least 1000");
    }
    assertSource(source);
    const key = agentKey(site, machineId);
    if (this.data.agents[key]) throw new Error(`machine ${machineId} already exists in ${site}`);
    const issued = this.issue();
    this.data.agents[key] = {
      site,
      machineId,
      intervalMs,
      source,
      tokenHash: issued.hash,
      tokenExpiresAt: issued.expiresAt,
    };
    this.save();
    return { token: issued.token, expiresAt: issued.expiresAt, agentId: key };
  }

  /** Use a site token once: returns the site's credential, or null if the token is unknown, used or expired. */
  enrollSite(token: string): SiteEnrollment | null {
    const hash = hashSecret(token);
    for (const [site, record] of Object.entries(this.data.sites)) {
      if (record.tokenHash === hash && this.live(record.tokenExpiresAt)) {
        const credential = this.consume(record);
        this.save();
        return { site, credential };
      }
    }
    return null;
  }

  /** Use an agent token once: returns the agent's configuration and credential, or null if refused. */
  enrollAgent(token: string): AgentConfig | null {
    const hash = hashSecret(token);
    for (const record of Object.values(this.data.agents)) {
      if (record.tokenHash === hash && this.live(record.tokenExpiresAt)) {
        const credential = this.consume(record);
        this.save();
        return {
          site: record.site,
          machineId: record.machineId,
          intervalMs: record.intervalMs,
          credential,
          source: record.source,
        };
      }
    }
    return null;
  }

  /** The site a site credential belongs to, or null. */
  siteForCredential(credential: string): string | null {
    const hash = hashSecret(credential);
    for (const [site, record] of Object.entries(this.data.sites)) {
      if (record.credentialHash === hash) return site;
    }
    return null;
  }

  hasMachine(site: string, machineId: string): boolean {
    return this.data.agents[agentKey(site, machineId)] !== undefined;
  }

  private issue(): { token: string; hash: string; expiresAt: number } {
    const token = newSecret();
    return { token, hash: hashSecret(token), expiresAt: this.clock() + TOKEN_TTL_MS };
  }

  private live(expiresAt?: number): boolean {
    return expiresAt !== undefined && this.clock() < expiresAt;
  }

  /** Replace the token with a credential: the token can no longer be used. */
  private consume(record: Enrollable): string {
    const credential = newSecret(32);
    record.tokenHash = undefined;
    record.tokenExpiresAt = undefined;
    record.credentialHash = hashSecret(credential);
    return credential;
  }

  private save(): void {
    if (this.path) writeJsonFile(this.path, this.data);
  }
}
