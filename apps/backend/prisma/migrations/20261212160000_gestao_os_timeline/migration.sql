-- Histórico completo da OS: alterações de dados e comentários excluídos com registro.
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "changeLog" JSONB;
ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "deletedById" TEXT;
