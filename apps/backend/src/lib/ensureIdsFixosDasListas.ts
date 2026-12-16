import type { PrismaClient } from '@prisma/client';

/**
 * ID fixo das listas (coluna "displayNumber"): gravado na criação e nunca reaproveitado.
 * Mesmo SQL da migração 20261222100000_ids_fixos_das_listas; pode rodar de novo sem efeito.
 */
const TABELAS_COM_ID_FIXO = [
  "controle_anuidades",
  "controle_pagamentos_art",
  "espelho_nf_tax_codes",
  "espelho_nf_bank_accounts",
  "espelho_nf_service_providers",
  "espelho_nf_service_takers",
  "obras",
  "budget_natures",
  "payment_conditions",
  "gestao_os_teams",
  "gestao_os_service_categories",
  "gestao_os_maintenance_plans",
  "gestao_os_buildings",
  "gestao_os_sectors",
  "gestao_os_places",
  "gestao_os_assets",
  "gestao_os_equipments",
  "training_courses",
  "empreiteiros",
  "gestao_os_equipment_groups",
  "gestao_os_equipment_subgroups",
  "responsaveis_tecnicos",
  "contracts",
  "caixinha_purchases"
] as const;

export async function ensureIdsFixosDasListas(prisma: PrismaClient): Promise<void> {
  for (const tabela of TABELAS_COM_ID_FIXO) {
    const seq = `${tabela}_displayNumber_seq`;
    await prisma.$executeRawUnsafe(`ALTER TABLE "${tabela}" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER`);
    await prisma.$executeRawUnsafe(`CREATE SEQUENCE IF NOT EXISTS "${seq}"`);
    await prisma.$executeRawUnsafe(
      `UPDATE "${tabela}" t SET "displayNumber" = n.rn + n.base FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn, (SELECT COALESCE(MAX("displayNumber"), 0) FROM "${tabela}") AS base FROM "${tabela}" WHERE "displayNumber" IS NULL) n WHERE t."id" = n."id"`
    );
    await prisma.$executeRawUnsafe(
      `SELECT setval('"${seq}"', GREATEST((SELECT COALESCE(MAX("displayNumber"), 0) + 1 FROM "${tabela}"), (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM "${seq}")), false)`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "${tabela}" ALTER COLUMN "displayNumber" SET DEFAULT nextval('"${seq}"')`
    );
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "${tabela}_displayNumber_key" ON "${tabela}"("displayNumber")`
    );
  }
}
