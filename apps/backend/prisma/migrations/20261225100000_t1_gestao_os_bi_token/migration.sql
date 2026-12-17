-- POC E2 (req 45): tokens de acesso à API de dados para ferramentas de BI (só leitura). Idempotente.
CREATE TABLE IF NOT EXISTS "gestao_os_bi_tokens" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenPrefix" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdById" TEXT,
  "createdByName" TEXT,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedByName" TEXT,
  "lastUsedAt" TIMESTAMP(3),
  "requestCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_bi_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_bi_tokens_tokenHash_key" ON "gestao_os_bi_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "gestao_os_bi_tokens_userId_idx" ON "gestao_os_bi_tokens"("userId");
