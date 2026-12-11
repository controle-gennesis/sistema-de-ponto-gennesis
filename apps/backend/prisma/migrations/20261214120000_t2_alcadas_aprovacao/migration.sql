-- Alçadas de aprovação por usuário ou cargo (POC 2.4, req 07).
CREATE TABLE IF NOT EXISTS "gestao_os_approval_limits" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "userId" TEXT,
  "position" TEXT,
  "maxAmount" DECIMAL(15,2),
  "updatedById" TEXT,
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_approval_limits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_approval_limits_scope_userId_key" ON "gestao_os_approval_limits"("scope", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_approval_limits_scope_position_key" ON "gestao_os_approval_limits"("scope", "position");
