-- Caixa de entrada de orçamentos enviados por sistemas externos (planilha guardada até alguém importar).
CREATE TABLE IF NOT EXISTS "orcamento_caixa_entrada" (
  "id" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT,
  "tamanho" INTEGER NOT NULL DEFAULT 0,
  "conteudo" BYTEA NOT NULL,
  "origem" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "tratadoEm" TIMESTAMP(3),
  "tratadoPor" TEXT,
  "situacao" TEXT NOT NULL DEFAULT 'PENDENTE',
  CONSTRAINT "orcamento_caixa_entrada_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "orcamento_caixa_entrada_situacao_createdAt_idx"
  ON "orcamento_caixa_entrada"("situacao", "createdAt");
