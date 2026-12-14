import type { PrismaClient } from '@prisma/client';

/** Número sequencial da OS (coluna ID). Mesmo SQL da migração 20261218100000_pleito_display_number. */
export async function ensurePleitoNumeroSchema(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER`);
  // Numera as OS que já existem (só na primeira vez, quando nenhuma tem número ainda).
  await prisma.$executeRawUnsafe(`
    UPDATE "pleitos" p
    SET "displayNumber" = n.rn
    FROM (
      SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn
      FROM "pleitos"
    ) n
    WHERE p."id" = n."id" AND p."displayNumber" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "pleitos" x WHERE x."displayNumber" IS NOT NULL)
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "pleitos_displayNumber_key" ON "pleitos"("displayNumber")`
  );
}
