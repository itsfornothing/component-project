-- User contact data synced from auth-service events
CREATE TABLE IF NOT EXISTS user_contacts (
  user_id       UUID PRIMARY KEY,
  email         TEXT NOT NULL,
  full_name     TEXT,
  role          TEXT NOT NULL,
  department_id UUID,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  event_at      TIMESTAMPTZ
);
