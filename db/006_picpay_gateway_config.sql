-- PicPay Checkout Standard gateway registration.
-- Additive and idempotent: keeps existing fee values and gateway settings.
-- Validate on a Neon QA branch before applying to production.

ALTER TABLE public.payment_gateway_configs
  DROP CONSTRAINT IF EXISTS payment_gateway_configs_gateway_check;

ALTER TABLE public.payment_gateway_configs
  ADD CONSTRAINT payment_gateway_configs_gateway_check
  CHECK (gateway IN ('stripe', 'pagbank', 'asaas', 'picpay'));

INSERT INTO public.payment_gateway_configs
  (gateway, active, pix_enabled, credit_card_enabled, debit_enabled, fee_config)
VALUES
  ('picpay', true, true, true, false, '{}'::jsonb)
ON CONFLICT (gateway) DO NOTHING;
