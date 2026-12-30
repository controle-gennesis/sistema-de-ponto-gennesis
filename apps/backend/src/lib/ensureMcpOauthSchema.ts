import type { PrismaClient } from '@prisma/client';

/** Tabela de uso único do conector MCP (mesmo SQL da migration 20261230100000). */
export async function ensureMcpOauthSchema(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "mcp_oauth_uso" (
      "hash" TEXT NOT NULL,
      "tipo" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "dados" TEXT NOT NULL,
      "expiraEm" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "mcp_oauth_uso_pkey" PRIMARY KEY ("hash")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "mcp_oauth_uso_expiraEm_idx" ON "mcp_oauth_uso"("expiraEm")`,
  );
}
