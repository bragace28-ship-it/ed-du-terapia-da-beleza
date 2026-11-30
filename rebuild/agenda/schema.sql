-- Migration proposal for Agenda reconstruction. REVIEW before applying to Neon.
-- Assumes existing clients, professionals, services tables and appointments may exist;
-- reconcile names/types before running. This file is NOT applied automatically.
CREATE TABLE IF NOT EXISTS agenda_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES professionals(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
-- For appointments, reconcile existing table before migration. Expected fields:
-- id uuid PK, client_id uuid FK clients, professional_id uuid FK professionals,
-- starts_at timestamptz, ends_at timestamptz, status text, notes text,
-- created_at, updated_at, idempotency_key unique nullable.
-- Expected appointment_services: id, appointment_id FK, service_id FK,
-- duration_minutes integer snapshot, price numeric snapshot, ordinal integer.
-- Add indexes after schema reconciliation:
-- CREATE INDEX appointments_professional_time_idx ON appointments(professional_id, starts_at, ends_at);
-- CREATE INDEX appointments_client_time_idx ON appointments(client_id, starts_at);
-- CREATE INDEX agenda_blocks_professional_time_idx ON agenda_blocks(professional_id, starts_at, ends_at);
-- For race-proof overlap enforcement, use PostgreSQL exclusion constraints with tstzrange
-- and a dedicated active-status predicate after confirming extension/type/schema requirements.
