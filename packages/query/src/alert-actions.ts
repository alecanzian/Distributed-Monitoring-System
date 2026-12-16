import type { BuiltQuery } from "./history.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ACTOR_LENGTH = 200;

export interface AcknowledgeRequest {
  /** Taken from the caller's verified identity, never from the URL alone (R5). */
  tenantId: string;
  alertId: string;
  /** Who acknowledged the alert, taken from the verified identity. */
  actor: string;
}

/**
 * Builds the update that acknowledges one alert. It acts only on an alert of the caller's
 * tenant, and only once: an alert that is already acknowledged is left as it was, so the
 * first acknowledgement is the one kept. Every value is a bound parameter.
 */
export function buildAcknowledgeQuery(request: AcknowledgeRequest): BuiltQuery {
  if (request.tenantId.length === 0) throw new RangeError("tenantId is required");
  if (!UUID.test(request.alertId)) throw new RangeError("alertId must be a UUID");
  if (request.actor.length === 0 || request.actor.length > MAX_ACTOR_LENGTH) {
    throw new RangeError("actor must be a non-empty name of at most 200 characters");
  }

  return {
    text:
      "UPDATE alerts SET acknowledged_at = now(), acknowledged_by = $3 " +
      "WHERE tenant_id = $1 AND alert_id = $2 AND acknowledged_at IS NULL " +
      "RETURNING alert_id, acknowledged_at, acknowledged_by",
    values: [request.tenantId, request.alertId, request.actor],
  };
}
