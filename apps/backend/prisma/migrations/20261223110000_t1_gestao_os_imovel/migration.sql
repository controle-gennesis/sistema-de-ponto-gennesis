-- Ficha do imóvel (POC 1.9, req 08): caracterização, endereço completo e histórico de alterações.
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "propertyType" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "areaM2" DECIMAL(12,2);
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "postalCode" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "street" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "streetNumber" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "complement" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "district" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "city" TEXT;
ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "state" TEXT;

CREATE TABLE IF NOT EXISTS "gestao_os_building_changes" (
  "id" TEXT NOT NULL,
  "buildingId" TEXT NOT NULL,
  "userId" TEXT,
  "userName" TEXT,
  "kind" TEXT NOT NULL DEFAULT 'UPDATE',
  "changes" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_building_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_building_changes_buildingId_createdAt_idx" ON "gestao_os_building_changes"("buildingId", "createdAt");
