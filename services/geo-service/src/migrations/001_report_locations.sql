-- report_locations: stores spatial data for each submitted report
-- PostGIS extension is already created in geo_db (by db-init/init.sh)
CREATE TABLE IF NOT EXISTS report_locations (
  report_id       UUID PRIMARY KEY,
  geom            GEOGRAPHY(Point, 4326),   -- nullable: may arrive via status_changed before submitted
  address_text    TEXT,
  category        TEXT,                      -- nullable: filled when report.submitted is processed
  status          TEXT NOT NULL DEFAULT 'Submitted',
  status_event_at TIMESTAMPTZ,              -- occurredAt of the last status_changed event
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Spatial index for proximity queries (ST_DWithin, ST_MakeEnvelope)
CREATE INDEX IF NOT EXISTS report_locations_geom_idx
  ON report_locations USING GIST(geom);
