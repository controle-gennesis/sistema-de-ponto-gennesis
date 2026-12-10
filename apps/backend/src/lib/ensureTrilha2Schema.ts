import type { PrismaClient } from '@prisma/client';

/** Trilha 2 da POC: tabelas e colunas novas (mesmo SQL das migrações t2_, idempotente). */
const CONTRACT_COMMITMENTS_SQL = "-- Situação do contrato, empenhos e movimentações (POC 2.1, req 09/10).\nALTER TABLE IF EXISTS \"contracts\" ADD COLUMN IF NOT EXISTS \"status\" TEXT NOT NULL DEFAULT 'VIGENTE';\nALTER TABLE IF EXISTS \"contracts\" ADD COLUMN IF NOT EXISTS \"statusLog\" JSONB;\nALTER TABLE IF EXISTS \"gestao_os_work_orders\" ADD COLUMN IF NOT EXISTS \"commitmentId\" TEXT;\n\nCREATE TABLE IF NOT EXISTS \"contract_commitments\" (\n  \"id\" TEXT NOT NULL,\n  \"contractId\" TEXT NOT NULL,\n  \"number\" TEXT NOT NULL,\n  \"issueDate\" DATE NOT NULL,\n  \"originalValue\" DECIMAL(15,2) NOT NULL,\n  \"description\" TEXT,\n  \"createdById\" TEXT NOT NULL,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"contract_commitments_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"contract_commitments_contractId_number_key\" ON \"contract_commitments\"(\"contractId\", \"number\");\nCREATE INDEX IF NOT EXISTS \"contract_commitments_contractId_idx\" ON \"contract_commitments\"(\"contractId\");\n\nCREATE TABLE IF NOT EXISTS \"contract_commitment_movements\" (\n  \"id\" TEXT NOT NULL,\n  \"commitmentId\" TEXT NOT NULL,\n  \"kind\" TEXT NOT NULL,\n  \"amount\" DECIMAL(15,2) NOT NULL,\n  \"reason\" TEXT,\n  \"sourceType\" TEXT,\n  \"sourceId\" TEXT,\n  \"sourceLabel\" TEXT,\n  \"workOrderId\" TEXT,\n  \"byId\" TEXT NOT NULL,\n  \"byName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"contract_commitment_movements_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE INDEX IF NOT EXISTS \"contract_commitment_movements_commitmentId_idx\" ON \"contract_commitment_movements\"(\"commitmentId\");\nCREATE INDEX IF NOT EXISTS \"contract_commitment_movements_workOrderId_idx\" ON \"contract_commitment_movements\"(\"workOrderId\");\nDO $$ BEGIN\n  ALTER TABLE \"contract_commitment_movements\" ADD CONSTRAINT \"contract_commitment_movements_commitmentId_fkey\"\n    FOREIGN KEY (\"commitmentId\") REFERENCES \"contract_commitments\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\nEXCEPTION WHEN duplicate_object THEN NULL; END $$;\n";

export async function ensureTrilha2Schema(prisma: PrismaClient): Promise<void> {
  try {
    // Executa comando a comando (o bloco DO $$ fica inteiro).
    const parts = CONTRACT_COMMITMENTS_SQL.split('\n')
      .filter((line) => !line.startsWith('--'))
      .join('\n')
      .split(/;\n(?=(?:ALTER|CREATE|DO) )/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      await prisma.$executeRawUnsafe(part.endsWith(';') ? part : `${part};`);
    }
  } catch (error) {
    console.warn('[Schema] Falha ao garantir tabelas da Trilha 2 (empenhos):', error);
  }
}
