-- Report categories, seeded idempotently
CREATE TABLE IF NOT EXISTS categories (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);

INSERT INTO categories (name)
VALUES
  ('Road Damage'),
  ('Water Interruption'),
  ('Waste Collection'),
  ('Streetlight'),
  ('Drainage'),
  ('Other')
ON CONFLICT (name) DO NOTHING;
