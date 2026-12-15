import type { PrismaClient } from '@prisma/client';

/** Bases de preço de referência (POC 2.3, req 16): mesmo SQL de 20261220100000_t2_referencias_preco, idempotente. */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "price_references" (
    "id" TEXT NOT NULL, "base" TEXT NOT NULL, "refMonth" TEXT NOT NULL, "uf" TEXT NOT NULL, "code" TEXT NOT NULL,
    "description" TEXT NOT NULL, "unit" TEXT, "price" DECIMAL(15,4) NOT NULL,
    CONSTRAINT "price_references_pkey" PRIMARY KEY ("id"))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "price_references_base_refMonth_uf_code_key" ON "price_references"("base", "refMonth", "uf", "code")`,
  `CREATE INDEX IF NOT EXISTS "price_references_base_uf_code_idx" ON "price_references"("base", "uf", "code")`,
  `CREATE TABLE IF NOT EXISTS "price_reference_imports" (
    "id" TEXT NOT NULL, "base" TEXT NOT NULL, "refMonth" TEXT NOT NULL, "uf" TEXT NOT NULL, "fileName" TEXT, "sheet" TEXT,
    "rowCount" INTEGER NOT NULL DEFAULT 0, "createdById" TEXT NOT NULL, "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "price_reference_imports_pkey" PRIMARY KEY ("id"))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "price_reference_imports_base_refMonth_uf_key" ON "price_reference_imports"("base", "refMonth", "uf")`,
  `ALTER TABLE IF EXISTS "gestao_os_budget_items" ADD COLUMN IF NOT EXISTS "referenceBase" TEXT`,
  `ALTER TABLE IF EXISTS "gestao_os_budget_items" ADD COLUMN IF NOT EXISTS "referenceMonth" TEXT`,
  `ALTER TABLE IF EXISTS "gestao_os_budget_items" ADD COLUMN IF NOT EXISTS "referenceUf" TEXT`,
  `ALTER TABLE IF EXISTS "gestao_os_budget_items" ADD COLUMN IF NOT EXISTS "referencePrice" DECIMAL(15,4)`
];

export async function ensureReferenciasPrecoSchema(prisma: PrismaClient): Promise<void> {
  try {
    for (const sql of STATEMENTS) await prisma.$executeRawUnsafe(sql);
  } catch (error) {
    console.warn('[Schema] Falha ao garantir as bases de preço de referência:', error);
  }
}
