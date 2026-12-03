-- QA ONLY: restore four appointment links from two matching Neon snapshots.
-- Source branches: pre-e2e-hardening-20261201 and backup-master-rebuild-20261130.
-- The same four appointment IDs carried identical client_id/professional_id values
-- in both snapshots. The fifth appointment (4e517635-45e8-4762-b9be-89fd61cdd705)
-- was already orphaned in both snapshots and is deliberately not changed.
-- Do not apply this file to production.

BEGIN;

INSERT INTO public.clients
  (id,name,email,phone,loyalty_points,active,created_at,updated_at)
VALUES
  ('72e25230-941b-409f-8a27-64950ba36bf6','Carlos E Braga','bragace28@gmail.com','+5511992102905',0,true,'2026-11-23T14:07:25.209453Z','2026-11-30T23:17:38.505664Z'),
  ('e4a92491-4bf7-48e6-8ccc-11280a6e6193','TESTE API VALIDACAO','teste-api-validacao@example.com','+5500000000000',0,true,'2026-11-30T17:28:09.582068Z','2026-11-30T23:17:37.808736Z'),
  ('110b7c96-1736-41f9-9b20-9aa6b3b56da6','Carlos E Bragaa','bragace288@gmail.com','+5511992102905',0,true,'2026-11-30T19:46:19.059892Z','2026-11-30T23:17:37.387486Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.professionals
  (id,name,email,phone,specialty,commission_rate,active,created_at,updated_at)
VALUES
  ('ec17ce51-0dfd-4a59-8efd-6f28a20318c0','Edu','bragace28@gmail.com','11992102905',NULL,30,true,'2026-11-23T14:14:15.614924Z','2026-11-30T23:17:39.465046Z'),
  ('c958d15e-ed1e-4899-83f6-d2e4dc292275','Ed',NULL,NULL,NULL,30,true,'2026-11-30T17:27:15.039346Z','2026-11-30T23:17:38.956172Z')
ON CONFLICT (id) DO NOTHING;

WITH verified_links(appointment_id,client_id,professional_id) AS (
  VALUES
    ('0f0748a6-41a0-4611-8fb9-8a9da1d00410'::uuid,'72e25230-941b-409f-8a27-64950ba36bf6'::uuid,'ec17ce51-0dfd-4a59-8efd-6f28a20318c0'::uuid),
    ('aa4ba8d3-0d4c-49db-8520-1aa7f3c0476f'::uuid,'72e25230-941b-409f-8a27-64950ba36bf6'::uuid,'ec17ce51-0dfd-4a59-8efd-6f28a20318c0'::uuid),
    ('9628d09f-1d56-4c01-92db-ff8bfe7da99d'::uuid,'e4a92491-4bf7-48e6-8ccc-11280a6e6193'::uuid,'c958d15e-ed1e-4899-83f6-d2e4dc292275'::uuid),
    ('518cafc1-0681-4c01-807d-2d96787f4e2a'::uuid,'110b7c96-1736-41f9-9b20-9aa6b3b56da6'::uuid,'c958d15e-ed1e-4899-83f6-d2e4dc292275'::uuid)
)
UPDATE public.appointments a
SET client_id=v.client_id, professional_id=v.professional_id, updated_at=now()
FROM verified_links v
WHERE a.id=v.appointment_id
  AND a.client_id IS NULL
  AND a.professional_id IS NULL;

INSERT INTO public.audit_logs
  (id,actor_user_id,action,entity_type,entity_id,old_data,new_data,created_at)
SELECT
  gen_random_uuid(),NULL,'backfill_appointment_orphan_from_verified_snapshots',
  'appointments',a.id,
  jsonb_build_object('client_id',NULL,'professional_id',NULL),
  jsonb_build_object('client_id',a.client_id,'professional_id',a.professional_id,
                     'provenance','two independent QA snapshots'),
  now()
FROM public.appointments a
WHERE a.id IN (
  '0f0748a6-41a0-4611-8fb9-8a9da1d00410',
  'aa4ba8d3-0d4c-49db-8520-1aa7f3c0476f',
  '9628d09f-1d56-4c01-92db-ff8bfe7da99d',
  '518cafc1-0681-4c01-807d-2d96787f4e2a'
)
AND a.client_id IS NOT NULL
AND a.professional_id IS NOT NULL
AND NOT EXISTS (
  SELECT 1 FROM public.audit_logs l
  WHERE l.action='backfill_appointment_orphan_from_verified_snapshots'
    AND l.entity_type='appointments' AND l.entity_id=a.id
);

INSERT INTO public.schema_migrations(version,description,applied_at)
VALUES (
  '20261202_002',
  'Restore four appointment links from two matching QA snapshots; retain one unrecoverable legacy orphan',
  now()
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
