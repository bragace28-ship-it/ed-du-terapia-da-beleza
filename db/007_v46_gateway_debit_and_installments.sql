-- V46 Smart Gateway: explicit debit-card enablement.
-- Debit is routed only through PagBank; fee rates remain in fee_config JSONB.
ALTER TABLE public.payment_gateway_configs
  ADD COLUMN IF NOT EXISTS debit_enabled boolean NOT NULL DEFAULT false;
