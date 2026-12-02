-- CAR-5: protect payable payment records and allow authorized finance roles.
-- CAR-6 role constraint is already present in the production database.
BEGIN;
ALTER TABLE public.payable_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payable_payments_admin_only ON public.payable_payments;
DROP POLICY IF EXISTS payable_payments_finance_roles ON public.payable_payments;
CREATE POLICY payable_payments_finance_roles
  ON public.payable_payments
  FOR ALL
  TO authenticated
  USING (lower(public.current_app_role()) IN ('admin', 'manager', 'finance'))
  WITH CHECK (lower(public.current_app_role()) IN ('admin', 'manager', 'finance'));
COMMIT;
