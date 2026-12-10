-- Rede credenciada: dados completos e situação cadastral.
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "tradeName" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "street" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "streetNumber" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "district" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "city" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "state" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "zipCode" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "responsibleName" TEXT;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "specialtyIds" JSONB;
ALTER TABLE IF EXISTS "gestao_os_providers" ADD COLUMN IF NOT EXISTS "statusLog" JSONB;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'gestao_os_providers' AND column_name = 'status') THEN
    ALTER TABLE "gestao_os_providers" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE';
    UPDATE "gestao_os_providers" SET "status" = 'INACTIVE' WHERE "isActive" = false;
  END IF;
END $$;
