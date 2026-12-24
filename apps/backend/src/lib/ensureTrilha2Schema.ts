import type { PrismaClient } from '@prisma/client';
import { ensureReferenciasPrecoSchema } from './ensureReferenciasPrecoSchema';

/** Trilha 2 da POC: tabelas e colunas novas (mesmo SQL das migrações t2_, idempotente). */
const CONTRACT_COMMITMENTS_SQL = "-- Situação do contrato, empenhos e movimentações (POC 2.1, req 09/10).\nALTER TABLE IF EXISTS \"contracts\" ADD COLUMN IF NOT EXISTS \"status\" TEXT NOT NULL DEFAULT 'VIGENTE';\nALTER TABLE IF EXISTS \"contracts\" ADD COLUMN IF NOT EXISTS \"statusLog\" JSONB;\nALTER TABLE IF EXISTS \"gestao_os_work_orders\" ADD COLUMN IF NOT EXISTS \"commitmentId\" TEXT;\n\nCREATE TABLE IF NOT EXISTS \"contract_commitments\" (\n  \"id\" TEXT NOT NULL,\n  \"contractId\" TEXT NOT NULL,\n  \"number\" TEXT NOT NULL,\n  \"issueDate\" DATE NOT NULL,\n  \"originalValue\" DECIMAL(15,2) NOT NULL,\n  \"description\" TEXT,\n  \"createdById\" TEXT NOT NULL,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"contract_commitments_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"contract_commitments_contractId_number_key\" ON \"contract_commitments\"(\"contractId\", \"number\");\nCREATE INDEX IF NOT EXISTS \"contract_commitments_contractId_idx\" ON \"contract_commitments\"(\"contractId\");\n\nCREATE TABLE IF NOT EXISTS \"contract_commitment_movements\" (\n  \"id\" TEXT NOT NULL,\n  \"commitmentId\" TEXT NOT NULL,\n  \"kind\" TEXT NOT NULL,\n  \"amount\" DECIMAL(15,2) NOT NULL,\n  \"reason\" TEXT,\n  \"sourceType\" TEXT,\n  \"sourceId\" TEXT,\n  \"sourceLabel\" TEXT,\n  \"workOrderId\" TEXT,\n  \"byId\" TEXT NOT NULL,\n  \"byName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"contract_commitment_movements_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE INDEX IF NOT EXISTS \"contract_commitment_movements_commitmentId_idx\" ON \"contract_commitment_movements\"(\"commitmentId\");\nCREATE INDEX IF NOT EXISTS \"contract_commitment_movements_workOrderId_idx\" ON \"contract_commitment_movements\"(\"workOrderId\");\nDO $$ BEGIN\n  ALTER TABLE \"contract_commitment_movements\" ADD CONSTRAINT \"contract_commitment_movements_commitmentId_fkey\"\n    FOREIGN KEY (\"commitmentId\") REFERENCES \"contract_commitments\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;\n";

/** Orçamento da OS (POC 2.2, req 13 e 18): mesmo SQL de 20261214110000_t2_orcamento_os. */
const GESTAO_OS_BUDGETS_SQL = "-- Orçamento da OS com validação técnica e aprovação (POC 2.2, req 13 e 18).\nCREATE TABLE IF NOT EXISTS \"gestao_os_budgets\" (\n  \"id\" TEXT NOT NULL,\n  \"number\" INTEGER NOT NULL,\n  \"workOrderId\" TEXT NOT NULL,\n  \"status\" TEXT NOT NULL DEFAULT 'DRAFT',\n  \"scope\" TEXT,\n  \"total\" DECIMAL(15,2) NOT NULL DEFAULT 0,\n  \"buildingId\" TEXT,\n  \"buildingName\" TEXT,\n  \"costCenterId\" TEXT,\n  \"unitLabel\" TEXT,\n  \"contractId\" TEXT,\n  \"commitmentId\" TEXT,\n  \"attachments\" JSONB,\n  \"createdById\" TEXT NOT NULL,\n  \"createdByName\" TEXT,\n  \"validatedById\" TEXT,\n  \"validatedByName\" TEXT,\n  \"validatedAt\" TIMESTAMP(3),\n  \"approvedById\" TEXT,\n  \"approvedByName\" TEXT,\n  \"approvedAt\" TIMESTAMP(3),\n  \"scheduleGeneratedAt\" TIMESTAMP(3),\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_budgets_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_budgets_number_key\" ON \"gestao_os_budgets\"(\"number\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_budgets_workOrderId_idx\" ON \"gestao_os_budgets\"(\"workOrderId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_budgets_status_idx\" ON \"gestao_os_budgets\"(\"status\");\n\nCREATE TABLE IF NOT EXISTS \"gestao_os_budget_items\" (\n  \"id\" TEXT NOT NULL,\n  \"budgetId\" TEXT NOT NULL,\n  \"position\" INTEGER NOT NULL,\n  \"kind\" TEXT NOT NULL,\n  \"description\" TEXT NOT NULL,\n  \"unit\" TEXT NOT NULL,\n  \"quantity\" DECIMAL(15,4) NOT NULL,\n  \"unitPrice\" DECIMAL(15,4) NOT NULL,\n  \"total\" DECIMAL(15,2) NOT NULL,\n  \"referenceCode\" TEXT,\n  CONSTRAINT \"gestao_os_budget_items_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE INDEX IF NOT EXISTS \"gestao_os_budget_items_budgetId_idx\" ON \"gestao_os_budget_items\"(\"budgetId\");\nDO $$ BEGIN\n  ALTER TABLE \"gestao_os_budget_items\" ADD CONSTRAINT \"gestao_os_budget_items_budgetId_fkey\"\n    FOREIGN KEY (\"budgetId\") REFERENCES \"gestao_os_budgets\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;\n\nCREATE TABLE IF NOT EXISTS \"gestao_os_budget_events\" (\n  \"id\" TEXT NOT NULL,\n  \"budgetId\" TEXT NOT NULL,\n  \"action\" TEXT NOT NULL,\n  \"fromStatus\" TEXT,\n  \"toStatus\" TEXT,\n  \"reason\" TEXT,\n  \"detail\" TEXT,\n  \"byId\" TEXT NOT NULL,\n  \"byName\" TEXT,\n  \"byCpf\" TEXT,\n  \"byRegistration\" TEXT,\n  \"byRole\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_budget_events_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE INDEX IF NOT EXISTS \"gestao_os_budget_events_budgetId_idx\" ON \"gestao_os_budget_events\"(\"budgetId\");\nDO $$ BEGIN\n  ALTER TABLE \"gestao_os_budget_events\" ADD CONSTRAINT \"gestao_os_budget_events_budgetId_fkey\"\n    FOREIGN KEY (\"budgetId\") REFERENCES \"gestao_os_budgets\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;\n";

/** Alçadas de aprovação (POC 2.4, req 07): mesmo SQL de 20261214120000_t2_alcadas_aprovacao. */
const APPROVAL_LIMITS_SQL = "-- Alçadas de aprovação por usuário ou cargo (POC 2.4, req 07).\nCREATE TABLE IF NOT EXISTS \"gestao_os_approval_limits\" (\n  \"id\" TEXT NOT NULL,\n  \"scope\" TEXT NOT NULL,\n  \"userId\" TEXT,\n  \"position\" TEXT,\n  \"maxAmount\" DECIMAL(15,2),\n  \"updatedById\" TEXT,\n  \"updatedByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_approval_limits_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_approval_limits_scope_userId_key\" ON \"gestao_os_approval_limits\"(\"scope\", \"userId\");\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_approval_limits_scope_position_key\" ON \"gestao_os_approval_limits\"(\"scope\", \"position\");\n";

/** Perfis de acesso (POC 2.8, req 05): tabelas de 20261215100000_t2_perfis_acesso (os exemplos ficam só na migração). */
const ACCESS_PROFILES_SQL = "-- Perfis de acesso (POC 2.8, req 05).\nCREATE TABLE IF NOT EXISTS \"access_profiles\" (\n  \"id\" TEXT NOT NULL,\n  \"name\" TEXT NOT NULL,\n  \"description\" TEXT,\n  \"payload\" JSONB,\n  \"isExample\" BOOLEAN NOT NULL DEFAULT false,\n  \"createdById\" TEXT,\n  \"updatedById\" TEXT,\n  \"updatedByName\" TEXT,\n  \"appliedAt\" TIMESTAMP(3),\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"access_profiles_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"access_profiles_name_key\" ON \"access_profiles\"(\"name\");\n\nCREATE TABLE IF NOT EXISTS \"access_profile_members\" (\n  \"id\" TEXT NOT NULL,\n  \"profileId\" TEXT NOT NULL,\n  \"userId\" TEXT NOT NULL,\n  \"customized\" BOOLEAN NOT NULL DEFAULT false,\n  \"linkedById\" TEXT,\n  \"linkedByName\" TEXT,\n  \"linkedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"access_profile_members_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"access_profile_members_userId_key\" ON \"access_profile_members\"(\"userId\");\nCREATE INDEX IF NOT EXISTS \"access_profile_members_profileId_idx\" ON \"access_profile_members\"(\"profileId\");\nDO $$ BEGIN\n  ALTER TABLE \"access_profile_members\" ADD CONSTRAINT \"access_profile_members_profileId_fkey\"\n    FOREIGN KEY (\"profileId\") REFERENCES \"access_profiles\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;\n\nALTER TABLE \"gestao_os_approval_limits\" ADD COLUMN IF NOT EXISTS \"profileId\" TEXT;\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_approval_limits_scope_profileId_key\" ON \"gestao_os_approval_limits\"(\"scope\", \"profileId\");\n";

/** Medições do contrato lançadas à mão: mesmo SQL de 20261229100000_t2_contract_measurements. */
const CONTRACT_MEASUREMENTS_SQL = `-- Medições do contrato (boletins de medição lançados à mão). Idempotente.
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
`;

export async function ensureTrilha2Schema(prisma: PrismaClient): Promise<void> {
  for (const sql of [CONTRACT_COMMITMENTS_SQL, GESTAO_OS_BUDGETS_SQL, APPROVAL_LIMITS_SQL, ACCESS_PROFILES_SQL, CONTRACT_MEASUREMENTS_SQL]) {
    await runIdempotentSql(prisma, sql);
  }
  await ensureReferenciasPrecoSchema(prisma);
}

async function runIdempotentSql(prisma: PrismaClient, sql: string): Promise<void> {
  try {
    // Executa comando a comando (o bloco DO $ fica inteiro; linhas em branco entre comandos são aceitas).
    const parts = sql.split('\n')
      .filter((line) => !line.startsWith('--'))
      .join('\n')
      .split(/;\s*\n\s*(?=(?:ALTER|CREATE|DO|INSERT) )/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      await prisma.$executeRawUnsafe(part.endsWith(';') ? part : `${part};`);
    }
  } catch (error) {
    console.warn('[Schema] Falha ao garantir tabelas da Trilha 2:', error);
  }
}
