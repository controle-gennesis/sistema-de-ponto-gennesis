-- Tipo de agente do usuário (POC 1.2, req 02): Administração ou Credenciada. Sem registro = Gerenciadora.
CREATE TABLE IF NOT EXISTS "gestao_os_user_agents" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "agentType" TEXT NOT NULL,
  "providerId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_user_agents_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_user_agents_userId_key" ON "gestao_os_user_agents"("userId");
CREATE INDEX IF NOT EXISTS "gestao_os_user_agents_providerId_idx" ON "gestao_os_user_agents"("providerId");
CREATE INDEX IF NOT EXISTS "gestao_os_user_agents_agentType_idx" ON "gestao_os_user_agents"("agentType");
