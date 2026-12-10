-- Orçamento da OS com validação técnica e aprovação (POC 2.2, req 13 e 18).
CREATE TABLE IF NOT EXISTS "gestao_os_budgets" (
  "id" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "scope" TEXT,
  "total" DECIMAL(15,2) NOT NULL DEFAULT 0,
  "buildingId" TEXT,
  "buildingName" TEXT,
  "costCenterId" TEXT,
  "unitLabel" TEXT,
  "contractId" TEXT,
  "commitmentId" TEXT,
  "attachments" JSONB,
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT,
  "validatedById" TEXT,
  "validatedByName" TEXT,
  "validatedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "approvedAt" TIMESTAMP(3),
  "scheduleGeneratedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_budgets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_budgets_number_key" ON "gestao_os_budgets"("number");
CREATE INDEX IF NOT EXISTS "gestao_os_budgets_workOrderId_idx" ON "gestao_os_budgets"("workOrderId");
CREATE INDEX IF NOT EXISTS "gestao_os_budgets_status_idx" ON "gestao_os_budgets"("status");

CREATE TABLE IF NOT EXISTS "gestao_os_budget_items" (
  "id" TEXT NOT NULL,
  "budgetId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" DECIMAL(15,4) NOT NULL,
  "unitPrice" DECIMAL(15,4) NOT NULL,
  "total" DECIMAL(15,2) NOT NULL,
  "referenceCode" TEXT,
  CONSTRAINT "gestao_os_budget_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_budget_items_budgetId_idx" ON "gestao_os_budget_items"("budgetId");
DO $$ BEGIN
  ALTER TABLE "gestao_os_budget_items" ADD CONSTRAINT "gestao_os_budget_items_budgetId_fkey"
    FOREIGN KEY ("budgetId") REFERENCES "gestao_os_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "gestao_os_budget_events" (
  "id" TEXT NOT NULL,
  "budgetId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "reason" TEXT,
  "detail" TEXT,
  "byId" TEXT NOT NULL,
  "byName" TEXT,
  "byCpf" TEXT,
  "byRegistration" TEXT,
  "byRole" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_budget_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "gestao_os_budget_events_budgetId_idx" ON "gestao_os_budget_events"("budgetId");
DO $$ BEGIN
  ALTER TABLE "gestao_os_budget_events" ADD CONSTRAINT "gestao_os_budget_events_budgetId_fkey"
    FOREIGN KEY ("budgetId") REFERENCES "gestao_os_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
