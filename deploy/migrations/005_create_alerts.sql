-- Alert rules, one set per tenant. A rule is a threshold on one metric (R6).
-- The comparator and metric length match the checks in the query API, and the database repeats them.
CREATE TABLE IF NOT EXISTS alert_rules (
    rule_id      uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    text             NOT NULL,
    metric       text             NOT NULL CHECK (char_length(metric) BETWEEN 1 AND 200),
    comparator   text             NOT NULL CHECK (comparator IN ('>', '<')),
    threshold    double precision NOT NULL,
    created_at   timestamptz      NOT NULL DEFAULT now(),
    updated_at   timestamptz      NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_rules_tenant ON alert_rules (tenant_id);

-- Fired alerts. The unique key means a replayed summary cannot raise the same alert twice.
-- Acknowledgement is recorded on the alert itself, with who acknowledged it and when.
CREATE TABLE IF NOT EXISTS alerts (
    alert_id         uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        text             NOT NULL,
    rule_id          uuid             NOT NULL REFERENCES alert_rules (rule_id) ON DELETE CASCADE,
    machine_id       text             NOT NULL,
    metric           text             NOT NULL,
    window_start     timestamptz      NOT NULL,
    value            double precision NOT NULL,
    fired_at         timestamptz      NOT NULL DEFAULT now(),
    acknowledged_at  timestamptz,
    acknowledged_by  text,
    UNIQUE (rule_id, machine_id, window_start)
);

CREATE INDEX IF NOT EXISTS alerts_tenant_fired ON alerts (tenant_id, fired_at DESC);
