-- Anexos de OS excluídos com justificativa (exclusão lógica).
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "deletedAttachments" JSONB;
