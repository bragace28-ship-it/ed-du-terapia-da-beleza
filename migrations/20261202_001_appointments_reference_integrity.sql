-- ED & DU V46 — prevent new appointment orphans while historical rows are being identified.
-- Historical NULL rows are intentionally preserved until an operator supplies a verified mapping.
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version text PRIMARY KEY,
  description text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_fkey;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_client_id_fkey
  FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_fkey;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_fkey
  FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_required;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_client_id_required
  CHECK (client_id IS NOT NULL) NOT VALID;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_required;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_required
  CHECK (professional_id IS NOT NULL) NOT VALID;

INSERT INTO public.schema_migrations(version, description)
VALUES ('20261202_001', 'Prevent new appointment orphans; preserve existing rows pending audited backfill')
ON CONFLICT (version) DO NOTHING;
