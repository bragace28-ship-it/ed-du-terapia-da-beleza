-- Restrict all financial data to the two linked, active ED & DU administrators.
-- Uses the SECURITY DEFINER allowlist function provisioned in db/006_car5_payable_payments_rls.sql.
BEGIN;
DO $$
DECLARE
  table_name text;
  finance_tables text[] := ARRAY[
    'payables','payable_payments','card_invoices','receivables','receivable_installments',
    'financial_transactions','payments','commissions','open_finance_connections',
    'payment_gateway_configs','bank_transactions','credit_accounts','credit_alerts',
    'recurring_payments','ocr_documents'
  ];
BEGIN
  FOREACH table_name IN ARRAY finance_tables LOOP
    IF to_regclass(format('public.%I',table_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
      EXECUTE format('DROP POLICY IF EXISTS eddu_restrict_finance_two_admins ON public.%I',table_name);
      EXECUTE format(
        'CREATE POLICY eddu_restrict_finance_two_admins ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_eddu_finance_admin()) WITH CHECK (public.is_eddu_finance_admin())',
        table_name
      );
    END IF;
  END LOOP;
END $$;
COMMIT;
