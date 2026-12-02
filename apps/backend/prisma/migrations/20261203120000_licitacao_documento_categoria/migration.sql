-- Categoria e autor dos documentos anexados às licitações
ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "categoria" TEXT;
ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "userName" TEXT;
