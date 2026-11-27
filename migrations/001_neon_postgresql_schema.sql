-- Esquema SQL de referencia para PostgreSQL (compatible con Neon / Cloud SQL)
-- CredencialZebra Studio

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cost_centers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  career_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS card_templates (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  orientation TEXT NOT NULL DEFAULT 'horizontal',
  primary_color TEXT NOT NULL DEFAULT '#0F2942',
  accent_color TEXT NOT NULL DEFAULT '#B48A3E',
  institution_name TEXT NOT NULL DEFAULT 'Instituto Superior & Corporativo',
  subtitle_text TEXT NOT NULL DEFAULT 'Credencial Institucional',
  logo_url TEXT,
  photo_shape TEXT NOT NULL DEFAULT 'rounded',
  show_rut BOOLEAN NOT NULL DEFAULT TRUE,
  show_career BOOLEAN NOT NULL DEFAULT TRUE,
  show_role BOOLEAN NOT NULL DEFAULT TRUE,
  show_cost_center BOOLEAN NOT NULL DEFAULT TRUE,
  footer_note TEXT NOT NULL DEFAULT 'Documento personal e intransferible',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS print_batches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id),
  template_id INTEGER REFERENCES card_templates(id),
  emission_type TEXT NOT NULL DEFAULT 'first_issue',
  total_cards INTEGER NOT NULL,
  operator_name TEXT NOT NULL,
  notes TEXT,
  printed_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS printed_cards (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES print_batches(id) ON DELETE CASCADE,
  cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id),
  normalized_rut TEXT NOT NULL,
  display_rut TEXT NOT NULL,
  full_name TEXT NOT NULL,
  career TEXT NOT NULL,
  role TEXT NOT NULL,
  cost_center_name TEXT NOT NULL,
  has_photo BOOLEAN NOT NULL DEFAULT FALSE,
  emission_type TEXT NOT NULL DEFAULT 'first_issue',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS printed_cards_normalized_rut_idx
  ON printed_cards (normalized_rut);

CREATE TABLE IF NOT EXISTS supplies_inventory (
  id SERIAL PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_stock INTEGER NOT NULL DEFAULT 0,
  min_stock_threshold INTEGER NOT NULL DEFAULT 100,
  yield_per_unit INTEGER NOT NULL DEFAULT 1,
  prints_remaining_in_open_unit INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supply_movements (
  id SERIAL PRIMARY KEY,
  supply_id INTEGER NOT NULL REFERENCES supplies_inventory(id) ON DELETE CASCADE,
  batch_id INTEGER REFERENCES print_batches(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id),
  movement_type TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  cards_printed_count INTEGER NOT NULL DEFAULT 0,
  reference_note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
