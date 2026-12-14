-- Pedido de proposta à rede credenciada, respostas e comparação (POC 1.5, req 14, 15 e 17).
CREATE TABLE IF NOT EXISTS "gestao_os_proposal_requests" (
  "id" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "workOrderNumber" INTEGER,
  "budgetId" TEXT,
  "budgetNumber" INTEGER,
  "object" TEXT NOT NULL,
  "location" TEXT,
  "instructions" TEXT,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "items" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cancelledById" TEXT,
  "cancelledByName" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_proposal_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_proposal_requests_number_key" ON "gestao_os_proposal_requests"("number");
CREATE INDEX IF NOT EXISTS "gestao_os_proposal_requests_workOrderId_idx" ON "gestao_os_proposal_requests"("workOrderId");
CREATE TABLE IF NOT EXISTS "gestao_os_proposal_invites" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "providerName" TEXT NOT NULL,
  "providerDocument" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SENT',
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "viewedAt" TIMESTAMP(3),
  "viewedByName" TEXT,
  "answeredAt" TIMESTAMP(3),
  "answeredByName" TEXT,
  "items" JSONB,
  "total" DECIMAL(15,2),
  "executionDays" INTEGER,
  "validityDays" INTEGER,
  "notes" TEXT,
  "declineReason" TEXT,
  "attachments" JSONB,
  "reopenDueAt" TIMESTAMP(3),
  "history" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_proposal_invites_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_proposal_invites_requestId_providerId_key" ON "gestao_os_proposal_invites"("requestId", "providerId");
CREATE INDEX IF NOT EXISTS "gestao_os_proposal_invites_providerId_idx" ON "gestao_os_proposal_invites"("providerId");
