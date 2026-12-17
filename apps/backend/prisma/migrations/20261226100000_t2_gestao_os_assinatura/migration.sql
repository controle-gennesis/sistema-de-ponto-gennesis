-- POC 2.10 (req 35): assinatura eletrônica de documentos e versões dos documentos de imóveis. Idempotente.
CREATE TABLE IF NOT EXISTS "gestao_os_assinaturas" (
  "id" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "documentId" TEXT,
  "documentVersion" INTEGER NOT NULL DEFAULT 1,
  "fileName" TEXT,
  "sha256" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "comment" TEXT,
  "signerId" TEXT NOT NULL,
  "signerName" TEXT NOT NULL,
  "signerPosition" TEXT,
  "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_assinaturas_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_fileUrl_idx" ON "gestao_os_assinaturas"("fileUrl");
CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_documentId_idx" ON "gestao_os_assinaturas"("documentId");
CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_signerId_idx" ON "gestao_os_assinaturas"("signerId");

CREATE TABLE IF NOT EXISTS "gestao_os_document_versions" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileName" TEXT,
  "mimeType" TEXT,
  "note" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_document_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_document_versions_documentId_version_key" ON "gestao_os_document_versions"("documentId", "version");
CREATE INDEX IF NOT EXISTS "gestao_os_document_versions_documentId_idx" ON "gestao_os_document_versions"("documentId");
