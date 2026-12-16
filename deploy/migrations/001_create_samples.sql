-- Raw samples from all sites.
-- The primary key starts with tenant_id (R5: tenant isolation) and includes event_time,
-- which TimescaleDB requires for the hypertable partition key.
-- A replayed sample has the same key, so inserting it again is a no-op (see ON CONFLICT in the collector).

CREATE TABLE IF NOT EXISTS samples (
    tenant_id     text             NOT NULL,
    site_id       text             NOT NULL,
    machine_id    text             NOT NULL,
    machine_type  text             NOT NULL,
    metric        text             NOT NULL,
    event_time    timestamptz      NOT NULL,
    value         double precision NOT NULL,
    quality       text             NOT NULL CHECK (quality IN ('good', 'uncertain', 'bad')),
    seq           bigint           NOT NULL,
    batch_id      text             NOT NULL,
    received_at   timestamptz      NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, machine_id, metric, event_time)
);

SELECT create_hypertable('samples', 'event_time', if_not_exists => TRUE);
