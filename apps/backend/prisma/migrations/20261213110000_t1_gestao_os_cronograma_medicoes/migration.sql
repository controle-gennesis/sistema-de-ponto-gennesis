-- Cronograma, evolução física e medições da OS (requisito 29).
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "schedule" JSONB;
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "scheduleLog" JSONB;
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "measurements" JSONB;
