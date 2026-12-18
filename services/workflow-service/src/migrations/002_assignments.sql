-- Assignments tracking department/officer assignments to reports
CREATE TABLE IF NOT EXISTS assignments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id     UUID NOT NULL,
  department_id UUID NOT NULL,
  officer_id    UUID,
  assigned_by   UUID NOT NULL,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_current    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_assignments_report_current
  ON assignments(report_id, is_current);
