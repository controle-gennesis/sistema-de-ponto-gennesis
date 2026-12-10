-- Fiscalização técnica da OS: constatações, inconformidades e providências.
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "inspections" JSONB;
