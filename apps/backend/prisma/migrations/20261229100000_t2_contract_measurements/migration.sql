-- Medições do contrato (boletins de medição lançados à mão). Idempotente.
CREATE TABLE IF NOT EXISTS "contract_measurements" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "groupName" TEXT NOT NULL DEFAULT '',
  "code" TEXT NOT NULL,
  "invoiceNumbers" TEXT,
  "value" DECIMAL(15,2) NOT NULL DEFAULT 0,
  "invoiceIssueDate" DATE,
  "periodStart" DATE,
  "periodEnd" DATE,
  "status" TEXT NOT NULL DEFAULT 'EM_ANALISE',
  "receivedValue" DECIMAL(15,2),
  "notes" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contract_measurements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "contract_measurements_contractId_idx" ON "contract_measurements"("contractId");

-- Medições que vêm sozinhas dos boletins do orçamento (origem ORCAMENTO) ou lançadas à mão (MANUAL).
ALTER TABLE "contract_measurements" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'MANUAL';
ALTER TABLE "contract_measurements" ADD COLUMN IF NOT EXISTS "sourceOrcamentoId" TEXT;
ALTER TABLE "contract_measurements" ADD COLUMN IF NOT EXISTS "sourceBoletimId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "contract_measurements_source_key" ON "contract_measurements"("contractId", "sourceOrcamentoId", "sourceBoletimId") WHERE "sourceOrcamentoId" IS NOT NULL;
