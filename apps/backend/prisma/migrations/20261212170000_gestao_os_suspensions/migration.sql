-- Ciclo da OS: suspensão e retomada com motivo.
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "suspensions" JSONB;
