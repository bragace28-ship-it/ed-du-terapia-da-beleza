-- QA ONLY: revert a client/professional association without historical provenance.
-- The appointment was null-linked in both preserved snapshots. The later IDs
-- appeared in the live QA branch without an audit event and did not match either
-- snapshot. Do not apply to production.
BEGIN;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_required;
ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_required;

WITH before_row AS (
  SELECT id,client_id,professional_id
  FROM public.appointments
  WHERE id='4e517635-45e8-4762-b9be-89fd61cdd705'
    AND client_id='6e3a818c-d8af-44c9-9e5e-f63b2639f15d'
    AND professional_id='0e477d85-9aaa-4461-a67d-190792ce1194'
  FOR UPDATE
),
changed AS (
  UPDATE public.appointments a
  SET client_id=NULL,professional_id=NULL,updated_at=now()
  FROM before_row b
  WHERE a.id=b.id
  RETURNING a.id,b.client_id AS previous_client_id,b.professional_id AS previous_professional_id
)
INSERT INTO public.audit_logs
  (id,actor_user_id,action,entity_type,entity_id,old_data,new_data,created_at)
SELECT gen_random_uuid(),NULL,'revert_unverified_legacy_appointment_link',
  'appointments',id,
  jsonb_build_object('client_id',previous_client_id,'professional_id',previous_professional_id),
  jsonb_build_object('client_id',NULL,'professional_id',NULL,'reason','No provenance in either preserved QA snapshot'),
  now()
FROM changed;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_client_id_required CHECK (client_id IS NOT NULL) NOT VALID;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_required CHECK (professional_id IS NOT NULL) NOT VALID;

INSERT INTO public.schema_migrations(version,description,applied_at)
VALUES (
  '20261202_003',
  'Revert unverified legacy appointment link; keep NOT VALID guards against new orphans',
  now()
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
