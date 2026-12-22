-- 22/12/2026 — serviço personalizado na comanda (nome+preço, sem vínculo
-- de catálogo) violava command_items_check, que exigia service_id NOT NULL
-- para item 'service' (erro real na comanda da Yve). A API de comandas
-- aplica esta correção de forma idempotente em runtime
-- (ensureCustomServiceItem em functions/api/commands.js); este arquivo é o
-- registro da migração. Produto continua exigindo product_id (estoque).
ALTER TABLE public.command_items ADD COLUMN IF NOT EXISTS size text;
ALTER TABLE public.command_items DROP CONSTRAINT IF EXISTS command_items_check;
ALTER TABLE public.command_items ADD CONSTRAINT command_items_check
  CHECK (((item_type = 'service' AND product_id IS NULL)
       OR (item_type = 'product' AND product_id IS NOT NULL AND service_id IS NULL)));
