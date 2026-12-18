-- Departments table with idempotent seed
CREATE TABLE IF NOT EXISTS departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT UNIQUE NOT NULL,
  description TEXT
);

INSERT INTO departments (name, description)
VALUES
  ('Roads',       'Road maintenance and repair'),
  ('Water',       'Water supply and distribution'),
  ('Sanitation',  'Waste collection and disposal'),
  ('Electricity', 'Electrical infrastructure'),
  ('Drainage',    'Drainage and flood management')
ON CONFLICT (name) DO NOTHING;
