-- Standard processed_events table for idempotent event handling
CREATE TABLE IF NOT EXISTS processed_events (
  event_id      TEXT        PRIMARY KEY,
  processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
