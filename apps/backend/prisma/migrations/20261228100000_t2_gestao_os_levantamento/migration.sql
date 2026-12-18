-- POC 2.11 (req 44): levantamento de quantitativos extraído de projetos. Idempotente.
CREATE TABLE IF NOT EXISTS "gestao_os_levantamentos" (
  "id" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileName" TEXT,
  "fileKind" TEXT NOT NULL,
  "fileSha256" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PRELIMINAR',
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "details" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkedById" TEXT,
  "checkedByName" TEXT,
  "checkedAt" TIMESTAMP(3),
  "checkNote" TEXT,
  "workOrderId" TEXT,
  "budgetId" TEXT,
  "incorporatedAt" TIMESTAMP(3),
  CONSTRAINT "gestao_os_levantamentos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_levantamentos_fileUrl_idx" ON "gestao_os_levantamentos"("fileUrl");
CREATE INDEX IF NOT EXISTS "gestao_os_levantamentos_status_idx" ON "gestao_os_levantamentos"("status");

CREATE TABLE IF NOT EXISTS "gestao_os_levantamento_itens" (
  "id" TEXT NOT NULL,
  "levantamentoId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "element" TEXT NOT NULL,
  "measure" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "extractedQuantity" DECIMAL(18,4) NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "note" TEXT,
  "included" BOOLEAN NOT NULL DEFAULT true,
  "referenceCode" TEXT,
  "referenceBase" TEXT,
  "referenceDesc" TEXT,
  "referenceUnit" TEXT,
  CONSTRAINT "gestao_os_levantamento_itens_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_levantamento_itens_levantamentoId_idx" ON "gestao_os_levantamento_itens"("levantamentoId");
