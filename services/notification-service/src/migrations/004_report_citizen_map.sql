-- Maps reportId → citizenId for use by report.status_changed consumer
-- (The report.status_changed schema does not carry citizenId)
CREATE TABLE IF NOT EXISTS report_citizen_map (
  report_id  UUID PRIMARY KEY,
  citizen_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
