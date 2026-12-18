-- Endereço do aparelho (iPhone) para o aviso de ligação que abre a tela nativa (VoIP push).
CREATE TABLE IF NOT EXISTS "push_voip_tokens" (
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_voip_tokens_pkey" PRIMARY KEY ("token")
);
CREATE INDEX IF NOT EXISTS "push_voip_tokens_userId_idx" ON "push_voip_tokens"("userId");
