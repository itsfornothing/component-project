-- In-app and email notifications
CREATE TABLE IF NOT EXISTS notifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL,
  type              TEXT NOT NULL,
  title             TEXT NOT NULL,
  body              TEXT NOT NULL,
  report_id         UUID,
  event_id          TEXT,
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  email_status      TEXT NOT NULL DEFAULT 'pending'
                    CHECK (email_status IN ('pending', 'sent', 'failed')),
  email_attempts    INT NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notifications_recipient_idx
  ON notifications (recipient_user_id);

-- One notification row per (event, recipient)
CREATE UNIQUE INDEX IF NOT EXISTS notifications_event_recipient_uniq
  ON notifications (event_id, recipient_user_id)
  WHERE event_id IS NOT NULL;
