-- ED & DU | CAR-5 + CAR-6
-- Apply first on a Neon branch and verify role isolation before production.
-- Keep payable_payments no more permissive than its parent payables table:
-- the current parent policy grants direct table access to admin only.
BEGIN;

ALTER TABLE public.app_users
  DROP CONSTRAINT IF EXISTS app_users_role_check;

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_role_check
  CHECK (role = ANY (ARRAY[
    'admin'::text,
    'professional'::text,
    'client'::text,
    'manager'::text,
    'receptionist'::text,
    'finance'::text
  ]));

ALTER TABLE public.payable_payments
  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payable_payments_admin_only
  ON public.payable_payments;

CREATE POLICY payable_payments_admin_only
  ON public.payable_payments
  FOR ALL
  TO authenticated
  USING (public.current_app_role() = 'admin'::text)
  WITH CHECK (public.current_app_role() = 'admin'::text);

COMMIT;
