-- Situação do contrato, empenhos e movimentações (POC 2.1, req 09/10).
ALTER TABLE IF EXISTS "contracts" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'VIGENTE';
ALTER TABLE IF EXISTS "contracts" ADD COLUMN IF NOT EXISTS "statusLog" JSONB;
ALTER TABLE IF EXISTS "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "commitmentId" TEXT;

CREATE TABLE IF NOT EXISTS "contract_commitments" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "issueDate" DATE NOT NULL,
  "originalValue" DECIMAL(15,2) NOT NULL,
  "description" TEXT,
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contract_commitments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "contract_commitments_contractId_number_key" ON "contract_commitments"("contractId", "number");
CREATE INDEX IF NOT EXISTS "contract_commitments_contractId_idx" ON "contract_commitments"("contractId");

CREATE TABLE IF NOT EXISTS "contract_commitment_movements" (
  "id" TEXT NOT NULL,
  "commitmentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" DECIMAL(15,2) NOT NULL,
  "reason" TEXT,
  "sourceType" TEXT,
  "sourceId" TEXT,
  "sourceLabel" TEXT,
  "workOrderId" TEXT,
  "byId" TEXT NOT NULL,
  "byName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contract_commitment_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "contract_commitment_movements_commitmentId_idx" ON "contract_commitment_movements"("commitmentId");
CREATE INDEX IF NOT EXISTS "contract_commitment_movements_workOrderId_idx" ON "contract_commitment_movements"("workOrderId");
DO $$ BEGIN
  ALTER TABLE "contract_commitment_movements" ADD CONSTRAINT "contract_commitment_movements_commitmentId_fkey"
    FOREIGN KEY ("commitmentId") REFERENCES "contract_commitments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
