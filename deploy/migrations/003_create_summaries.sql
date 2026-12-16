-- Window summaries from the site aggregators.
-- The primary key identifies one metric of one machine in one window, so a replayed summary
-- is a duplicate and inserting it again is a no-op (see ON CONFLICT in the collector).
-- Partitioned by window_start, the TimescaleDB partition key, which must be part of the primary key.

CREATE TABLE IF NOT EXISTS summaries (
    tenant_id     text             NOT NULL,
    site_id       text             NOT NULL,
    machine_id    text             NOT NULL,
    metric        text             NOT NULL,
    window_start  timestamptz      NOT NULL,
    window_ms     integer          NOT NULL CHECK (window_ms > 0),
    sample_count  integer          NOT NULL CHECK (sample_count >= 0),
    bad_count     integer          NOT NULL CHECK (bad_count >= 0 AND bad_count <= sample_count),
    min           double precision,
    max           double precision,
    mean          double precision,
    batch_id      text             NOT NULL,
    received_at   timestamptz      NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, machine_id, metric, window_ms, window_start)
);

SELECT create_hypertable('summaries', 'window_start', if_not_exists => TRUE);
