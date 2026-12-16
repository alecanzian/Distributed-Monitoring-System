import { SummaryBatch } from "@monitor/contracts";

export type IngestResult =
  | { ok: true; batch: SummaryBatch }
  | { ok: false; reason: string };

/**
 * Checks one incoming message before it is stored.
 * The tenant and site come from the subject the message arrived on, and the payload must agree with them.
 * A payload that claims another tenant or site is rejected, so one tenant cannot write into another's data (R5).
 */
export function ingestSummaries(subject: string, body: string): IngestResult {
  const parts = subject.split(".");
  if (parts.length !== 4 || parts[0] !== "monitor" || parts[3] !== "samples") {
    return { ok: false, reason: `unexpected subject: ${subject}` };
  }
  const tenantFromSubject = parts[1] ?? "";
  const siteFromSubject = parts[2] ?? "";

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, reason: "body is not valid JSON" };
  }

  const parsed = SummaryBatch.safeParse(json);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, reason: `schema: ${first?.message ?? "invalid batch"}` };
  }

  if (parsed.data.tenant_id !== tenantFromSubject || parsed.data.site_id !== siteFromSubject) {
    return { ok: false, reason: "payload tenant or site does not match the subject" };
  }

  return { ok: true, batch: parsed.data };
}
