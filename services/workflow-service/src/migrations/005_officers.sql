-- Officers table: local cache of officer-department mappings from user events
CREATE TABLE IF NOT EXISTS officers (
  user_id       UUID PRIMARY KEY,
  department_id UUID,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  event_at      TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
