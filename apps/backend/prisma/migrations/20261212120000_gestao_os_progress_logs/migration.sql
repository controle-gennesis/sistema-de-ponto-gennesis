-- Andamento da execução da OS (registros em ordem cronológica).
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "progressLogs" JSONB;
