-- Conversa com a credenciada na OS (POC 1.6, req 26):
-- comentário interno (a credenciada não vê), empresa de quem escreveu e controle de leitura.
ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "internal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "authorCompany" TEXT;

CREATE TABLE IF NOT EXISTS "gestao_os_comment_reads" (
  "id" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_comment_reads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_comment_reads_workOrderId_userId_key" ON "gestao_os_comment_reads"("workOrderId", "userId");
CREATE INDEX IF NOT EXISTS "gestao_os_comment_reads_userId_idx" ON "gestao_os_comment_reads"("userId");

-- Comentários antigos de credenciada ganham a empresa (antes do campo existir).
UPDATE "gestao_os_work_order_comments" c
SET "authorCompany" = COALESCE(NULLIF(p."tradeName", ''), p."name")
FROM "gestao_os_user_agents" a
JOIN "gestao_os_providers" p ON p."id" = a."providerId"
WHERE c."userId" = a."userId"
  AND a."agentType" = 'CREDENCIADA'
  AND c."authorCompany" IS NULL;
