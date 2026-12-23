import { PrismaClient } from '@prisma/client';

/** Garante a coluna dos campos de fornecedor editados no Conecta. */
export async function ensureSupplierSchema(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "manualFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`
  );
}
