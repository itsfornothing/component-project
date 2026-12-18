-- Local report cache populated from report.submitted events
CREATE TABLE IF NOT EXISTS report_cache (
  report_id     UUID PRIMARY KEY,
  citizen_id    UUID NOT NULL,
  category      TEXT NOT NULL,
  department_id UUID,
  status        TEXT NOT NULL DEFAULT 'Submitted'
                CHECK (status IN ('Submitted','Assigned','InProgress','Resolved','Rejected'))
);
