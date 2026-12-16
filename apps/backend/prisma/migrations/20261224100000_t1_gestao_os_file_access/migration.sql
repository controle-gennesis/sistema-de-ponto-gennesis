-- POC 1.10 (req 32): nível de acesso por arquivo (anexos da OS e documentos do imóvel). Idempotente.
CREATE TABLE IF NOT EXISTS "gestao_os_file_access" (
  "id" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "restricted" BOOLEAN NOT NULL DEFAULT true,
  "allowedUserIds" JSONB NOT NULL DEFAULT '[]',
  "allowedPositions" JSONB NOT NULL DEFAULT '[]',
  "allowedBranchIds" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT,
  "createdByName" TEXT,
  "history" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_file_access_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_file_access_fileUrl_key" ON "gestao_os_file_access"("fileUrl");
