-- CAR-5: restrict payables and partial payments to the two explicitly authorized administrators.
-- Access requires an active app_users row with role=admin, a linked Neon Auth user,
-- and one of the two allowlisted email addresses. No manager/finance role receives access.
-- The second administrator must first be provisioned in Neon Auth and linked in public.app_users.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_eddu_finance_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users au
    WHERE au.auth_user_id = auth.uid()::text
      AND lower(btrim(au.email)) IN (
        'bragace28@gmail.com',
        'fedgard67@gmail.com'
      )
      AND lower(au.role) = 'admin'
      AND lower(au.status) IN ('ativo', 'active')
  );
$$;

REVOKE ALL ON FUNCTION public.is_eddu_finance_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_eddu_finance_admin() TO authenticated;

ALTER TABLE public.payables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payable_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS eddu_admin_full_payables ON public.payables;
DROP POLICY IF EXISTS eddu_two_admins_only_payables ON public.payables;
DROP POLICY IF EXISTS payable_payments_admin_only ON public.payable_payments;
DROP POLICY IF EXISTS payable_payments_finance_roles ON public.payable_payments;
DROP POLICY IF EXISTS eddu_two_admins_only_payable_payments ON public.payable_payments;

CREATE POLICY eddu_two_admins_only_payables
  ON public.payables
  FOR ALL
  TO authenticated
  USING (public.is_eddu_finance_admin())
  WITH CHECK (public.is_eddu_finance_admin());

CREATE POLICY eddu_two_admins_only_payable_payments
  ON public.payable_payments
  FOR ALL
  TO authenticated
  USING (public.is_eddu_finance_admin())
  WITH CHECK (public.is_eddu_finance_admin());

-- Card invoices are the source records for credit-card payables. Keep them under
-- the same two-admin allowlist rather than a generic admin-only policy.
ALTER TABLE public.card_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS eddu_admin_full_card_invoices ON public.card_invoices;
DROP POLICY IF EXISTS eddu_two_admins_only_card_invoices ON public.card_invoices;
CREATE POLICY eddu_two_admins_only_card_invoices
  ON public.card_invoices
  FOR ALL
  TO authenticated
  USING (public.is_eddu_finance_admin())
  WITH CHECK (public.is_eddu_finance_admin());

-- The general finance policy may still expose ordinary ledger entries to
-- manager/finance users. This restrictive policy hides only payable ledger rows
-- from every identity outside the exact two-admin allowlist.
ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS eddu_restrict_payable_ledger_to_two_admins ON public.financial_transactions;
CREATE POLICY eddu_restrict_payable_ledger_to_two_admins
  ON public.financial_transactions
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (type <> 'payable' OR public.is_eddu_finance_admin())
  WITH CHECK (type <> 'payable' OR public.is_eddu_finance_admin());

COMMIT;
