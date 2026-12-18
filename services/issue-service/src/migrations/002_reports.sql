-- Reports owned by issue-service
CREATE TABLE IF NOT EXISTS reports (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  citizen_id          UUID NOT NULL,
  title               TEXT NOT NULL,
  description         TEXT NOT NULL,
  category_id         INTEGER REFERENCES categories(id),
  status              TEXT NOT NULL DEFAULT 'Submitted'
                        CHECK (status IN ('Submitted','Assigned','InProgress','Resolved','Rejected')),
  latitude            NUMERIC(9,6) NOT NULL,
  longitude           NUMERIC(9,6) NOT NULL,
  address_text        TEXT,
  department_id       UUID,
  officer_id          UUID,
  photo_path          TEXT,
  status_event_at     TIMESTAMPTZ,
  assignment_event_at TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_citizen_created
  ON reports(citizen_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_department ON reports(department_id);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at);
