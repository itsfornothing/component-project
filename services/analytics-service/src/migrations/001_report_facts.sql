-- Analytics service: report_facts table
-- Populated exclusively from consumed events (report.submitted, report.assigned, report.status_changed)

CREATE TABLE IF NOT EXISTS report_facts (
  report_id           UUID            PRIMARY KEY,
  citizen_id          UUID,
  category            TEXT,
  title               TEXT,
  created_at          TIMESTAMPTZ,
  latitude            DOUBLE PRECISION,
  longitude           DOUBLE PRECISION,
  status              TEXT            NOT NULL DEFAULT 'Submitted',
  department_id       UUID,
  department_name     TEXT,
  assigned_at         TIMESTAMPTZ,
  resolved_at         TIMESTAMPTZ,
  submitted_event_at  TIMESTAMPTZ,
  status_event_at     TIMESTAMPTZ,
  assignment_event_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_report_facts_department_id ON report_facts (department_id);
CREATE INDEX IF NOT EXISTS idx_report_facts_status       ON report_facts (status);
CREATE INDEX IF NOT EXISTS idx_report_facts_created_at   ON report_facts (created_at);
