import type { PrismaClient } from '@prisma/client';

/** Trilha 1 da POC: tabelas novas (mesmo SQL das migrações t1_, idempotente). */

/** Abrangência do usuário (POC 1.8, req 06): mesmo SQL de 20261216100000_t1_abrangencia_unidade. */
const USER_SCOPES_SQL = "-- Abrangência do usuário na estrutura organizacional (POC 1.8, req 06).\nCREATE TABLE IF NOT EXISTS \"gestao_os_user_scopes\" (\n  \"id\" TEXT NOT NULL,\n  \"userId\" TEXT NOT NULL,\n  \"level\" TEXT NOT NULL,\n  \"targetId\" TEXT NOT NULL,\n  \"createdById\" TEXT,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_user_scopes_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_user_scopes_userId_level_targetId_key\" ON \"gestao_os_user_scopes\"(\"userId\", \"level\", \"targetId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_scopes_userId_idx\" ON \"gestao_os_user_scopes\"(\"userId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_scopes_level_targetId_idx\" ON \"gestao_os_user_scopes\"(\"level\", \"targetId\");\n";

/** Tipo de agente (POC 1.2, req 02): mesmo SQL de 20261217100000_t1_agentes_credenciada. */
const USER_AGENTS_SQL = "-- Tipo de agente do usuário (POC 1.2, req 02): Administração ou Credenciada. Sem registro = Gerenciadora.\nCREATE TABLE IF NOT EXISTS \"gestao_os_user_agents\" (\n  \"id\" TEXT NOT NULL,\n  \"userId\" TEXT NOT NULL,\n  \"agentType\" TEXT NOT NULL,\n  \"providerId\" TEXT,\n  \"isActive\" BOOLEAN NOT NULL DEFAULT true,\n  \"createdById\" TEXT,\n  \"createdByName\" TEXT,\n  \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  CONSTRAINT \"gestao_os_user_agents_pkey\" PRIMARY KEY (\"id\")\n);\nCREATE UNIQUE INDEX IF NOT EXISTS \"gestao_os_user_agents_userId_key\" ON \"gestao_os_user_agents\"(\"userId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_agents_providerId_idx\" ON \"gestao_os_user_agents\"(\"providerId\");\nCREATE INDEX IF NOT EXISTS \"gestao_os_user_agents_agentType_idx\" ON \"gestao_os_user_agents\"(\"agentType\");\n";

export async function ensureTrilha1Schema(prisma: PrismaClient): Promise<void> {
  for (const sql of [USER_SCOPES_SQL, USER_AGENTS_SQL]) {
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
