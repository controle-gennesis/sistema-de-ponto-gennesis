-- Abrangência do usuário na estrutura organizacional (POC 1.8, req 06).
CREATE TABLE IF NOT EXISTS "gestao_os_user_scopes" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_user_scopes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_user_scopes_userId_level_targetId_key" ON "gestao_os_user_scopes"("userId", "level", "targetId");
CREATE INDEX IF NOT EXISTS "gestao_os_user_scopes_userId_idx" ON "gestao_os_user_scopes"("userId");
CREATE INDEX IF NOT EXISTS "gestao_os_user_scopes_level_targetId_idx" ON "gestao_os_user_scopes"("level", "targetId");
