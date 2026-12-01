-- ED & DU — Gestão de Contas a Pagar
-- Additive, idempotent migration. Does not remove existing records.
ALTER TABLE public.payables
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'Salão',
  ADD COLUMN IF NOT EXISTS paid_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_reason text,
  ADD COLUMN IF NOT EXISTS attachment_ref text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='payables_classification_check') THEN
    ALTER TABLE public.payables ADD CONSTRAINT payables_classification_check
      CHECK (classification IN ('Salão','Casa','Híbrida'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='payables_paid_amount_check') THEN
    ALTER TABLE public.payables ADD CONSTRAINT payables_paid_amount_check
      CHECK (paid_amount >= 0 AND paid_amount <= amount);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.payable_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payable_id uuid NOT NULL REFERENCES public.payables(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_at timestamptz NOT NULL DEFAULT now(),
  method text,
  notes text,
  attachment_ref text,
  created_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payable_payments_parent_date_idx
  ON public.payable_payments(payable_id, paid_at DESC);
