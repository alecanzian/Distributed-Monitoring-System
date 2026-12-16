-- Keep raw samples for 6 hours (R4: history of the last few hours).
-- Longer history is served from aggregates, which are added in a later migration.
-- TimescaleDB drops whole chunks, so this is cheap and does not slow inserts.

SELECT add_retention_policy('samples', INTERVAL '6 hours', if_not_exists => TRUE);
