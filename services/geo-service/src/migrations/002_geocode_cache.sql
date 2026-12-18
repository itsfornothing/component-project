-- geocode_cache: stores reverse-geocode results to avoid repeated Nominatim calls
CREATE TABLE IF NOT EXISTS geocode_cache (
  key        TEXT PRIMARY KEY,
  response   JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
