-- Motivo da devolução ou cancelamento do item da RM, visível no mapa de cotação.
ALTER TABLE IF EXISTS "material_request_items" ADD COLUMN IF NOT EXISTS "procurementNote" JSONB;
