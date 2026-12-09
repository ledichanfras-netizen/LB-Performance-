BEGIN;
CREATE SCHEMA IF NOT EXISTS lb_agenda;
DO $$ BEGIN
  REVOKE ALL ON SCHEMA lb_agenda FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;

CREATE TABLE IF NOT EXISTS lb_agenda.slots (
  id uuid PRIMARY KEY,
  organization_id text NOT NULL,
  athlete_id text,
  student_name text NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time text NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 480),
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  color text NOT NULL DEFAULT 'emerald',
  note text NOT NULL DEFAULT '',
  active_from date NOT NULL,
  archived_on date,
  paused_from date,
  paused_until date,
  pause_reason text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lb_agenda_slots_org ON lb_agenda.slots(organization_id, weekday);

CREATE TABLE IF NOT EXISTS lb_agenda.sessions (
  id uuid PRIMARY KEY,
  organization_id text NOT NULL,
  slot_id uuid REFERENCES lb_agenda.slots(id) ON DELETE SET NULL,
  athlete_id text,
  student_name text NOT NULL,
  session_date date NOT NULL,
  start_time text NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 480),
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  color text NOT NULL DEFAULT 'emerald',
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','missed','cancelled')),
  note text NOT NULL DEFAULT '',
  absence_actor text NOT NULL DEFAULT '',
  absence_reason text NOT NULL DEFAULT '',
  closing_id uuid,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lb_agenda_sessions_slot_date
  ON lb_agenda.sessions(slot_id, session_date)
  WHERE slot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lb_agenda_sessions_org_date
  ON lb_agenda.sessions(organization_id, session_date);

CREATE TABLE IF NOT EXISTS lb_agenda.closings (
  id uuid PRIMARY KEY,
  organization_id text NOT NULL,
  month text NOT NULL,
  student_key text NOT NULL,
  athlete_id text,
  student_name text NOT NULL,
  sessions_count integer NOT NULL CHECK (sessions_count >= 0),
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  method text NOT NULL DEFAULT 'pix',
  paid_on date NOT NULL,
  note text NOT NULL DEFAULT '',
  voided_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lb_agenda_closings_org_month
  ON lb_agenda.closings(organization_id, month);

ALTER TABLE lb_agenda.slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE lb_agenda.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lb_agenda.closings ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON ALL TABLES IN SCHEMA lb_agenda FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;
COMMIT;
