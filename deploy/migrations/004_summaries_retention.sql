-- Keep window summaries for 6 hours, the same as raw samples (R4).
-- The history and drill-down views read summaries, so this is the window they can show.
-- TimescaleDB drops whole chunks, so this is cheap and does not slow inserts.

SELECT add_retention_policy('summaries', INTERVAL '6 hours', if_not_exists => TRUE);
