-- ED & DU V46 — finalize appointment NOT NULL after audited backfill.
-- This migration intentionally fails closed while any historical orphan remains.
ALTER TABLE public.appointments
  ALTER COLUMN client_id SET NOT NULL;
ALTER TABLE public.appointments
  ALTER COLUMN professional_id SET NOT NULL;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_required;
ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_required;

INSERT INTO public.schema_migrations(version, description)
VALUES ('20261202_002', 'Set appointments.client_id and professional_id NOT NULL after zero-orphan verification')
ON CONFLICT (version) DO NOTHING;
