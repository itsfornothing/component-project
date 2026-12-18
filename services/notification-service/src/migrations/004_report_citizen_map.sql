-- Legacy fallback: maps reportId → citizenId for older report.status_changed
-- events that predate the citizenId payload field.
CREATE TABLE IF NOT EXISTS report_citizen_map (
  report_id  UUID PRIMARY KEY,
  citizen_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
