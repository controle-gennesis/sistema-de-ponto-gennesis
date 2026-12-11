import type { PrismaClient } from '@prisma/client';

/** Trilha 1 da POC: tabelas novas (mesmo SQL das migrações t1_, idempotente). */

/** Abrangência do usuário (POC 1.8, req 06): mesmo SQL de 20261216100000_t1_abrangencia_unidade. */
const USER_SCOPES_SQL = "-- Abrangência do usuário na estrutura organizacional (POC 1.8, req 06).\nCREATE TABLE IF NOT EXISTS \"gestao_os_user_scopes\" (\n  \"id\" TEXT NOT NULL,\n  \"userId\" TEXT NOT NULL,\n  \"level\" TEXT NOT NULL,\n  \"targetId\" TEXT NOT NULL,\n  \"createdById\" TEXT,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_user_scopes_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_user_scopes_userId_level_targetId_key\" ON \"gestao_os_user_scopes\"(\"userId\", \"level\", \"targetId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_scopes_userId_idx\" ON \"gestao_os_user_scopes\"(\"userId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_scopes_level_targetId_idx\" ON \"gestao_os_user_scopes\"(\"level\", \"targetId\");\n";

/** Tipo de agente (POC 1.2, req 02): mesmo SQL de 20261217100000_t1_agentes_credenciada. */
const USER_AGENTS_SQL = "-- Tipo de agente do usuário (POC 1.2, req 02): Administração ou Credenciada. Sem registro = Gerenciadora.\nCREATE TABLE IF NOT EXISTS \"gestao_os_user_agents\" (\n  \"id\" TEXT NOT NULL,\n  \"userId\" TEXT NOT NULL,\n  \"agentType\" TEXT NOT NULL,\n  \"providerId\" TEXT,\n  \"isActive\" BOOLEAN NOT NULL DEFAULT true,\n  \"createdById\" TEXT,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_user_agents_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_user_agents_userId_key\" ON \"gestao_os_user_agents\"(\"userId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_agents_providerId_idx\" ON \"gestao_os_user_agents\"(\"providerId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_agents_agentType_idx\" ON \"gestao_os_user_agents\"(\"agentType\");\n";

/** Autorização de execução (POC 1.4, req 25): mesmo SQL de 20261218100000_t1_autorizacao_execucao. */
const AUTHORIZATIONS_SQL = "-- Autorização eletrônica de execução à credenciada (POC 1.4, req 25).\nCREATE TABLE IF NOT EXISTS \"gestao_os_authorizations\" (\n  \"id\" TEXT NOT NULL,\n  \"number\" INTEGER NOT NULL,\n  \"workOrderId\" TEXT NOT NULL,\n  \"workOrderNumber\" INTEGER,\n  \"providerId\" TEXT NOT NULL,\n  \"providerName\" TEXT NOT NULL,\n  \"providerDocument\" TEXT,\n  \"object\" TEXT NOT NULL,\n  \"location\" TEXT,\n  \"amount\" DECIMAL(15,2),\n  \"budgetId\" TEXT,\n  \"budgetNumber\" INTEGER,\n  \"deadlineAt\" TIMESTAMP(3),\n  \"notes\" TEXT,\n  \"status\" TEXT NOT NULL DEFAULT 'ACTIVE',\n  \"authorizedById\" TEXT NOT NULL,\n  \"authorizedByName\" TEXT,\n  \"authorizedByRole\" TEXT,\n  \"authorizedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"revokedById\" TEXT,\n  \"revokedByName\" TEXT,\n  \"revokedAt\" TIMESTAMP(3),\n  \"revokeReason\" TEXT,\n  \"firstViewedAt\" TIMESTAMP(3),\n  \"firstViewedByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_authorizations_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_authorizations_number_key\" ON \"gestao_os_authorizations\"(\"number\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_authorizations_workOrderId_idx\" ON \"gestao_os_authorizations\"(\"workOrderId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_authorizations_providerId_idx\" ON \"gestao_os_authorizations\"(\"providerId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_authorizations_status_idx\" ON \"gestao_os_authorizations\"(\"status\");\n";

export async function ensureTrilha1Schema(prisma: PrismaClient): Promise<void> {
  for (const sql of [USER_SCOPES_SQL, USER_AGENTS_SQL, AUTHORIZATIONS_SQL]) {
    try {
      const parts = sql
        .split('\n')
        .filter((line) => !line.startsWith('--'))
        .join('\n')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) await prisma.$executeRawUnsafe(`${part};`);
    } catch (error) {
      console.warn('[Schema] Falha ao garantir tabelas da Trilha 1:', error);
    }
  }
}
