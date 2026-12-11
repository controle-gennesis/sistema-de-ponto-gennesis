-- Autorização eletrônica de execução à credenciada (POC 1.4, req 25).
CREATE TABLE IF NOT EXISTS "gestao_os_authorizations" (
  "id" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "workOrderNumber" INTEGER,
  "providerId" TEXT NOT NULL,
  "providerName" TEXT NOT NULL,
  "providerDocument" TEXT,
  "object" TEXT NOT NULL,
  "location" TEXT,
  "amount" DECIMAL(15,2),
  "budgetId" TEXT,
  "budgetNumber" INTEGER,
  "deadlineAt" TIMESTAMP(3),
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "authorizedById" TEXT NOT NULL,
  "authorizedByName" TEXT,
  "authorizedByRole" TEXT,
  "authorizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedById" TEXT,
  "revokedByName" TEXT,
  "revokedAt" TIMESTAMP(3),
  "revokeReason" TEXT,
  "firstViewedAt" TIMESTAMP(3),
  "firstViewedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_authorizations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_authorizations_number_key" ON "gestao_os_authorizations"("number");
CREATE INDEX IF NOT EXISTS "gestao_os_authorizations_workOrderId_idx" ON "gestao_os_authorizations"("workOrderId");
CREATE INDEX IF NOT EXISTS "gestao_os_authorizations_providerId_idx" ON "gestao_os_authorizations"("providerId");
CREATE INDEX IF NOT EXISTS "gestao_os_authorizations_status_idx" ON "gestao_os_authorizations"("status");
