import type { PrismaClient } from '@prisma/client';
import { ensureMcpOauthSchema } from './ensureMcpOauthSchema';
import { ensureGestaoOsSchema } from './ensureGestaoOsSchema';
import { ensureSupportTicketsSchema } from './ensureSupportTicketsSchema';
import { ensureToolRentalRequestsSchema } from './ensureToolRentalRequestsSchema';
import { ensureCaixinhaAccountsTable } from './ensureCaixinhaAccounts';
import { ensureTrilha2Schema } from './ensureTrilha2Schema';
import { ensureTrilha1Schema } from './ensureTrilha1Schema';
import { ensurePleitoNumeroSchema } from './ensurePleitoNumeroSchema';
import { ensureIdsFixosDasListas } from './ensureIdsFixosDasListas';
import { ensureFluigDatasetMirrorSchema, ensureFluigRequestLogTable } from './ensureFluigDatasetMirrorSchema';
import { resolveOrcafascioClientIdForContractName } from './orcafascioClients';
import { ensureControladoriaTvPinTable } from './controladoriaTvPin';

async function columnExists(
  prisma: PrismaClient,
  tableName: string,
  columnName: string
): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*)::bigint AS c
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = ${tableName}
      AND column_name = ${columnName}
  `;
  return (rows[0]?.c ?? BigInt(0)) > BigInt(0);
}

async function tableExists(prisma: PrismaClient, tableName: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ c: bigint }[]>`
    SELECT COUNT(*)::bigint AS c
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ${tableName}
  `;
  return (rows[0]?.c ?? BigInt(0)) > BigInt(0);
}

async function ensureUserProfileSetupColumn(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'users', 'profileSetupCompletedAt')) return;
  console.warn('[Schema] Coluna users.profileSetupCompletedAt ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "profileSetupCompletedAt" TIMESTAMP(3);
  `);
}

async function ensureEmployeePhoneColumn(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'employees', 'phone')) return;
  console.warn('[Schema] Coluna employees.phone ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "phone" TEXT;
  `);
}

async function ensureVehicleReservationSourceWhatsAppPhone(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'vehicle_reservations'))) return;
  if (await columnExists(prisma, 'vehicle_reservations', 'sourceWhatsAppPhone')) return;
  console.warn('[Schema] Coluna vehicle_reservations.sourceWhatsAppPhone ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "vehicle_reservations" ADD COLUMN IF NOT EXISTS "sourceWhatsAppPhone" TEXT;
  `);
}

async function ensureVehicleReservationBaixaCheckRemindedAt(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'vehicle_reservations'))) return;
  if (await columnExists(prisma, 'vehicle_reservations', 'baixaCheckRemindedAt')) return;
  console.warn('[Schema] Coluna vehicle_reservations.baixaCheckRemindedAt ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "vehicle_reservations" ADD COLUMN IF NOT EXISTS "baixaCheckRemindedAt" TIMESTAMP(3);
  `);
}

async function ensurePleitoBudgetAdditives(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'budgetAdditives')) return;
  console.warn('[Schema] Coluna pleitos.budgetAdditives ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetAdditives" JSONB;
  `);
}

async function ensurePleitoBudgetComplement(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'budgetComplement')) return;
  console.warn('[Schema] Coluna pleitos.budgetComplement ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetComplement" DECIMAL(15,2);
  `);
}

/** Endereço do aviso de ligação do iPhone (VoIP push). */
async function ensurePushVoipTokens(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "push_voip_tokens" (
      "token" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "push_voip_tokens_pkey" PRIMARY KEY ("token")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "push_voip_tokens_userId_idx" ON "push_voip_tokens"("userId")`,
  );
}

/** Caixa de entrada de orçamentos enviados por sistemas externos. */
async function ensureOrcamentoCaixaEntrada(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "orcamento_caixa_entrada" (
      "id" TEXT NOT NULL,
      "nome" TEXT NOT NULL,
      "fileName" TEXT NOT NULL,
      "mimeType" TEXT,
      "tamanho" INTEGER NOT NULL DEFAULT 0,
      "conteudo" BYTEA NOT NULL,
      "origem" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "tratadoEm" TIMESTAMP(3),
      "tratadoPor" TEXT,
      "situacao" TEXT NOT NULL DEFAULT 'PENDENTE',
      CONSTRAINT "orcamento_caixa_entrada_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "orcamento_caixa_entrada_situacao_createdAt_idx" ON "orcamento_caixa_entrada"("situacao", "createdAt")`,
  );
}

/** Tipo de solicitação "Material de limpeza" (Administração). */
async function ensureDpRequestMaterialLimpeza(prisma: PrismaClient): Promise<void> {
  const rows = (await prisma.$queryRawUnsafe(
    `SELECT 1 AS ok FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'DpRequestType' AND e.enumlabel = 'ADM_MATERIAL_LIMPEZA' LIMIT 1`,
  )) as unknown[];
  if (rows.length) return;
  console.warn('[Schema] Valor ADM_MATERIAL_LIMPEZA ausente em DpRequestType — adicionando.');
  await prisma.$executeRawUnsafe(`ALTER TYPE "DpRequestType" ADD VALUE IF NOT EXISTS 'ADM_MATERIAL_LIMPEZA'`);
}

async function ensurePleitoRevisoesExtras(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'budgetRevisionsExtra')) return;
  console.warn('[Schema] Coluna pleitos.budgetRevisionsExtra ausente — adicionando.');
  await prisma.$executeRawUnsafe(`ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetRevisionsExtra" JSONB;`);
}

async function ensurePleitoObra(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'obra')) return;
  console.warn('[Schema] Coluna pleitos.obra ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "obra" TEXT;
  `);
}

async function ensurePleitoBudgetValueConfirmed(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'budgetValueConfirmed')) return;
  console.warn('[Schema] Coluna pleitos.budgetValueConfirmed ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "budgetValueConfirmed" BOOLEAN NOT NULL DEFAULT false;
  `);
}

async function ensurePleitoOsTemporaria(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'osTemporaria')) return;
  console.warn('[Schema] Coluna pleitos.osTemporaria ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "osTemporaria" BOOLEAN NOT NULL DEFAULT false;
  `);
}

async function ensureQuoteMapDrafts(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'quote_map_drafts')) return;
  console.warn('[Schema] Tabela quote_map_drafts ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "quote_map_drafts" (
      "id" TEXT NOT NULL,
      "materialRequestId" TEXT NOT NULL,
      "data" JSONB NOT NULL,
      "updatedById" TEXT NOT NULL,
      "updatedByName" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "quote_map_drafts_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "quote_map_drafts_materialRequestId_key" ON "quote_map_drafts"("materialRequestId");
  `);
}

async function ensureMaterialRequestCorrectionLogs(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'material_request_correction_logs')) return;
  console.warn('[Schema] Tabela material_request_correction_logs ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "material_request_correction_logs" (
      "id" TEXT NOT NULL,
      "materialRequestId" TEXT NOT NULL,
      "materialId" TEXT,
      "previousMaterialId" TEXT,
      "userId" TEXT NOT NULL,
      "userName" TEXT,
      "changes" JSONB NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "material_request_correction_logs_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "material_request_correction_logs_materialRequestId_idx" ON "material_request_correction_logs"("materialRequestId");
  `);
}

/** Condição importada do TOTVS (só estas aparecem na OC TOTVS). Na criação, marca as já importadas (código numérico = CODCPG). */
async function ensurePaymentConditionFromTotvs(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'payment_conditions'))) return;
  if (await columnExists(prisma, 'payment_conditions', 'fromTotvs')) return;
  console.warn('[Schema] Coluna payment_conditions.fromTotvs ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "payment_conditions" ADD COLUMN IF NOT EXISTS "fromTotvs" BOOLEAN NOT NULL DEFAULT false;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "payment_conditions" SET "fromTotvs" = true WHERE "code" ~ '^[0-9]+$';
  `);
}

/** Observação da engenharia no pedido de material da FD (detalhes da RM e Histórico da OC no mapa). */
async function ensureMaterialRequestObservacaoSolicitante(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'material_requests'))) return;
  if (await columnExists(prisma, 'material_requests', 'observacaoSolicitante')) return;
  console.warn('[Schema] Coluna material_requests.observacaoSolicitante ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "material_requests" ADD COLUMN IF NOT EXISTS "observacaoSolicitante" TEXT;
  `);
}

/** Catálogo de naturezas de Gastos Operacionais (antes num arquivo JSON que se perdia a cada deploy). */
async function ensureGastosOperacionaisNaturezasConfig(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'gastos_operacionais_naturezas_config')) return;
  console.warn('[Schema] Tabela gastos_operacionais_naturezas_config ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gastos_operacionais_naturezas_config" (
      "id" TEXT NOT NULL,
      "data" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "gastos_operacionais_naturezas_config_pkey" PRIMARY KEY ("id")
    );
  `);
}

/** Agenda de Pagamentos (Controladoria): cópia da última leitura da consulta CONTASAPAGAR (somente consulta). */
async function ensureMetricasAgendaPagamentosSnapshot(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'metricas_agenda_pagamentos_snapshot')) return;
  console.warn('[Schema] Tabela metricas_agenda_pagamentos_snapshot ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "metricas_agenda_pagamentos_snapshot" (
      "id" TEXT NOT NULL,
      "fetchedAt" TIMESTAMP(3),
      "trigger" TEXT,
      "fetchedByName" TEXT,
      "rows" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "rowCount" INTEGER NOT NULL DEFAULT 0,
      "lastError" TEXT,
      "lastErrorAt" TIMESTAMP(3),
      CONSTRAINT "metricas_agenda_pagamentos_snapshot_pkey" PRIMARY KEY ("id")
    );
  `);
}

/** Prévia da Folha (Métricas): cópia da última leitura da consulta FOLPAG (somente consulta). */
async function ensureMetricasPreviaFolhaSnapshot(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'metricas_previa_folha_snapshot')) return;
  console.warn('[Schema] Tabela metricas_previa_folha_snapshot ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "metricas_previa_folha_snapshot" (
      "id" TEXT NOT NULL,
      "fetchedAt" TIMESTAMP(3),
      "trigger" TEXT,
      "fetchedByName" TEXT,
      "rows" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "rowCount" INTEGER NOT NULL DEFAULT 0,
      "lastError" TEXT,
      "lastErrorAt" TIMESTAMP(3),
      CONSTRAINT "metricas_previa_folha_snapshot_pkey" PRIMARY KEY ("id")
    );
  `);
}

async function ensureMaterialRequestItemCorrectionReviews(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'material_request_item_correction_reviews')) return;
  console.warn('[Schema] Tabela material_request_item_correction_reviews ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "material_request_item_correction_reviews" (
      "materialRequestItemId" TEXT NOT NULL,
      "materialRequestId" TEXT NOT NULL,
      "submittedById" TEXT NOT NULL,
      "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "material_request_item_correction_reviews_pkey" PRIMARY KEY ("materialRequestItemId")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "material_request_item_correction_reviews_materialRequestId_idx" ON "material_request_item_correction_reviews"("materialRequestId");
  `);
}

async function ensurePleitoOsTemporariasAnteriores(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'pleitos', 'osTemporariasAnteriores')) return;
  console.warn('[Schema] Coluna pleitos.osTemporariasAnteriores ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pleitos" ADD COLUMN IF NOT EXISTS "osTemporariasAnteriores" JSONB;
  `);
}

async function ensureContractOrcafascioClientId(prisma: PrismaClient): Promise<void> {
  if (!(await columnExists(prisma, 'contracts', 'orcafascioClientId'))) {
    console.warn('[Schema] Coluna contracts.orcafascioClientId ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "orcafascioClientId" TEXT;
    `);
  }

  const pending = await prisma.contract.findMany({
    where: { OR: [{ orcafascioClientId: null }, { orcafascioClientId: '' }] },
    select: { id: true, name: true, number: true },
  });
  let filled = 0;
  for (const row of pending) {
    const clientId =
      resolveOrcafascioClientIdForContractName(row.name) ||
      resolveOrcafascioClientIdForContractName(row.number);
    if (!clientId) continue;
    await prisma.contract.update({
      where: { id: row.id },
      data: { orcafascioClientId: clientId },
    });
    filled += 1;
  }
  if (filled > 0) {
    console.warn(`[Schema] Código Orçafascio preenchido em ${filled} contrato(s) já conhecido(s).`);
  }
}

async function ensureContractDefaultBdiDiscount(prisma: PrismaClient): Promise<void> {
  if (
    (await columnExists(prisma, 'contracts', 'defaultBdiPercent')) &&
    (await columnExists(prisma, 'contracts', 'defaultDiscountPercent'))
  ) {
    return;
  }
  console.warn('[Schema] Colunas contracts.defaultBdiPercent/defaultDiscountPercent ausentes — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts"
      ADD COLUMN IF NOT EXISTS "defaultBdiPercent" DECIMAL(7,2),
      ADD COLUMN IF NOT EXISTS "defaultDiscountPercent" DECIMAL(7,2);
  `);
}

async function ensureContractDefaultReajustes(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'contracts', 'defaultReajustes')) return;
  console.warn('[Schema] Coluna contracts.defaultReajustes ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "defaultReajustes" JSONB;
  `);
}

async function ensureContractDefaultTituloFundo(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'contracts', 'defaultTituloFundo')) return;
  console.warn('[Schema] Coluna contracts.defaultTituloFundo ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "defaultTituloFundo" TEXT;
  `);
}

async function ensureAppFeedbackTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'app_feedback')) {
    if (!(await columnExists(prisma, 'app_feedback', 'likes'))) {
      await prisma.$executeRawUnsafe(`ALTER TABLE "app_feedback" ADD COLUMN IF NOT EXISTS "likes" TEXT;`);
    }
    if (!(await columnExists(prisma, 'app_feedback', 'source'))) {
      await prisma.$executeRawUnsafe(`ALTER TABLE "app_feedback" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'SISTEMA';`);
      await prisma.$executeRawUnsafe(`ALTER TABLE "app_feedback" ADD COLUMN IF NOT EXISTS "phone" TEXT;`);
      await prisma.$executeRawUnsafe(`ALTER TABLE "app_feedback" ALTER COLUMN "userId" DROP NOT NULL;`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "app_feedback_phone_createdAt_idx" ON "app_feedback"("phone", "createdAt");`);
    }
    return;
  }
  console.warn('[Schema] Tabela app_feedback ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "app_feedback" (
      "id" TEXT NOT NULL,
      "userId" TEXT,
      "source" TEXT NOT NULL DEFAULT 'SISTEMA',
      "phone" TEXT,
      "rating" INTEGER,
      "likes" TEXT,
      "comment" TEXT,
      "page" TEXT,
      "dismissed" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "app_feedback_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "app_feedback_userId_createdAt_idx" ON "app_feedback"("userId", "createdAt");
  `);
}

async function ensureContractBillingImportWithoutOsPleito(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'contracts', 'allowBillingImportWithoutOsPleito')) return;

  console.warn('[Schema] Coluna contracts.allowBillingImportWithoutOsPleito ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "allowBillingImportWithoutOsPleito" BOOLEAN NOT NULL DEFAULT false;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "contracts"
    SET "allowBillingImportWithoutOsPleito" = true
    WHERE
      upper("name") LIKE '%CONFEA%508%'
      OR upper("name") LIKE '%CONFEA%516%'
      OR upper("name") LIKE '%CONIFA%508%'
      OR upper("name") LIKE '%CONIFA%516%'
      OR upper(coalesce("number", '')) LIKE '%CONFEA%508%'
      OR upper(coalesce("number", '')) LIKE '%CONFEA%516%';
  `);
}

async function ensureContractAddendaTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'contract_addenda')) return;

  console.warn(
    '[Schema] Tabela contract_addenda ausente — criando automaticamente. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.'
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "contract_addenda" (
      "id" TEXT NOT NULL,
      "contractId" TEXT NOT NULL,
      "effectiveDate" TIMESTAMP(3) NOT NULL,
      "amount" DECIMAL(15, 2) NOT NULL,
      "note" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "contract_addenda_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "contract_addenda_contractId_idx"
    ON "contract_addenda"("contractId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "contract_addenda_contractId_effectiveDate_idx"
    ON "contract_addenda"("contractId", "effectiveDate");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "contract_addenda" ADD CONSTRAINT "contract_addenda_contractId_fkey"
        FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureMaterialRequestColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'material_requests'))) return;

  if (!(await columnExists(prisma, 'material_requests', 'serviceOrder'))) {
    console.warn('[Schema] Coluna material_requests.serviceOrder ausente — adicionando.');
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "material_requests" ADD COLUMN IF NOT EXISTS "serviceOrder" TEXT;`
    );
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "material_requests_serviceOrder_idx" ON "material_requests"("serviceOrder");
    `);
  }

  if (!(await columnExists(prisma, 'material_requests', 'obra'))) {
    console.warn('[Schema] Coluna material_requests.obra ausente — adicionando.');
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "material_requests" ADD COLUMN IF NOT EXISTS "obra" TEXT;`
    );
  }

  if (!(await columnExists(prisma, 'material_requests', 'serviceOrderId'))) {
    console.warn('[Schema] Coluna material_requests.serviceOrderId ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_requests" ADD COLUMN IF NOT EXISTS "serviceOrderId" TEXT;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "material_requests_serviceOrderId_idx" ON "material_requests"("serviceOrderId");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_serviceOrderId_fkey"
          FOREIGN KEY ("serviceOrderId") REFERENCES "service_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  if (!(await columnExists(prisma, 'material_requests', 'demandSheet'))) {
    console.warn('[Schema] Colunas de ficha de demanda em material_requests ausentes — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_requests"
        ADD COLUMN IF NOT EXISTS "demandSheet" TEXT,
        ADD COLUMN IF NOT EXISTS "demandSheetAttachmentUrl" TEXT,
        ADD COLUMN IF NOT EXISTS "demandSheetAttachmentName" TEXT;
    `);
  }

  if (!(await columnExists(prisma, 'material_requests', 'demandSheetAttachments'))) {
    console.warn('[Schema] Coluna demandSheetAttachments em material_requests ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_requests"
        ADD COLUMN IF NOT EXISTS "demandSheetAttachments" JSONB;
    `);
  }
}

async function ensureUserReleasedIdentityColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'users'))) return;
  if (
    (await columnExists(prisma, 'users', 'releasedEmail')) &&
    (await columnExists(prisma, 'users', 'releasedCpf'))
  ) {
    return;
  }
  console.warn('[Schema] Colunas releasedEmail/releasedCpf em users ausentes — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "releasedEmail" TEXT,
      ADD COLUMN IF NOT EXISTS "releasedCpf" TEXT;
  `);
}

async function ensureMaterialRequestItemColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'material_request_items'))) return;

  if (!(await columnExists(prisma, 'material_request_items', 'attachmentUrl'))) {
    console.warn('[Schema] Colunas de anexo em material_request_items ausentes — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_request_items"
        ADD COLUMN IF NOT EXISTS "attachmentUrl" TEXT,
        ADD COLUMN IF NOT EXISTS "attachmentName" TEXT;
    `);
  }

  if (!(await columnExists(prisma, 'material_request_items', 'procurementNote'))) {
    console.warn('[Schema] Coluna procurementNote em material_request_items ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_request_items"
        ADD COLUMN IF NOT EXISTS "procurementNote" JSONB;
    `);
  }

  if (!(await columnExists(prisma, 'material_request_items', 'bankDetails'))) {
    console.warn('[Schema] Coluna bankDetails em material_request_items ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_request_items"
        ADD COLUMN IF NOT EXISTS "bankDetails" TEXT;
    `);
  }
}

async function ensureMaterialRequestCommentsTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'material_request_comments')) return;
  console.warn('[Schema] Tabela material_request_comments ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "material_request_comments" (
      "id" TEXT NOT NULL,
      "materialRequestId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "content" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "material_request_comments_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "material_request_comments_materialRequestId_idx"
      ON "material_request_comments"("materialRequestId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "material_request_comments_userId_idx"
      ON "material_request_comments"("userId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_request_comments"
        ADD CONSTRAINT "material_request_comments_materialRequestId_fkey"
        FOREIGN KEY ("materialRequestId") REFERENCES "material_requests"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    `);
  } catch {
    /* constraint already exists */
  }
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "material_request_comments"
        ADD CONSTRAINT "material_request_comments_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    `);
  } catch {
    /* constraint already exists */
  }
}

async function ensurePurchaseOrderCommentsTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'purchase_order_comments')) return;
  console.warn('[Schema] Tabela purchase_order_comments ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "purchase_order_comments" (
      "id" TEXT NOT NULL,
      "purchaseOrderId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "content" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "purchase_order_comments_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "purchase_order_comments_purchaseOrderId_idx"
      ON "purchase_order_comments"("purchaseOrderId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "purchase_order_comments_userId_idx"
      ON "purchase_order_comments"("userId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_order_comments"
        ADD CONSTRAINT "purchase_order_comments_purchaseOrderId_fkey"
        FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    `);
  } catch {
    /* constraint already exists */
  }
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_order_comments"
        ADD CONSTRAINT "purchase_order_comments_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    `);
  } catch {
    /* constraint already exists */
  }
}

async function ensureDemandSheetItensPedidos(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'demand_sheet_approvals', 'itensPedidos')) return;
  console.warn('[Schema] Coluna demand_sheet_approvals.itensPedidos ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "demand_sheet_approvals" ADD COLUMN IF NOT EXISTS "itensPedidos" JSONB NOT NULL DEFAULT '[]';
  `);
}

async function ensureDemandSheetDisplayNumber(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'demand_sheet_approvals'))) return;
  if (!(await columnExists(prisma, 'demand_sheet_approvals', 'displayNumber'))) {
    console.warn('[Schema] Coluna demand_sheet_approvals.displayNumber ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "demand_sheet_approvals" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;
    `);
  }
  // Numera as fichas que ainda não têm número, na ordem de criação (seguro rodar de novo).
  await prisma.$executeRawUnsafe(`
    UPDATE "demand_sheet_approvals" d
    SET "displayNumber" = r.rn + COALESCE((SELECT MAX("displayNumber") FROM "demand_sheet_approvals"), 0)
    FROM (
      SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS rn
      FROM "demand_sheet_approvals"
      WHERE "displayNumber" IS NULL
    ) r
    WHERE d."id" = r."id";
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "demand_sheet_approvals_displayNumber_key"
    ON "demand_sheet_approvals"("displayNumber");
  `);
}

async function ensureDemandSheetApprovals(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'demand_sheet_approvals'))) {
    console.warn('[Schema] Tabela demand_sheet_approvals ausente — criando.');
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        CREATE TYPE "DemandSheetApprovalStatus" AS ENUM ('WAITING_MANAGER', 'APPROVED', 'REJECTED', 'CANCELLED');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "demand_sheet_approvals" (
        "id" TEXT NOT NULL,
        "numMovRm" TEXT NOT NULL,
        "idMovRm" TEXT NOT NULL,
        "codigoPedido" TEXT NOT NULL,
        "solicitanteId" TEXT NOT NULL,
        "contratoId" TEXT NOT NULL,
        "obra" TEXT NOT NULL,
        "codFichaDemanda" TEXT NOT NULL,
        "faturamentoEstimado" DECIMAL(15,2) NOT NULL,
        "custoEstimado" DECIMAL(15,2) NOT NULL,
        "observacao" TEXT NOT NULL,
        "dataHora" TIMESTAMP(3) NOT NULL,
        "polo" TEXT NOT NULL,
        "anexos" JSONB NOT NULL DEFAULT '[]',
        "status" "DemandSheetApprovalStatus" NOT NULL DEFAULT 'WAITING_MANAGER',
        "createdBy" TEXT NOT NULL,
        "managerApprovedBy" TEXT,
        "managerApprovedAt" TIMESTAMP(3),
        "managerApprovalComment" TEXT,
        "managerRejectionReason" TEXT,
        "managerRejectionComment" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "demand_sheet_approvals_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_contratoId_idx" ON "demand_sheet_approvals"("contratoId");
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_solicitanteId_idx" ON "demand_sheet_approvals"("solicitanteId");
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_createdBy_idx" ON "demand_sheet_approvals"("createdBy");
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_status_idx" ON "demand_sheet_approvals"("status");
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_codFichaDemanda_idx" ON "demand_sheet_approvals"("codFichaDemanda");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "demand_sheet_approvals" ADD CONSTRAINT "demand_sheet_approvals_solicitanteId_fkey"
          FOREIGN KEY ("solicitanteId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "demand_sheet_approvals" ADD CONSTRAINT "demand_sheet_approvals_contratoId_fkey"
          FOREIGN KEY ("contratoId") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "demand_sheet_approvals" ADD CONSTRAINT "demand_sheet_approvals_createdBy_fkey"
          FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "demand_sheet_approvals" ADD CONSTRAINT "demand_sheet_approvals_managerApprovedBy_fkey"
          FOREIGN KEY ("managerApprovedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  if (!(await columnExists(prisma, 'demand_sheet_approvals', 'purchaseStatus'))) {
    console.warn('[Schema] Colunas de status de compras em demand_sheet_approvals ausentes — adicionando.');
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        CREATE TYPE "DemandSheetPurchaseStatus" AS ENUM (
          'WAREHOUSE_DF',
          'WAREHOUSE_GO',
          'FULLY_FULFILLED_BY_STOCK',
          'PARTIALLY_FULFILLED_BY_STOCK',
          'PURCHASE_REQUEST',
          'SUPPLIES',
          'FINISHED'
        );
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "demand_sheet_approvals"
        ADD COLUMN IF NOT EXISTS "purchaseStatus" "DemandSheetPurchaseStatus",
        ADD COLUMN IF NOT EXISTS "purchaseStatusUpdatedBy" TEXT,
        ADD COLUMN IF NOT EXISTS "purchaseStatusUpdatedAt" TIMESTAMP(3);
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "demand_sheet_approvals_purchaseStatus_idx"
      ON "demand_sheet_approvals"("purchaseStatus");
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "demand_sheet_approvals" ADD CONSTRAINT "demand_sheet_approvals_purchaseStatusUpdatedBy_fkey"
          FOREIGN KEY ("purchaseStatusUpdatedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "demand_sheet_approvals"
      ADD COLUMN IF NOT EXISTS "scNumero" TEXT,
      ADD COLUMN IF NOT EXISTS "scId" TEXT,
      ADD COLUMN IF NOT EXISTS "ocId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "demand_sheet_approvals" ADD COLUMN IF NOT EXISTS "externalId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "demand_sheet_approvals_externalId_key"
    ON "demand_sheet_approvals"("externalId");
  `);
}

async function ensureEspelhoNfMirrorFinalizationColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'espelho_nf_mirrors'))) return;
  for (const col of [
    '"nfNumber" TEXT',
    '"finalizedAt" TIMESTAMP(3)',
    '"finalizedById" TEXT',
    '"finalizedByName" TEXT',
  ]) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS ${col};`);
  }
}

async function ensureEspelhoNfMirrorApprovalColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'espelho_nf_mirrors'))) return;
  if (await columnExists(prisma, 'espelho_nf_mirrors', 'approvalStatus')) return;
  console.warn('[Schema] Colunas de aprovação do espelho NF ausentes — adicionando.');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL';`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "approvalComment" TEXT;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "approvalDecidedAt" TIMESTAMP(3);`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "approvalDecidedById" TEXT;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "espelho_nf_mirrors" ADD COLUMN IF NOT EXISTS "approvalDecidedByName" TEXT;`
  );
}

async function ensureDemandSheetPurchaseCancelled(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'demand_sheet_approvals'))) return;

  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'DemandSheetPurchaseStatus'
        AND e.enumlabel = 'CANCELLED'
    ) AS "exists"
  `;
  if (!rows[0]?.exists) {
    console.warn('[Schema] Enum DemandSheetPurchaseStatus sem CANCELLED — adicionando.');
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TYPE "DemandSheetPurchaseStatus" ADD VALUE 'CANCELLED';
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }

  await prisma.$executeRawUnsafe(
    `ALTER TYPE "DemandSheetPurchaseStatus" ADD VALUE IF NOT EXISTS 'QUOTATION'`
  );

  if (!(await columnExists(prisma, 'demand_sheet_approvals', 'purchaseCancellationNote'))) {
    console.warn('[Schema] Coluna purchaseCancellationNote em demand_sheet_approvals ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "demand_sheet_approvals"
        ADD COLUMN IF NOT EXISTS "purchaseCancellationNote" TEXT;
    `);
  }
}

async function ensurePurchaseOrderStageApprovals(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'purchase_orders'))) return;

  if (!(await columnExists(prisma, 'purchase_orders', 'comprasApprovedBy'))) {
    console.warn('[Schema] Colunas de aprovação por etapa em purchase_orders ausentes — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_orders"
        ADD COLUMN IF NOT EXISTS "comprasApprovedBy" TEXT,
        ADD COLUMN IF NOT EXISTS "comprasApprovedAt" TIMESTAMP(3),
        ADD COLUMN IF NOT EXISTS "gestorApprovedBy" TEXT,
        ADD COLUMN IF NOT EXISTS "gestorApprovedAt" TIMESTAMP(3);
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_comprasApprovedBy_fkey"
          FOREIGN KEY ("comprasApprovedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_gestorApprovedBy_fkey"
          FOREIGN KEY ("gestorApprovedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  }
}

async function ensureMaterialRequestItemInReviewStatus(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      INNER JOIN pg_type t ON e.enumtypid = t.oid
      WHERE t.typname = 'MaterialRequestItemStatus'
        AND e.enumlabel = 'IN_REVIEW'
    ) AS "exists"
  `;
  if (rows[0]?.exists) return;
  console.warn('[Schema] Enum MaterialRequestItemStatus sem IN_REVIEW — adicionando.');
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TYPE "MaterialRequestItemStatus" ADD VALUE 'IN_REVIEW';
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureFinancialControlAguardarPagamentoStatus(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      INNER JOIN pg_type t ON e.enumtypid = t.oid
      WHERE t.typname = 'FinancialControlStatus'
        AND e.enumlabel = 'AGUARDAR_PAGAMENTO'
    ) AS "exists"
  `;
  if (rows[0]?.exists) return;

  console.warn(
    '[Schema] Enum FinancialControlStatus sem AGUARDAR_PAGAMENTO — adicionando. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.',
  );
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TYPE "FinancialControlStatus" ADD VALUE 'AGUARDAR_PAGAMENTO';
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureFinancialControlLancadoStatus(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      INNER JOIN pg_type t ON e.enumtypid = t.oid
      WHERE t.typname = 'FinancialControlStatus'
        AND e.enumlabel = 'LANCADO'
    ) AS "exists"
  `;
  if (rows[0]?.exists) return;

  console.warn(
    '[Schema] Enum FinancialControlStatus sem LANCADO — adicionando. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.',
  );
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TYPE "FinancialControlStatus" ADD VALUE 'LANCADO';
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureMaterialDeliveryReceiptFields(prisma: PrismaClient): Promise<void> {
  const cols: Array<{ name: string; sql: string }> = [
    { name: 'receiptLocation', sql: 'TEXT' },
    { name: 'receiptResponsibleName', sql: 'TEXT' },
    { name: 'receiptPdfUrl', sql: 'TEXT' },
    { name: 'receiptPhotoUrl', sql: 'TEXT' },
    { name: 'receiptNotes', sql: 'TEXT' },
  ];
  for (const col of cols) {
    if (!(await columnExists(prisma, 'material_deliveries', col.name))) {
      console.warn(`[Schema] Coluna ${col.name} em material_deliveries ausente — adicionando.`);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "material_deliveries"
          ADD COLUMN IF NOT EXISTS "${col.name}" ${col.sql};
      `);
    }
  }
}

async function ensureMaterialDeliveryShortfallCancelado(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'MaterialDeliveryStockShortfallType'
        AND e.enumlabel = 'CANCELADO'
    ) AS "exists"
  `;
  if (rows[0]?.exists) return;

  console.warn(
    '[Schema] Enum MaterialDeliveryStockShortfallType sem CANCELADO — adicionando. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.',
  );
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TYPE "MaterialDeliveryStockShortfallType" ADD VALUE 'CANCELADO';
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureFinancialControlAttachmentsColumn(prisma: PrismaClient): Promise<void> {
  if (!(await columnExists(prisma, 'financial_control_entries', 'attachments'))) {
    console.warn('[Schema] Coluna attachments em financial_control_entries ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "financial_control_entries"
        ADD COLUMN IF NOT EXISTS "attachments" JSONB;
    `);
  }
}

async function ensureFinancialControlApplicationTypeColumn(prisma: PrismaClient): Promise<void> {
  if (!(await columnExists(prisma, 'financial_control_entries', 'applicationType'))) {
    console.warn('[Schema] Coluna applicationType em financial_control_entries ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "financial_control_entries"
        ADD COLUMN IF NOT EXISTS "applicationType" TEXT;
    `);
  }
}

async function ensureFinancialControlNfNumberColumn(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "financial_control_entries" ADD COLUMN IF NOT EXISTS "nfNumber" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "financial_control_entries"
    SET
      "nfNumber" = substring("parcelNumber" from '^(\\d+)-\\d+/\\d+$'),
      "parcelNumber" = substring("parcelNumber" from '^\\d+-(\\d+/\\d+)$')
    WHERE "nfNumber" IS NULL
      AND "parcelNumber" IS NOT NULL
      AND "parcelNumber" ~ '^\\d+-\\d+/\\d+$';
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "financial_control_entries"
    SET
      "nfNumber" = substring("parcelNumber" from '^(\\d+)-\\d{1,3}$'),
      "parcelNumber" = substring("parcelNumber" from '^\\d+-(\\d{1,3})$')
    WHERE "nfNumber" IS NULL
      AND "parcelNumber" IS NOT NULL
      AND "parcelNumber" ~ '^\\d+-\\d{1,3}$';
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "financial_control_entries"
    SET
      "nfNumber" = "parcelNumber",
      "parcelNumber" = NULL
    WHERE "nfNumber" IS NULL
      AND "parcelNumber" IS NOT NULL
      AND "parcelNumber" !~ '^\\d+/\\d+$';
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "financial_control_entries"
    SET
      "nfNumber" = "nfNumber" || '-' || "parcelNumber",
      "parcelNumber" = NULL
    WHERE "nfNumber" IS NOT NULL
      AND "parcelNumber" IS NOT NULL
      AND "nfNumber" !~ '^\\d+$'
      AND "parcelNumber" ~ '^\\d+$'
      AND "parcelNumber" !~ '/';
  `);
}

async function ensureDpRequestTypeAdmAsos(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM pg_enum e
      INNER JOIN pg_type t ON e.enumtypid = t.oid
      WHERE t.typname = 'DpRequestType'
        AND e.enumlabel = 'ADM_ASOS'
    ) AS "exists"
  `;
  if (rows[0]?.exists) return;

  console.warn(
    '[Schema] Enum DpRequestType sem ADM_ASOS — adicionando. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.',
  );
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TYPE "DpRequestType" ADD VALUE 'ADM_ASOS';
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

/** Tipos e status das solicitações internas criadas direto para a Contabilidade. */
async function ensureDpRequestAccountingDirectEnums(prisma: PrismaClient): Promise<void> {
  const additions: Array<{ enumName: string; value: string }> = [
    { enumName: 'DpRequestType', value: 'CONVENCAO_COLETIVA' },
    { enumName: 'DpRequestType', value: 'FECHAMENTO_FOLHA' },
    { enumName: 'DpRequestType', value: 'IMPOSTOS_ENCARGOS' },
    { enumName: 'DpRequestType', value: 'REALOCACAO_COLABORADOR' },
    { enumName: 'DpRequestType', value: 'RETIFICACAO_RECALCULO' },
    { enumName: 'DpRequestType', value: 'SOLICITACAO_GERAL' },
    { enumName: 'DpRequestType', value: 'CONTAB_ADMISSAO' },
    { enumName: 'DpRequestType', value: 'CONTAB_AFASTAMENTO' },
    { enumName: 'DpRequestType', value: 'CONTAB_ATESTADO' },
    { enumName: 'DpRequestType', value: 'CONTAB_ALTERACAO_FUNCAO' },
    { enumName: 'DpRequestType', value: 'CONTAB_ALTERACAO_SALARIAL' },
    { enumName: 'DpRequestType', value: 'CONTAB_FERIAS' },
    { enumName: 'DpRequestType', value: 'CONTAB_RESCISAO' },
    { enumName: 'DpRequestType', value: 'ADM_OUTROS' },
    { enumName: 'DpRequestStatus', value: 'IN_ACCOUNTING' },
    { enumName: 'DpRequestStatus', value: 'PENDING_DP' },
  ];
  for (const { enumName, value } of additions) {
    const rows = await prisma.$queryRawUnsafe<{ exists: boolean }[]>(
      `SELECT EXISTS (
        SELECT 1 FROM pg_enum e
        INNER JOIN pg_type t ON e.enumtypid = t.oid
        WHERE t.typname = '${enumName}' AND e.enumlabel = '${value}'
      ) AS "exists"`,
    );
    if (rows[0]?.exists) continue;
    console.warn(
      `[Schema] Enum ${enumName} sem ${value} — adicionando. ` +
        'Prefira: cd apps/backend && npx prisma migrate deploy.',
    );
    await prisma.$executeRawUnsafe(`ALTER TYPE "${enumName}" ADD VALUE IF NOT EXISTS '${value}'`);
  }
}

async function ensurePurchaseOrderAttachmentsColumn(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'purchase_orders'))) return;
  if (!(await columnExists(prisma, 'purchase_orders', 'attachments'))) {
    console.warn('[Schema] Coluna attachments em purchase_orders ausente — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_orders"
        ADD COLUMN IF NOT EXISTS "attachments" JSONB;
    `);
  }
}

async function ensurePurchaseOrderPixFields(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'purchase_orders'))) return;

  if (!(await columnExists(prisma, 'purchase_orders', 'pixKeyType'))) {
    console.warn('[Schema] Colunas PIX em purchase_orders ausentes — adicionando.');
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_orders"
        ADD COLUMN IF NOT EXISTS "pixKeyType" TEXT,
        ADD COLUMN IF NOT EXISTS "pixKey" TEXT;
    `);
  }
}

let userTotvsCredentialsTablePromise: Promise<void> | null = null;

/** Credenciais TOTVS por usuário do Conecta (login/senha para POST de OC). */
export async function ensureUserTotvsCredentialsTable(prisma: PrismaClient): Promise<void> {
  if (!userTotvsCredentialsTablePromise) {
    userTotvsCredentialsTablePromise = (async () => {
      if (await tableExists(prisma, 'user_totvs_credentials')) {
        if (!(await columnExists(prisma, 'user_totvs_credentials', 'rejectedAt'))) {
          console.warn('[Schema] Coluna rejectedAt em user_totvs_credentials ausente — adicionando.');
          await prisma.$executeRawUnsafe(`
            ALTER TABLE "user_totvs_credentials" ADD COLUMN IF NOT EXISTS "rejectedAt" TIMESTAMP(3);
          `);
        }
        return;
      }
      console.warn('[Schema] Tabela user_totvs_credentials ausente — criando.');
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "user_totvs_credentials" (
          "id" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "totvsUser" TEXT NOT NULL,
          "totvsPasswordEnc" TEXT NOT NULL,
          "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "rejectedAt" TIMESTAMP(3),
          CONSTRAINT "user_totvs_credentials_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "user_totvs_credentials_userId_key"
        ON "user_totvs_credentials"("userId");
      `);
      await prisma.$executeRawUnsafe(`
        DO $$ BEGIN
          ALTER TABLE "user_totvs_credentials"
            ADD CONSTRAINT "user_totvs_credentials_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
    })().catch((err) => {
      userTotvsCredentialsTablePromise = null;
      throw err;
    });
  }
  await userTotvsCredentialsTablePromise;
}

let contractBillingMeasurementPromise: Promise<void> | null = null;

/** Medição do faturamento (código, início e fim) em contract_billings. */
export async function ensureContractBillingMeasurementColumns(prisma: PrismaClient): Promise<void> {
  if (!contractBillingMeasurementPromise) {
    contractBillingMeasurementPromise = (async () => {
      if (!(await tableExists(prisma, 'contract_billings'))) return;
      if (await columnExists(prisma, 'contract_billings', 'measurementCode')) return;
      console.warn('[Schema] Colunas de medição em contract_billings ausentes — adicionando.');
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "contract_billings"
          ADD COLUMN IF NOT EXISTS "measurementCode" TEXT,
          ADD COLUMN IF NOT EXISTS "measurementStart" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "measurementEnd" TIMESTAMP(3);
      `);
    })().catch((err) => {
      contractBillingMeasurementPromise = null;
      throw err;
    });
  }
  await contractBillingMeasurementPromise;
}

let purchaseOrderTotvsFieldsPromise: Promise<void> | null = null;

export async function ensurePurchaseOrderTotvsFields(prisma: PrismaClient): Promise<void> {
  if (!purchaseOrderTotvsFieldsPromise) {
    purchaseOrderTotvsFieldsPromise = (async () => {
      if (!(await tableExists(prisma, 'purchase_orders'))) return;
      const missing =
        !(await columnExists(prisma, 'purchase_orders', 'freightType')) ||
        !(await columnExists(prisma, 'purchase_orders', 'totvsDestination')) ||
        !(await columnExists(prisma, 'purchase_orders', 'totvsIdMov'));
      if (missing) {
        console.warn('[Schema] Colunas TOTVS 1.1.26 em purchase_orders ausentes — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "freightType" TEXT,
            ADD COLUMN IF NOT EXISTS "totvsDestination" TEXT,
            ADD COLUMN IF NOT EXISTS "totvsIdMov" INTEGER,
            ADD COLUMN IF NOT EXISTS "totvsCodColigada" INTEGER,
            ADD COLUMN IF NOT EXISTS "totvsNumMovimento" TEXT,
            ADD COLUMN IF NOT EXISTS "totvsSentAt" TIMESTAMP(3),
            ADD COLUMN IF NOT EXISTS "totvsSentBy" TEXT;
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'totvsCodFilial'))) {
        console.warn('[Schema] Coluna totvsCodFilial em purchase_orders ausente — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "totvsCodFilial" INTEGER;
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'totvsCodLoc'))) {
        console.warn('[Schema] Coluna totvsCodLoc em purchase_orders ausente — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "totvsCodLoc" TEXT;
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'stockLocationId'))) {
        console.warn('[Schema] Coluna stockLocationId em purchase_orders ausente — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "stockLocationId" TEXT;
        `);
        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "purchase_orders_stockLocationId_idx"
          ON "purchase_orders"("stockLocationId");
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'historico'))) {
        console.warn('[Schema] Coluna historico em purchase_orders ausente — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "historico" TEXT;
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'totvsFluxoDireto'))) {
        console.warn('[Schema] Colunas do fluxo direto TOTVS em purchase_orders ausentes — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "totvsFluxoDireto" BOOLEAN NOT NULL DEFAULT false,
            ADD COLUMN IF NOT EXISTS "totvsSendError" TEXT,
            ADD COLUMN IF NOT EXISTS "totvsSendErrorAt" TIMESTAMP(3);
        `);
      }
      if (!(await columnExists(prisma, 'purchase_orders', 'totvsResendOpenAt'))) {
        console.warn('[Schema] Colunas de reenvio TOTVS em purchase_orders ausentes — adicionando.');
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "purchase_orders"
            ADD COLUMN IF NOT EXISTS "totvsResendOpenAt" TIMESTAMP(3),
            ADD COLUMN IF NOT EXISTS "totvsResendOpenBy" TEXT,
            ADD COLUMN IF NOT EXISTS "totvsPreviousMovs" JSONB;
        `);
      }
    })().catch((err) => {
      purchaseOrderTotvsFieldsPromise = null;
      throw err;
    });
  }
  return purchaseOrderTotvsFieldsPromise;
}

async function ensureLicitacoesTables(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'licitacoes')) return;

  console.warn(
    '[Schema] Tabelas de licitações ausentes — criando automaticamente. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy && npx prisma generate'
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacoes" (
      "id" TEXT NOT NULL,
      "titulo" TEXT NOT NULL,
      "numeroProcesso" TEXT,
      "orgao" TEXT,
      "modalidade" TEXT,
      "status" TEXT NOT NULL DEFAULT 'RASCUNHO',
      "objeto" TEXT,
      "valorEstimado" TEXT,
      "estado" TEXT,
      "regiaoKey" TEXT,
      "vigenciaContrato" TEXT,
      "analiseJson" JSONB,
      "createdBy" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "licitacoes_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_documentos" (
      "id" TEXT NOT NULL,
      "licitacaoId" TEXT NOT NULL,
      "originalName" TEXT NOT NULL,
      "storagePath" TEXT NOT NULL,
      "mimeType" TEXT NOT NULL,
      "size" INTEGER NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_documentos_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "categoria" TEXT;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "userId" TEXT;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "licitacao_documentos" ADD COLUMN IF NOT EXISTS "userName" TEXT;`);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_createdBy_idx" ON "licitacoes"("createdBy");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_status_idx" ON "licitacoes"("status");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_createdAt_idx" ON "licitacoes"("createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_documentos_licitacaoId_idx"
    ON "licitacao_documentos"("licitacaoId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacoes" ADD CONSTRAINT "licitacoes_createdBy_fkey"
        FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_documentos" ADD CONSTRAINT "licitacao_documentos_licitacaoId_fkey"
        FOREIGN KEY ("licitacaoId") REFERENCES "licitacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureLicitacaoRegiaoRejeitesTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_regiao_rejeites" (
      "id" TEXT NOT NULL,
      "regiaoKey" TEXT NOT NULL,
      "spreadsheetId" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "rowSnapshot" JSONB,
      "rejectedBy" TEXT NOT NULL,
      "rejectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_regiao_rejeites_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "licitacao_regiao_rejeites_regiao_sheet_row_key"
    ON "licitacao_regiao_rejeites"("regiaoKey", "spreadsheetId", "rowKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_regiao_rejeites_regiaoKey_idx"
    ON "licitacao_regiao_rejeites"("regiaoKey");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_regiao_rejeites" ADD CONSTRAINT "licitacao_regiao_rejeites_rejectedBy_fkey"
        FOREIGN KEY ("rejectedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureLicitacaoRegiaoAceitesTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_regiao_aceites" (
      "id" TEXT NOT NULL,
      "regiaoKey" TEXT NOT NULL,
      "spreadsheetId" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "rowSnapshot" JSONB,
      "acceptedBy" TEXT NOT NULL,
      "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_regiao_aceites_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "licitacao_regiao_aceites_regiao_sheet_row_key"
    ON "licitacao_regiao_aceites"("regiaoKey", "spreadsheetId", "rowKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_regiao_aceites_regiaoKey_idx"
    ON "licitacao_regiao_aceites"("regiaoKey");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_regiao_aceites" ADD CONSTRAINT "licitacao_regiao_aceites_acceptedBy_fkey"
        FOREIGN KEY ("acceptedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacao_regiao_aceites"
    ADD COLUMN IF NOT EXISTS "licitacaoId" TEXT;
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacao_regiao_aceites"
    ADD COLUMN IF NOT EXISTS "processoExcluido" BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_regiao_aceites_licitacaoId_idx"
    ON "licitacao_regiao_aceites"("licitacaoId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_regiao_aceites" ADD CONSTRAINT "licitacao_regiao_aceites_licitacaoId_fkey"
        FOREIGN KEY ("licitacaoId") REFERENCES "licitacoes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureLicitacaoRegiaoSheetRowsTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_regiao_sheet_rows" (
      "id" TEXT NOT NULL,
      "regiaoKey" TEXT NOT NULL,
      "spreadsheetId" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "headers" JSONB NOT NULL,
      "rowSnapshot" JSONB NOT NULL,
      "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_regiao_sheet_rows_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "licitacao_regiao_sheet_rows_regiao_sheet_row_key"
    ON "licitacao_regiao_sheet_rows"("regiaoKey", "spreadsheetId", "rowKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_regiao_sheet_rows_regiaoKey_idx"
    ON "licitacao_regiao_sheet_rows"("regiaoKey");
  `);
}

async function ensureLicitacaoRegiaoManuaisTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_regiao_manuais" (
      "id" TEXT NOT NULL,
      "regiaoKey" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "headers" JSONB NOT NULL,
      "rowSnapshot" JSONB NOT NULL,
      "createdBy" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_regiao_manuais_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "licitacao_regiao_manuais_regiao_row_key"
    ON "licitacao_regiao_manuais"("regiaoKey", "rowKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_regiao_manuais_regiaoKey_idx"
    ON "licitacao_regiao_manuais"("regiaoKey");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_regiao_manuais" ADD CONSTRAINT "licitacao_regiao_manuais_createdBy_fkey"
        FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensurePncpEnviadosAnaliseTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_enviados_analise" (
      "id" TEXT NOT NULL,
      "numeroControlePNCP" TEXT NOT NULL,
      "regiaoKey" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "enviadoBy" TEXT NOT NULL,
      "enviadoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_enviados_analise_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "pncp_enviados_analise_numero_key"
    ON "pncp_enviados_analise"("numeroControlePNCP");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_enviados_analise_regiaoKey_idx"
    ON "pncp_enviados_analise"("regiaoKey");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "pncp_enviados_analise" ADD CONSTRAINT "pncp_enviados_analise_enviadoBy_fkey"
        FOREIGN KEY ("enviadoBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensurePncpRejeitadosTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_rejeitados" (
      "id" TEXT NOT NULL,
      "numeroControlePNCP" TEXT NOT NULL,
      "rejeitadoBy" TEXT NOT NULL,
      "rejeitadoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_rejeitados_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "pncp_rejeitados_numero_key"
    ON "pncp_rejeitados"("numeroControlePNCP");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "pncp_rejeitados" ADD CONSTRAINT "pncp_rejeitados_rejeitadoBy_fkey"
        FOREIGN KEY ("rejeitadoBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensurePncpKeywordsCustomTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_keywords_custom" (
      "keyword" TEXT NOT NULL,
      "createdBy" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_keywords_custom_pkey" PRIMARY KEY ("keyword")
    );
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "pncp_keywords_custom" ADD CONSTRAINT "pncp_keywords_custom_createdBy_fkey"
        FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensurePncpNumeroCompraColumn(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "pncp_contratacoes"
      ADD COLUMN IF NOT EXISTS "numeroCompra" TEXT;
  `);
}

async function ensureBancoCatsServicosTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "banco_cats_servicos" (
      "id" TEXT NOT NULL,
      "spreadsheetId" TEXT NOT NULL,
      "rowKey" TEXT NOT NULL,
      "headers" JSONB NOT NULL,
      "rowSnapshot" JSONB NOT NULL,
      "createdBy" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "banco_cats_servicos_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "banco_cats_servicos_sheet_row_key"
    ON "banco_cats_servicos"("spreadsheetId", "rowKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "banco_cats_servicos_spreadsheetId_idx"
    ON "banco_cats_servicos"("spreadsheetId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "banco_cats_servicos" ADD CONSTRAINT "banco_cats_servicos_createdBy_fkey"
        FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureLicitacaoColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'licitacoes'))) return;

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "estado" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "regiaoKey" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "arquivada" BOOLEAN NOT NULL DEFAULT FALSE;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "arquivadaEm" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "arquivadaMotivo" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_arquivada_idx"
    ON "licitacoes"("arquivada");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_arquivada_motivo_idx"
    ON "licitacoes"("arquivadaMotivo");
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "licitacoes"
    SET "arquivadaMotivo" = "analiseJson"->>'arquivadaMotivo'
    WHERE COALESCE("arquivada", FALSE) = TRUE
      AND "arquivadaMotivo" IS NULL
      AND ("analiseJson"->>'arquivadaMotivo') IN (
        'suspensa', 'declinada', 'encerrada', 'em_andamento', 'vencidas', 'aguardando_aprovacao', 'orcamento'
      );
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "licitacoes"
    SET "arquivadaMotivo" = NULL
    WHERE COALESCE("arquivada", FALSE) = TRUE
      AND "arquivadaMotivo" = 'encerrada'
      AND COALESCE("analiseJson"->>'arquivadaMotivo', '') = '';
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "licitacoes"
    ADD COLUMN IF NOT EXISTS "analiseEtapa" TEXT NOT NULL DEFAULT 'em_analise';
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacoes_analise_etapa_idx"
    ON "licitacoes"("analiseEtapa");
  `);
}

async function ensureLicitacaoConfigTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_config" (
      "key" TEXT NOT NULL,
      "value" JSONB NOT NULL,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_config_pkey" PRIMARY KEY ("key")
    );
  `);
}

async function ensureLicitacaoOrcamentosTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "licitacao_orcamentos" (
      "id" TEXT NOT NULL,
      "licitacaoId" TEXT NOT NULL,
      "inputsJson" JSONB NOT NULL,
      "resultJson" JSONB NOT NULL,
      "createdBy" TEXT,
      "updatedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "licitacao_orcamentos_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "licitacao_orcamentos_licitacaoId_key"
    ON "licitacao_orcamentos"("licitacaoId");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "licitacao_orcamentos_updatedAt_idx"
    ON "licitacao_orcamentos"("updatedAt");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "licitacao_orcamentos"
      ADD CONSTRAINT "licitacao_orcamentos_licitacaoId_fkey"
      FOREIGN KEY ("licitacaoId") REFERENCES "licitacoes"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensurePncpTables(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_contratacoes" (
      "id" TEXT NOT NULL,
      "numeroControlePNCP" TEXT NOT NULL,
      "sequencialCompra" INTEGER,
      "processo" TEXT,
      "objeto" TEXT,
      "objetoNorm" TEXT,
      "orgao" TEXT,
      "cnpjOrgao" TEXT,
      "unidadeCompradora" TEXT,
      "codigoUnidadeCompradora" TEXT,
      "uf" TEXT NOT NULL,
      "municipio" TEXT,
      "modalidade" TEXT,
      "codigoModalidade" INTEGER NOT NULL,
      "situacao" TEXT,
      "modoDisputa" TEXT,
      "plataforma" TEXT,
      "srp" BOOLEAN,
      "valorEstimado" DOUBLE PRECISION,
      "valorHomologado" DOUBLE PRECISION,
      "dataInclusao" TIMESTAMP(3),
      "dataAberturaProposta" TIMESTAMP(3),
      "dataEncerramentoProposta" TIMESTAMP(3),
      "amparoLegal" TEXT,
      "linkSistemaOrigem" TEXT,
      "linkPncp" TEXT,
      "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_contratacoes_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "pncp_contratacoes_numeroControlePNCP_key"
    ON "pncp_contratacoes"("numeroControlePNCP");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_contratacoes_uf_idx"
    ON "pncp_contratacoes"("uf");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_contratacoes_codigoModalidade_idx"
    ON "pncp_contratacoes"("codigoModalidade");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_contratacoes_dataInclusao_idx"
    ON "pncp_contratacoes"("dataInclusao");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_contratacoes_uf_codigoModalidade_dataInclusao_idx"
    ON "pncp_contratacoes"("uf", "codigoModalidade", "dataInclusao");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_contratacoes_syncedAt_idx"
    ON "pncp_contratacoes"("syncedAt");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_sync_runs" (
      "id" TEXT NOT NULL,
      "status" TEXT NOT NULL,
      "trigger" TEXT NOT NULL,
      "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "finishedAt" TIMESTAMP(3),
      "lookbackDays" INTEGER NOT NULL,
      "pagesFetched" INTEGER NOT NULL DEFAULT 0,
      "upserted" INTEGER NOT NULL DEFAULT 0,
      "pruned" INTEGER NOT NULL DEFAULT 0,
      "rateLimitHits" INTEGER NOT NULL DEFAULT 0,
      "errorMessage" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_sync_runs_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_sync_runs_startedAt_idx"
    ON "pncp_sync_runs"("startedAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_sync_runs_status_idx"
    ON "pncp_sync_runs"("status");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "pncp_sync_uf_states" (
      "uf" TEXT NOT NULL,
      "lastSuccessAt" TIMESTAMP(3),
      "lastAttemptAt" TIMESTAMP(3),
      "lastDataFinal" TEXT,
      "lastStatus" TEXT NOT NULL DEFAULT 'pending',
      "lastErrorMessage" TEXT,
      "lastRunId" TEXT,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "pncp_sync_uf_states_pkey" PRIMARY KEY ("uf")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_sync_uf_states_lastStatus_idx"
    ON "pncp_sync_uf_states"("lastStatus");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "pncp_sync_uf_states_lastSuccessAt_idx"
    ON "pncp_sync_uf_states"("lastSuccessAt");
  `);
}

async function ensureDpContabilidadeTables(prisma: PrismaClient): Promise<void> {
  // Banco já criado antes do tipo ATESTADO: garante o valor no enum.
  await prisma
    .$executeRawUnsafe(`ALTER TYPE "DpContabilidadeRequestType" ADD VALUE IF NOT EXISTS 'ATESTADO'`)
    .catch(() => undefined);
  // Tabelas próprias do módulo DP/Contabilidade (sem vínculo com dp_requests).
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "DpContabilidadeRequestType" AS ENUM (
        'ADMISSAO',
        'AFASTAMENTO',
        'ATESTADO',
        'ALTERACAO_FUNCAO',
        'ALTERACAO_SALARIAL',
        'CONVENCAO_COLETIVA',
        'FECHAMENTO_FOLHA',
        'FERIAS',
        'IMPOSTOS_ENCARGOS',
        'REALOCACAO_COLABORADOR',
        'RESCISAO',
        'RETIFICACAO_RECALCULO',
        'SOLICITACAO_GERAL'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "DpContabilidadeRequestStatus" AS ENUM (
        'OPEN',
        'IN_PROGRESS',
        'CONCLUDED',
        'CANCELLED'
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "dp_contabilidade_requests" (
      "id" TEXT NOT NULL,
      "displayNumber" INTEGER NOT NULL,
      "createdByUserId" TEXT NOT NULL,
      "createdByName" TEXT NOT NULL,
      "createdByEmail" TEXT NOT NULL,
      "sector" TEXT,
      "requestType" "DpContabilidadeRequestType" NOT NULL,
      "title" TEXT NOT NULL,
      "description" TEXT NOT NULL,
      "contractId" TEXT,
      "contractName" TEXT,
      "status" "DpContabilidadeRequestStatus" NOT NULL DEFAULT 'OPEN',
      "concludedAt" TIMESTAMP(3),
      "concludedByUserId" TEXT,
      "cancelledAt" TIMESTAMP(3),
      "cancelledByUserId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "dp_contabilidade_requests_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "dp_contabilidade_requests_displayNumber_key"
    ON "dp_contabilidade_requests"("displayNumber");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_requests_status_idx"
    ON "dp_contabilidade_requests"("status");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_requests_requestType_idx"
    ON "dp_contabilidade_requests"("requestType");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_requests_createdByUserId_idx"
    ON "dp_contabilidade_requests"("createdByUserId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_requests_createdAt_idx"
    ON "dp_contabilidade_requests"("createdAt");
  `);
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "dp_contabilidade_requests" ADD COLUMN IF NOT EXISTS "sourceDpRequestId" TEXT;`
  );
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "dp_contabilidade_requests_sourceDpRequestId_key"
    ON "dp_contabilidade_requests"("sourceDpRequestId");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "dp_contabilidade_comments" (
      "id" TEXT NOT NULL,
      "requestId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "userName" TEXT NOT NULL,
      "body" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "dp_contabilidade_comments_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_comments_requestId_idx"
    ON "dp_contabilidade_comments"("requestId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "dp_contabilidade_comments_createdAt_idx"
    ON "dp_contabilidade_comments"("createdAt");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "dp_contabilidade_comments"
      ADD CONSTRAINT "dp_contabilidade_comments_requestId_fkey"
      FOREIGN KEY ("requestId") REFERENCES "dp_contabilidade_requests"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureControleGeralTetoOrcamentarioTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "controle_geral_teto_orcamentario" (
      "id" TEXT NOT NULL,
      "contractKey" TEXT NOT NULL,
      "contractName" TEXT NOT NULL,
      "year" INTEGER NOT NULL,
      "month" INTEGER NOT NULL,
      "amount" DECIMAL(15,2) NOT NULL,
      "createdById" TEXT,
      "updatedById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "controle_geral_teto_orcamentario_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "controle_geral_teto_orcamentario_contractKey_year_month_key"
    ON "controle_geral_teto_orcamentario"("contractKey", "year", "month");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "controle_geral_teto_orcamentario_contractKey_idx"
    ON "controle_geral_teto_orcamentario"("contractKey");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "controle_geral_teto_orcamentario_year_month_idx"
    ON "controle_geral_teto_orcamentario"("year", "month");
  `);
}

async function ensureAuditLogTracking(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'audit_logs'))) {
    console.warn('[Schema] Tabela audit_logs ausente — criando automaticamente.');
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" TEXT NOT NULL,
        "userId" TEXT,
        "action" TEXT NOT NULL,
        "entity" TEXT NOT NULL,
        "entityId" TEXT,
        "summary" TEXT,
        "oldData" JSONB,
        "newData" JSONB,
        "ipAddress" TEXT,
        "userAgent" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
      );
    `);
  }

  await prisma.$executeRawUnsafe(
    `ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "summary" TEXT;`
  );
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "audit_logs_userId_createdAt_idx"
    ON "audit_logs"("userId", "createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "audit_logs_entity_createdAt_idx"
    ON "audit_logs"("entity", "createdAt");
  `);
}

async function ensureUserActivityTracking(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'users')) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastSeenAt" TIMESTAMP(3);`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActivityPath" TEXT;`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActivityLabel" TEXT;`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "facePhotoUrl" TEXT;`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "facePhotoKey" TEXT;`
    );
  }

  if (!(await tableExists(prisma, 'user_login_events'))) {
    console.warn('[Schema] Tabela user_login_events ausente — criando automaticamente.');
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "user_login_events" (
        "id" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "type" TEXT NOT NULL DEFAULT 'login',
        "success" BOOLEAN NOT NULL DEFAULT true,
        "source" TEXT,
        "ipAddress" TEXT,
        "userAgent" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "user_login_events_pkey" PRIMARY KEY ("id")
      );
    `);
  }

  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_login_events" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'login';`
  );

  if (!(await tableExists(prisma, 'user_page_visits'))) {
    console.warn('[Schema] Tabela user_page_visits ausente — criando automaticamente.');
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "user_page_visits" (
        "id" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "path" TEXT NOT NULL,
        "label" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "user_page_visits_pkey" PRIMARY KEY ("id")
      );
    `);
  }

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_login_events_userId_createdAt_idx"
    ON "user_login_events"("userId", "createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_page_visits_userId_createdAt_idx"
    ON "user_page_visits"("userId", "createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_page_visits_userId_path_createdAt_idx"
    ON "user_page_visits"("userId", "path", "createdAt");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "user_login_events" ADD CONSTRAINT "user_login_events_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      ALTER TABLE "user_page_visits" ADD CONSTRAINT "user_page_visits_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

/** Ícone e cor personalizados da pasta do Drive. */
async function ensureDriveFolderAppearanceColumns(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_folders" ADD COLUMN IF NOT EXISTS "iconKey" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_folders" ADD COLUMN IF NOT EXISTS "iconColor" TEXT;
  `);
}

async function ensureDriveStarTrashColumns(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_folders" ADD COLUMN IF NOT EXISTS "starred" BOOLEAN NOT NULL DEFAULT false;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_folders" ADD COLUMN IF NOT EXISTS "trashedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_files" ADD COLUMN IF NOT EXISTS "starred" BOOLEAN NOT NULL DEFAULT false;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "drive_files" ADD COLUMN IF NOT EXISTS "trashedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "drive_folders_ownerId_trashedAt_idx" ON "drive_folders"("ownerId", "trashedAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "drive_folders_starred_idx" ON "drive_folders"("starred");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "drive_files_ownerId_trashedAt_idx" ON "drive_files"("ownerId", "trashedAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "drive_files_starred_idx" ON "drive_files"("starred");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "drive_files_updatedAt_idx" ON "drive_files"("updatedAt");
  `);
}

async function ensureQuoteMapUnitPricePrecision(prisma: PrismaClient): Promise<void> {
  // Preço unitário da cotação / OC com até 5 casas (ex.: 0,03230).
  if (await tableExists(prisma, 'quote_map_supplier_items')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "quote_map_supplier_items"
      ALTER COLUMN "unitPrice" TYPE DECIMAL(12, 5);
    `);
  }
  if (await tableExists(prisma, 'quote_map_winner_items')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "quote_map_winner_items"
      ALTER COLUMN "winnerUnitPrice" TYPE DECIMAL(12, 5);
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "quote_map_winner_items"
      ALTER COLUMN "winnerScore" TYPE DECIMAL(15, 5);
    `);
  }
  if (await tableExists(prisma, 'purchase_order_items')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_order_items"
      ALTER COLUMN "unitPrice" TYPE DECIMAL(12, 5);
    `);
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_order_items"
      ALTER COLUMN "totalPrice" TYPE DECIMAL(14, 5);
    `);
  }
}

async function ensureJuridicoProcessosTables(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'juridico_processos')) return;

  console.warn(
    '[Schema] Tabelas de processos jurídicos ausentes — criando automaticamente. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.',
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "juridico_processos" (
      "id" TEXT NOT NULL,
      "externalId" TEXT NOT NULL,
      "numeroProcesso" TEXT NOT NULL,
      "tribunal" TEXT,
      "vara" TEXT,
      "reclamante" TEXT NOT NULL,
      "dataAudiencia" TEXT,
      "horario" TEXT,
      "presencial" TEXT,
      "statusProcesso" TEXT,
      "decisaoStf" TEXT,
      "polo" TEXT,
      "empresa" TEXT,
      "objeto" TEXT,
      "objeto2" TEXT,
      "contrato" TEXT,
      "funcao" TEXT,
      "regimeContratacao" TEXT,
      "periodo" TEXT,
      "periodoInicio" TEXT,
      "periodoFim" TEXT,
      "representanteAutor" TEXT,
      "advogadoId" TEXT,
      "advogado" TEXT,
      "acordo" TEXT,
      "valorCausa" DECIMAL(14, 2),
      "statusSentenca" TEXT,
      "valorSentenca" DECIMAL(14, 2),
      "valorRO" DECIMAL(14, 2),
      "valorRR" DECIMAL(14, 2),
      "valorCustas" DECIMAL(14, 2),
      "valorAcordo" DECIMAL(14, 2),
      "valorPagoSentenciado" DECIMAL(14, 2),
      "valorParcela" DECIMAL(14, 2),
      "valorPago" DECIMAL(14, 2),
      "numParcelas" INTEGER,
      "custas" DECIMAL(14, 2),
      "previdencia" DECIMAL(14, 2),
      "outrosGastos" DECIMAL(14, 2),
      "status" TEXT,
      "dataAcordo" TEXT,
      "dataAbertura" TEXT,
      "agravoInstrumento" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "juridico_processos_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "juridico_processos_externalId_key"
      ON "juridico_processos"("externalId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "juridico_processo_anexos" (
      "id" TEXT NOT NULL,
      "processoId" TEXT NOT NULL,
      "externalId" TEXT,
      "originalName" TEXT NOT NULL,
      "sourcePath" TEXT,
      "fileUrl" TEXT,
      "fileKey" TEXT,
      "mimeType" TEXT,
      "size" INTEGER,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "juridico_processo_anexos_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "juridico_processo_comprovantes" (
      "id" TEXT NOT NULL,
      "processoId" TEXT NOT NULL,
      "externalId" TEXT,
      "originalName" TEXT NOT NULL,
      "sourcePath" TEXT,
      "dataPagamento" TEXT,
      "fileUrl" TEXT,
      "fileKey" TEXT,
      "mimeType" TEXT,
      "size" INTEGER,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "juridico_processo_comprovantes_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "juridico_processo_anexos"
        ADD CONSTRAINT "juridico_processo_anexos_processoId_fkey"
        FOREIGN KEY ("processoId") REFERENCES "juridico_processos"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "juridico_processo_comprovantes"
        ADD CONSTRAINT "juridico_processo_comprovantes_processoId_fkey"
        FOREIGN KEY ("processoId") REFERENCES "juridico_processos"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureJuridicoProcessoAdvogadoColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'juridico_processos'))) return;
  if (await columnExists(prisma, 'juridico_processos', 'advogadoId')) return;
  console.warn('[Schema] Colunas juridico_processos.advogado ausentes — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "juridico_processos"
      ADD COLUMN IF NOT EXISTS "advogadoId" TEXT,
      ADD COLUMN IF NOT EXISTS "advogado" TEXT;
  `);
}

/**
 * Corrige drift conhecido entre Prisma schema e bancos de produção onde migrate deploy não aplicou tudo.
 * DDL idempotente (IF NOT EXISTS / duplicate_object).
 */
async function ensureUnaccentExtension(prisma: PrismaClient): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS unaccent`);
  } catch (e) {
    console.warn(
      '[Schema] Não foi possível criar a extensão unaccent (busca sem acento pode falhar):',
      e instanceof Error ? e.message : e
    );
  }
}

async function ensureOcsBoletoPixExtrasTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ocs_boleto_pix_extras" (
      "id" TEXT NOT NULL,
      "coligada" INTEGER NOT NULL,
      "idMov" INTEGER NOT NULL,
      "filial" INTEGER,
      "dataVencimento" DATE,
      "numeroNf" TEXT,
      "dataEmissaoNf" DATE,
      "updatedById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ocs_boleto_pix_extras_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ocs_boleto_pix_extras_coligada_idMov_key"
    ON "ocs_boleto_pix_extras"("coligada", "idMov");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ocs_boleto_pix_extras_idMov_idx"
    ON "ocs_boleto_pix_extras"("idMov");
  `);
}

/** OS (SE e Pasta) do diário de obra: a tabela vem das migrations; aqui só garante as colunas novas. */
async function ensureDiarioObraOsColumns(prisma: PrismaClient): Promise<void> {
  await prisma
    .$executeRawUnsafe(`ALTER TABLE "diarios_obra" ADD COLUMN IF NOT EXISTS "osDivSe" TEXT;`)
    .catch(() => undefined);
  await prisma
    .$executeRawUnsafe(`ALTER TABLE "diarios_obra" ADD COLUMN IF NOT EXISTS "osFolder" TEXT;`)
    .catch(() => undefined);
}

/** Número sequencial (#1, #2…) das medições de entrega: coluna, numeração das antigas e índice único. */
async function ensureMedicaoDisplayNumber(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'empreiteiro_daily_measurements'))) return;
  await prisma
    .$executeRawUnsafe(
      `ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "displayNumber" INTEGER;`,
    )
    .catch(() => undefined);
  await prisma
    .$executeRawUnsafe(
      `UPDATE "empreiteiro_daily_measurements" m
       SET "displayNumber" = n.rn + COALESCE((SELECT MAX("displayNumber") FROM "empreiteiro_daily_measurements"), 0)
       FROM (
         SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id) AS rn
         FROM "empreiteiro_daily_measurements" WHERE "displayNumber" IS NULL
       ) n
       WHERE m.id = n.id AND m."displayNumber" IS NULL;`,
    )
    .catch(() => undefined);
  await prisma
    .$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_displayNumber_key"
       ON "empreiteiro_daily_measurements"("displayNumber");`,
    )
    .catch(() => undefined);
}

async function ensureObrasTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "obras" (
      "id" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "contratoId" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "obras_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "obras" ADD COLUMN IF NOT EXISTS "contratoId" TEXT;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "obras_name_idx" ON "obras"("name");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "obras_isActive_idx" ON "obras"("isActive");
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "obras_contratoId_idx" ON "obras"("contratoId");
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "obras" ADD COLUMN IF NOT EXISTS "address" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "obras" ADD COLUMN IF NOT EXISTS "externalId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "obras_externalId_key" ON "obras"("externalId");
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "externalId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "contracts_externalId_key" ON "contracts"("externalId");
  `);

  // Remove obras órfãs antes de exigir FK (ambiente novo / dados de teste)
  await prisma.$executeRawUnsafe(`
    DELETE FROM "obras"
    WHERE "contratoId" IS NULL
       OR NOT EXISTS (SELECT 1 FROM "contracts" c WHERE c."id" = "obras"."contratoId");
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'obras' AND column_name = 'contratoId'
      ) AND NOT EXISTS (
        SELECT 1 FROM "obras" WHERE "contratoId" IS NULL
      ) THEN
        ALTER TABLE "obras" ALTER COLUMN "contratoId" SET NOT NULL;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'obras_contratoId_fkey'
      ) THEN
        ALTER TABLE "obras"
          ADD CONSTRAINT "obras_contratoId_fkey"
          FOREIGN KEY ("contratoId") REFERENCES "contracts"("id")
          ON DELETE RESTRICT ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
}

async function ensureEmpreiteirosTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiros" (
      "id" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "tradeName" TEXT,
      "documentKind" TEXT NOT NULL,
      "document" TEXT NOT NULL,
      "phone" TEXT NOT NULL,
      "specialty" TEXT NOT NULL,
      "contractId" TEXT NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "contactName" TEXT,
      "email" TEXT,
      "city" TEXT,
      "state" TEXT,
      "pixKey" TEXT,
      "bank" TEXT,
      "agency" TEXT,
      "account" TEXT,
      "startDate" TIMESTAMP(3),
      "endDate" TIMESTAMP(3),
      "photoUrl" TEXT,
      "photoKey" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiros_pkey" PRIMARY KEY ("id")
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiros_document_key" ON "empreiteiros"("document");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiros_name_idx" ON "empreiteiros"("name");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiros_isActive_idx" ON "empreiteiros"("isActive");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiros_contractId_idx" ON "empreiteiros"("contractId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiros_specialty_idx" ON "empreiteiros"("specialty");
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "bank" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "agency" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "account" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" DROP COLUMN IF EXISTS "bankDetails";
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "photoUrl" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "photoKey" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" DROP COLUMN IF EXISTS "notes";
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "files" JSONB NOT NULL DEFAULT '[]';
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "endDate" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "cpf" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ADD COLUMN IF NOT EXISTS "userId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE "empreiteiros"
    SET "cpf" = "document"
    WHERE "cpf" IS NULL
      AND "documentKind" = 'CPF'
      AND char_length("document") = 11;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiros_cpf_key" ON "empreiteiros"("cpf");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiros_userId_key" ON "empreiteiros"("userId");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiros_userId_fkey'
      ) THEN
        ALTER TABLE "empreiteiros"
          ADD CONSTRAINT "empreiteiros_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "users"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiros" ALTER COLUMN "contractId" DROP NOT NULL;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiros_contractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiros"
          ADD CONSTRAINT "empreiteiros_contractId_fkey"
          FOREIGN KEY ("contractId") REFERENCES "contracts"("id")
          ON DELETE RESTRICT ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_team_members" (
      "id" TEXT NOT NULL,
      "empreiteiroId" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "role" TEXT NOT NULL,
      "phone" TEXT,
      "document" TEXT,
      "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "photoUrl" TEXT,
      "photoKey" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiro_team_members_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_team_members_empreiteiroId_idx"
      ON "empreiteiro_team_members"("empreiteiroId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_team_members_name_idx"
      ON "empreiteiro_team_members"("name");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_team_members" ADD COLUMN IF NOT EXISTS "photoUrl" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_team_members" ADD COLUMN IF NOT EXISTS "photoKey" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_team_members" ADD COLUMN IF NOT EXISTS "files" JSONB NOT NULL DEFAULT '[]';
  `);
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiros" e
      SET "files" = COALESCE((
        SELECT jsonb_agg(f)
        FROM "empreiteiro_team_members" m,
             jsonb_array_elements(COALESCE(m."files", '[]'::jsonb)) AS f
        WHERE m."empreiteiroId" = e.id
          AND jsonb_typeof(COALESCE(m."files", '[]'::jsonb)) = 'array'
          AND jsonb_array_length(COALESCE(m."files", '[]'::jsonb)) > 0
      ), e."files")
      WHERE (e."files" IS NULL OR e."files" = '[]'::jsonb)
        AND EXISTS (
          SELECT 1
          FROM "empreiteiro_team_members" m
          WHERE m."empreiteiroId" = e.id
            AND jsonb_typeof(COALESCE(m."files", '[]'::jsonb)) = 'array'
            AND jsonb_array_length(COALESCE(m."files", '[]'::jsonb)) > 0
        );
    `);
  } catch {
    // Coluna/tabela antiga pode não existir ainda; o cadastro segue vazio.
  }
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_team_members_empreiteiroId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_team_members"
          ADD CONSTRAINT "empreiteiro_team_members_empreiteiroId_fkey"
          FOREIGN KEY ("empreiteiroId") REFERENCES "empreiteiros"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_contracts" (
      "id" TEXT NOT NULL,
      "empreiteiroId" TEXT NOT NULL,
      "contractId" TEXT NOT NULL,
      "startDate" TIMESTAMP(3),
      "endDate" TIMESTAMP(3),
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "note" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiro_contracts_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    DROP INDEX IF EXISTS "empreiteiro_contracts_empreiteiroId_contractId_key";
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contracts_empreiteiroId_idx"
      ON "empreiteiro_contracts"("empreiteiroId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contracts_contractId_idx"
      ON "empreiteiro_contracts"("contractId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contracts_isActive_idx"
      ON "empreiteiro_contracts"("isActive");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS';
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "name" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "description" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "plannedValue" DECIMAL(15, 2);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "costCenterId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "files" JSONB NOT NULL DEFAULT '[]'::jsonb;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ADD COLUMN IF NOT EXISTS "location" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contracts" ALTER COLUMN "contractId" DROP NOT NULL;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_contract_installments" (
      "id" TEXT NOT NULL,
      "empreiteiroContractId" TEXT NOT NULL,
      "number" INTEGER NOT NULL,
      "amount" DECIMAL(15, 2) NOT NULL,
      "dueDate" DATE,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "releasedAt" TIMESTAMP(3),
      "releasedBy" TEXT,
      "paidAt" TIMESTAMP(3),
      "paidBy" TEXT,
      "measurementId" TEXT,
      "note" TEXT,
      "proofFiles" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiro_contract_installments_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_contract_installments"
      ADD COLUMN IF NOT EXISTS "proofFiles" JSONB NOT NULL DEFAULT '[]'::jsonb;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiro_contract_installments_empreiteiroContractId_number_key"
      ON "empreiteiro_contract_installments"("empreiteiroContractId", "number");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contract_installments_empreiteiroContractId_idx"
      ON "empreiteiro_contract_installments"("empreiteiroContractId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contract_installments_status_idx"
      ON "empreiteiro_contract_installments"("status");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contract_installments_measurementId_idx"
      ON "empreiteiro_contract_installments"("measurementId");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contract_installments_empreiteiroContractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contract_installments"
          ADD CONSTRAINT "empreiteiro_contract_installments_empreiteiroContractId_fkey"
          FOREIGN KEY ("empreiteiroContractId") REFERENCES "empreiteiro_contracts"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contract_installments_measurementId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contract_installments"
          ADD CONSTRAINT "empreiteiro_contract_installments_measurementId_fkey"
          FOREIGN KEY ("measurementId") REFERENCES "empreiteiro_daily_measurements"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  // Equipe por contrato de serviço (turma daquele serviço).
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_team_members"
      ADD COLUMN IF NOT EXISTS "empreiteiroContractId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_team_members_empreiteiroContractId_idx"
      ON "empreiteiro_team_members"("empreiteiroContractId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_team_members" m
      SET "empreiteiroContractId" = c.id
      FROM (
        SELECT DISTINCT ON ("empreiteiroId") id, "empreiteiroId"
        FROM "empreiteiro_contracts"
        ORDER BY "empreiteiroId", "isActive" DESC, "createdAt" DESC
      ) c
      WHERE m."empreiteiroId" = c."empreiteiroId"
        AND m."empreiteiroContractId" IS NULL;
    `);
  } catch {
    // ignore
  }
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_team_members_empreiteiroContractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_team_members"
          ADD CONSTRAINT "empreiteiro_team_members_empreiteiroContractId_fkey"
          FOREIGN KEY ("empreiteiroContractId") REFERENCES "empreiteiro_contracts"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_contract_addenda" (
      "id" TEXT NOT NULL,
      "empreiteiroContractId" TEXT NOT NULL,
      "number" INTEGER NOT NULL,
      "reason" TEXT NOT NULL,
      "effectiveDate" DATE NOT NULL,
      "amount" DECIMAL(15, 2) NOT NULL,
      "servicesAdded" TEXT,
      "servicesRemoved" TEXT,
      "files" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "approvedByName" TEXT,
      "createdBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiro_contract_addenda_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "empreiteiro_contract_addenda_empreiteiroContractId_number_key"
      ON "empreiteiro_contract_addenda"("empreiteiroContractId", "number");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contract_addenda_empreiteiroContractId_idx"
      ON "empreiteiro_contract_addenda"("empreiteiroContractId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contract_addenda_effectiveDate_idx"
      ON "empreiteiro_contract_addenda"("effectiveDate");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contract_addenda_empreiteiroContractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contract_addenda"
          ADD CONSTRAINT "empreiteiro_contract_addenda_empreiteiroContractId_fkey"
          FOREIGN KEY ("empreiteiroContractId") REFERENCES "empreiteiro_contracts"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contracts_status_idx"
      ON "empreiteiro_contracts"("status");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_contracts_costCenterId_idx"
      ON "empreiteiro_contracts"("costCenterId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_contracts" ec
      SET "name" = COALESCE(NULLIF(ec."name", ''), c."name", 'Contrato de serviço')
      FROM "contracts" c
      WHERE ec."contractId" = c.id
        AND (ec."name" IS NULL OR ec."name" = '');
    `);
  } catch {
    // ignora
  }
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_contracts"
      SET "name" = 'Contrato de serviço'
      WHERE "name" IS NULL OR "name" = '';
    `);
  } catch {
    // ignora
  }
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "empreiteiro_contracts" ALTER COLUMN "name" SET NOT NULL;
    `);
  } catch {
    // pode falhar se ainda houver null
  }
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_contracts"
      SET "status" = CASE
        WHEN "isActive" = false AND ("status" IS NULL OR "status" = 'IN_PROGRESS') THEN 'COMPLETED'
        ELSE COALESCE(NULLIF("status", ''), 'IN_PROGRESS')
      END
      WHERE "status" IS NULL OR "status" = '';
    `);
  } catch {
    // coluna acabou de ser criada
  }
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contracts_empreiteiroId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contracts"
          ADD CONSTRAINT "empreiteiro_contracts_empreiteiroId_fkey"
          FOREIGN KEY ("empreiteiroId") REFERENCES "empreiteiros"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contracts_contractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contracts"
          DROP CONSTRAINT "empreiteiro_contracts_contractId_fkey";
      END IF;
      ALTER TABLE "empreiteiro_contracts"
        ADD CONSTRAINT "empreiteiro_contracts_contractId_fkey"
        FOREIGN KEY ("contractId") REFERENCES "contracts"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_contracts_costCenterId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_contracts"
          ADD CONSTRAINT "empreiteiro_contracts_costCenterId_fkey"
          FOREIGN KEY ("costCenterId") REFERENCES "cost_centers"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  // Backfill: vínculo atual do cadastro vira o primeiro contrato de serviço.
  try {
    await prisma.$executeRawUnsafe(`
      INSERT INTO "empreiteiro_contracts" (
        "id", "empreiteiroId", "name", "contractId", "startDate", "endDate", "isActive", "status", "createdAt", "updatedAt"
      )
      SELECT
        md5(e.id || ':' || e."contractId"),
        e.id,
        COALESCE(c."name", 'Contrato de serviço'),
        e."contractId",
        e."startDate",
        e."endDate",
        true,
        'IN_PROGRESS',
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      FROM "empreiteiros" e
      LEFT JOIN "contracts" c ON c.id = e."contractId"
      WHERE e."contractId" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "empreiteiro_contracts" x
          WHERE x."empreiteiroId" = e.id
        );
    `);
  } catch {
    // Tabela contracts pode não existir em ambientes mínimos.
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_daily_measurements" (
      "id" TEXT NOT NULL,
      "empreiteiroId" TEXT NOT NULL,
      "workDate" DATE NOT NULL,
      "description" TEXT NOT NULL,
      "confirmedBy" TEXT,
      "quantity" DECIMAL(12, 2),
      "unit" TEXT,
      "photos" JSONB NOT NULL DEFAULT '[]',
      "createdBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "empreiteiro_daily_measurements_pkey" PRIMARY KEY ("id")
    );
  `);
  // Antes: 1 medição/dia/empreita. Agora: 1 medição/dia/contrato de serviço.
  await prisma.$executeRawUnsafe(`
    DROP INDEX IF EXISTS "empreiteiro_daily_measurements_empreiteiroId_workDate_key";
  `);
  await prisma.$executeRawUnsafe(`
    DROP INDEX IF EXISTS "empreiteiro_daily_measurements_empreiteiroId_workDate_contractId_key";
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "empreiteiroContractId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_empreiteiroContractId_idx"
      ON "empreiteiro_daily_measurements"("empreiteiroContractId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_daily_measurements" m
      SET "empreiteiroContractId" = ec.id
      FROM "empreiteiro_contracts" ec
      WHERE m."empreiteiroContractId" IS NULL
        AND m."empreiteiroId" = ec."empreiteiroId"
        AND m."contractId" IS NOT NULL
        AND m."contractId" = ec."contractId";
    `);
  } catch {
    // ignora
  }
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_daily_measurements" m
      SET "empreiteiroContractId" = (
        SELECT ec.id FROM "empreiteiro_contracts" ec
        WHERE ec."empreiteiroId" = m."empreiteiroId"
        ORDER BY ec."isActive" DESC, ec."createdAt" ASC
        LIMIT 1
      )
      WHERE m."empreiteiroContractId" IS NULL;
    `);
  } catch {
    // ignora
  }
  await prisma.$executeRawUnsafe(`
    DROP INDEX IF EXISTS "empreiteiro_daily_measurements_empreiteiroId_workDate_empreiteiroContractId_key";
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_empreiteiroId_workDate_empreiteiroContractId_idx"
      ON "empreiteiro_daily_measurements"("empreiteiroId", "workDate", "empreiteiroContractId");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_daily_measurements_empreiteiroContractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_daily_measurements"
          ADD CONSTRAINT "empreiteiro_daily_measurements_empreiteiroContractId_fkey"
          FOREIGN KEY ("empreiteiroContractId") REFERENCES "empreiteiro_contracts"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_empreiteiroId_idx"
      ON "empreiteiro_daily_measurements"("empreiteiroId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_workDate_idx"
      ON "empreiteiro_daily_measurements"("workDate");
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "confirmedBy" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "contractId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_contractId_idx"
      ON "empreiteiro_daily_measurements"("contractId");
  `);
  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "empreiteiro_daily_measurements" m
      SET "contractId" = e."contractId"
      FROM "empreiteiros" e
      WHERE m."empreiteiroId" = e.id
        AND m."contractId" IS NULL
        AND e."contractId" IS NOT NULL;
    `);
  } catch {
    // ignora se coluna/tabela ainda não existirem
  }
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_daily_measurements_contractId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_daily_measurements"
          ADD CONSTRAINT "empreiteiro_daily_measurements_contractId_fkey"
          FOREIGN KEY ("contractId") REFERENCES "contracts"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "teamPhoto" JSONB;
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'SUBMITTED';
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "returnedBy" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "returnedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "correctionNote" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "empreiteiro_daily_measurements" ADD COLUMN IF NOT EXISTS "executedAmount" DECIMAL(15,2);
  `);
  // Migra baixas antigas: valor da parcela que foi liberada pela medição → executado.
  await prisma.$executeRawUnsafe(`
    UPDATE "empreiteiro_daily_measurements" m
    SET "executedAmount" = i.amount
    FROM "empreiteiro_contract_installments" i
    WHERE i."measurementId" = m.id
      AND UPPER(COALESCE(m.status, '')) = 'APPROVED'
      AND m."executedAmount" IS NULL
      AND i.amount IS NOT NULL;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurements_status_idx"
      ON "empreiteiro_daily_measurements"("status");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_daily_measurements_empreiteiroId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_daily_measurements"
          ADD CONSTRAINT "empreiteiro_daily_measurements_empreiteiroId_fkey"
          FOREIGN KEY ("empreiteiroId") REFERENCES "empreiteiros"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "empreiteiro_daily_measurement_workers" (
      "id" TEXT NOT NULL,
      "measurementId" TEXT NOT NULL,
      "teamMemberId" TEXT,
      "name" TEXT NOT NULL,
      "role" TEXT NOT NULL,
      CONSTRAINT "empreiteiro_daily_measurement_workers_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurement_workers_measurementId_idx"
      ON "empreiteiro_daily_measurement_workers"("measurementId");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "empreiteiro_daily_measurement_workers_teamMemberId_idx"
      ON "empreiteiro_daily_measurement_workers"("teamMemberId");
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_daily_measurement_workers_measurementId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_daily_measurement_workers"
          ADD CONSTRAINT "empreiteiro_daily_measurement_workers_measurementId_fkey"
          FOREIGN KEY ("measurementId") REFERENCES "empreiteiro_daily_measurements"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'empreiteiro_daily_measurement_workers_teamMemberId_fkey'
      ) THEN
        ALTER TABLE "empreiteiro_daily_measurement_workers"
          ADD CONSTRAINT "empreiteiro_daily_measurement_workers_teamMemberId_fkey"
          FOREIGN KEY ("teamMemberId") REFERENCES "empreiteiro_team_members"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    EXCEPTION WHEN others THEN
      NULL;
    END $$;
  `);
}

async function ensureUserContractReunioesColumn(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'user_contract_permissions'))) return;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessReunioes" BOOLEAN NOT NULL DEFAULT false;`
  );
}

async function ensureUserContractPleitosFaturamentoColumns(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'user_contract_permissions'))) return;
  const existing = await prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = 'user_contract_permissions' AND column_name = 'accessPleitos'`
  );
  const pleitosJaExistia = existing.length > 0;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessPleitos" BOOLEAN NOT NULL DEFAULT true;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessFaturamento" BOOLEAN NOT NULL DEFAULT true;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessResumo" BOOLEAN NOT NULL DEFAULT true;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessFluig" BOOLEAN NOT NULL DEFAULT false;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessObras" BOOLEAN NOT NULL DEFAULT false;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessEmpreiteiros" BOOLEAN NOT NULL DEFAULT false;`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessComprador" BOOLEAN NOT NULL DEFAULT false;`
  );
  if (!pleitosJaExistia) {
    // Pleitos seguia O.S.: preserva o acesso atual na primeira criação da coluna.
    await prisma.$executeRawUnsafe(
      `UPDATE "user_contract_permissions" SET "accessPleitos" = "accessOrdemServico";`
    );
  }
}

async function ensureUserContractLiberadoColumn(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'user_contract_permissions'))) return;
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "user_contract_permissions" ADD COLUMN IF NOT EXISTS "accessLiberado" BOOLEAN NOT NULL DEFAULT true;`
  );
}

async function addFkIfMissing(
  prisma: PrismaClient,
  table: string,
  constraint: string,
  sql: string
): Promise<void> {
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${constraint}') THEN
        ALTER TABLE "${table}" ${sql};
      END IF;
    END $$;
  `);
}

async function ensureUserAccessJunctionTable(
  prisma: PrismaClient,
  opts: {
    table: string;
    secondCol: 'contractId' | 'costCenterId';
    secondTable: 'contracts' | 'cost_centers';
  }
): Promise<void> {
  const { table, secondCol, secondTable } = opts;
  if (!(await tableExists(prisma, table))) {
    console.warn(`[Schema] Tabela ${table} ausente — criando automaticamente.`);
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${table}" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "${secondCol}" TEXT NOT NULL,
      "updatedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "${table}_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "${table}_userId_${secondCol}_key" ON "${table}"("userId", "${secondCol}");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "${table}_userId_idx" ON "${table}"("userId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "${table}_${secondCol}_idx" ON "${table}"("${secondCol}");`
  );

  await addFkIfMissing(
    prisma,
    table,
    `${table}_userId_fkey`,
    `ADD CONSTRAINT "${table}_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`
  );
  await addFkIfMissing(
    prisma,
    table,
    `${table}_${secondCol}_fkey`,
    `ADD CONSTRAINT "${table}_${secondCol}_fkey" FOREIGN KEY ("${secondCol}") REFERENCES "${secondTable}"("id") ON DELETE CASCADE ON UPDATE CASCADE`
  );
  await addFkIfMissing(
    prisma,
    table,
    `${table}_updatedBy_fkey`,
    `ADD CONSTRAINT "${table}_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE`
  );
}

async function ensurePermissionAccessTables(prisma: PrismaClient): Promise<void> {
  await ensureUserAccessJunctionTable(prisma, {
    table: 'user_restricted_dp_approval_cost_centers',
    secondCol: 'costCenterId',
    secondTable: 'cost_centers',
  });
  await ensureUserAccessJunctionTable(prisma, {
    table: 'user_dp_request_view_cost_centers',
    secondCol: 'costCenterId',
    secondTable: 'cost_centers',
  });
  await ensureUserAccessJunctionTable(prisma, {
    table: 'user_espelho_nf_approval_cost_centers',
    secondCol: 'costCenterId',
    secondTable: 'cost_centers',
  });
  await ensureUserAccessJunctionTable(prisma, {
    table: 'user_orcamento_unlock_cost_centers',
    secondCol: 'costCenterId',
    secondTable: 'cost_centers',
  });
  await ensureUserAccessJunctionTable(prisma, {
    table: 'user_fd_approval_contracts',
    secondCol: 'contractId',
    secondTable: 'contracts',
  });

  if (await tableExists(prisma, 'user_dp_approval_contracts')) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "user_dp_approval_contracts" ADD COLUMN IF NOT EXISTS "allowedSectors" JSONB NOT NULL DEFAULT '[]';`
    );
  }
  if (await tableExists(prisma, 'user_restricted_dp_approval_cost_centers')) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "user_restricted_dp_approval_cost_centers" ADD COLUMN IF NOT EXISTS "allowedSectors" JSONB NOT NULL DEFAULT '[]';`
    );
  }

  if (await tableExists(prisma, 'position_permission_templates')) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "restrictedDpApprovalCostCenterIds" JSONB NOT NULL DEFAULT '[]';`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "dpRequestViewCostCenterIds" JSONB NOT NULL DEFAULT '[]';`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "espelhoNfApprovalCostCenterIds" JSONB NOT NULL DEFAULT '[]';`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "fdApprovalContractIds" JSONB NOT NULL DEFAULT '[]';`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "dpApprovalContractSectors" JSONB NOT NULL DEFAULT '{}';`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "position_permission_templates" ADD COLUMN IF NOT EXISTS "restrictedDpApprovalCostCenterSectors" JSONB NOT NULL DEFAULT '{}';`
    );
  }
}

async function ensureQuoteMapDiscountColumns(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'quote_map_suppliers')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "quote_map_suppliers"
      ADD COLUMN IF NOT EXISTS "discount" DECIMAL(12,2) NOT NULL DEFAULT 0;
    `);
  }
  if (await tableExists(prisma, 'purchase_orders')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "purchase_orders"
      ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(15,2) NOT NULL DEFAULT 0;
    `);
  }
}

async function ensureCaixinhaPurchasesTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'caixinha_purchases')) {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "caixinha_purchases"
      ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PENDENTE';
    `);
    return;
  }

  console.warn(
    '[Schema] Tabela caixinha_purchases ausente — criando automaticamente. ' +
      'Prefira: cd apps/backend && npx prisma migrate deploy.'
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "caixinha_purchases" (
      "id" TEXT NOT NULL,
      "filledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "personName" TEXT NOT NULL,
      "personUserId" TEXT,
      "osNumber" TEXT,
      "contractId" TEXT,
      "contractName" TEXT,
      "obraId" TEXT,
      "obraName" TEXT,
      "caixinha" TEXT NOT NULL,
      "purchaseDate" TIMESTAMP(3),
      "storeName" TEXT,
      "invoiceNumber" TEXT,
      "amount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
      "notes" TEXT,
      "invoicePdfUrl" TEXT,
      "invoicePdfName" TEXT,
      "status" TEXT NOT NULL DEFAULT 'PENDENTE',
      "createdById" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "caixinha_purchases_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "caixinha_purchases_filledAt_idx"
    ON "caixinha_purchases"("filledAt");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "caixinha_purchases_caixinha_idx"
    ON "caixinha_purchases"("caixinha");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "caixinha_purchases_createdById_idx"
    ON "caixinha_purchases"("createdById");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "caixinha_purchases_personName_idx"
    ON "caixinha_purchases"("personName");
  `);
}

async function ensurePunchPocColumns(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'company_settings')) {
    if (!(await columnExists(prisma, 'company_settings', 'requireFaceMatch'))) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "company_settings" ADD COLUMN IF NOT EXISTS "requireFaceMatch" BOOLEAN NOT NULL DEFAULT false;`
      );
    }
    if (!(await columnExists(prisma, 'company_settings', 'requirePunchQr'))) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "company_settings" ADD COLUMN IF NOT EXISTS "requirePunchQr" BOOLEAN NOT NULL DEFAULT false;`
      );
    }
  }

  if (!(await tableExists(prisma, 'time_records'))) return;
  const punchCols: Array<[string, string]> = [
    ['faceMatchStatus', 'TEXT'],
    ['faceMatchSimilarity', 'DOUBLE PRECISION'],
    ['punchQrToken', 'TEXT'],
    ['punchLocationId', 'TEXT'],
    ['punchLocationName', 'TEXT'],
  ];
  for (const [name, type] of punchCols) {
    if (!(await columnExists(prisma, 'time_records', name))) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "time_records" ADD COLUMN IF NOT EXISTS "${name}" ${type};`
      );
    }
  }
}

/** Até 3 mensagens fixadas por conversa (migração 20261212160000_chat_pinned_messages). */
async function ensureChatPinnedMessagesTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'chat_pinned_messages')) return;
  if (!(await tableExists(prisma, 'chats')) || !(await tableExists(prisma, 'messages'))) return;
  console.warn('[Schema] Tabela chat_pinned_messages ausente — criando.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "chat_pinned_messages" (
      "id" TEXT NOT NULL,
      "chatId" TEXT NOT NULL,
      "messageId" TEXT NOT NULL,
      "pinnedById" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "chat_pinned_messages_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "chat_pinned_messages_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "chats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "chat_pinned_messages_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "chat_pinned_messages_chatId_messageId_key" ON "chat_pinned_messages"("chatId", "messageId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "chat_pinned_messages_chatId_idx" ON "chat_pinned_messages"("chatId");`
  );
  await prisma.$executeRawUnsafe(`
    INSERT INTO "chat_pinned_messages" ("id", "chatId", "messageId", "createdAt")
    SELECT 'pin_' || c."id", c."id", c."pinnedMessageId", CURRENT_TIMESTAMP
    FROM "chats" c
    WHERE c."pinnedMessageId" IS NOT NULL
    ON CONFLICT ("chatId", "messageId") DO NOTHING;
  `);
}

async function ensureFuelWeeklyQuotaColumns(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "weeklyFuelTankQuota" DECIMAL(6,2);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "company_settings" ADD COLUMN IF NOT EXISTS "fuelTankPriceReais" DECIMAL(10,2) NOT NULL DEFAULT 350;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "fuelQuotaParentContractId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "fuelQuotaUrgencyReais" DECIMAL(12,2);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "fuelQuotaUrgencyWeekStart" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "fuel_refuel_requests" ADD COLUMN IF NOT EXISTS "releasedAmountReais" DECIMAL(12,2);
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "fuel_refuel_requests" ADD COLUMN IF NOT EXISTS "refuelCheckRemindedAt" TIMESTAMP(3);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "fuel_quota_urgency_weeks" (
      "contractId" TEXT NOT NULL,
      "weekStart" DATE NOT NULL,
      "amountReais" DECIMAL(12,2) NOT NULL,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "fuel_quota_urgency_weeks_pkey" PRIMARY KEY ("contractId", "weekStart")
    );
  `);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "fuel_quota_urgency_weeks" ("contractId", "weekStart", "amountReais", "updatedAt")
    SELECT id,
           ("fuelQuotaUrgencyWeekStart")::date,
           "fuelQuotaUrgencyReais",
           CURRENT_TIMESTAMP
    FROM "contracts"
    WHERE "fuelQuotaUrgencyReais" > 0
      AND "fuelQuotaUrgencyWeekStart" IS NOT NULL
    ON CONFLICT ("contractId", "weekStart")
    DO UPDATE SET "amountReais" = EXCLUDED."amountReais",
                  "updatedAt" = CURRENT_TIMESTAMP;
  `);
}

async function repairInflatedFuelLiters(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'fuel_refuel_requests'))) return;
  if (!(await columnExists(prisma, 'fuel_refuel_requests', 'litersRefueled'))) return;

  // Ponto tratado como milhar (ex.: 14.947 → 14947). Corrige dividindo por 1000.
  const result = await prisma.$executeRawUnsafe(`
    UPDATE "fuel_refuel_requests"
    SET
      "litersRefueled" = ROUND(("litersRefueled"::numeric / 1000), 3),
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "litersRefueled" IS NOT NULL
      AND "litersRefueled"::numeric >= 1000
      AND ("litersRefueled"::numeric / 1000) <= 500
  `);
  if (typeof result === 'number' && result > 0) {
    console.warn(
      `[Schema] Corrigidos ${result} abastecimento(s) com litros inflados (ponto interpretado como milhar).`,
    );
  }
}

export async function ensureConstructionMaterialTotvsIdPrd(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'construction_materials'))) return;
  if (await columnExists(prisma, 'construction_materials', 'totvsIdPrd')) return;
  console.warn('[Schema] Coluna totvsIdPrd em construction_materials ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "construction_materials"
      ADD COLUMN IF NOT EXISTS "totvsIdPrd" INTEGER;
  `);
}

/** Média OC TOTVS (últimas 10) — fallback da média paga local. */
export async function ensureConstructionMaterialTotvsAvgPaid(prisma: PrismaClient): Promise<void> {
  if (!(await tableExists(prisma, 'construction_materials'))) return;
  if (await columnExists(prisma, 'construction_materials', 'totvsAvgPaidUnitPrice')) return;
  console.warn('[Schema] Coluna totvsAvgPaidUnitPrice em construction_materials ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "construction_materials"
      ADD COLUMN IF NOT EXISTS "totvsAvgPaidUnitPrice" DECIMAL(12, 2);
  `);
}

/** Coluna origin em suppliers: LOCAL (Conecta) vs TOTVS (RM). */
export async function ensureSupplierOriginColumn(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "suppliers"
      ADD COLUMN IF NOT EXISTS "origin" TEXT NOT NULL DEFAULT 'LOCAL';
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "suppliers_origin_idx" ON "suppliers"("origin");
  `);
  // Códigos RM costumam vir com 9 dígitos (zeros à esquerda) — marca como TOTVS
  await prisma.$executeRawUnsafe(`
    UPDATE "suppliers"
    SET "origin" = 'TOTVS'
    WHERE "origin" = 'LOCAL'
      AND code ~ '^[0-9]{9}$';
  `);
}

async function ensureStockLocationCostCenter(prisma: PrismaClient): Promise<void> {
  if (await columnExists(prisma, 'stock_locations', 'costCenterId')) return;
  console.warn('[Schema] Coluna stock_locations.costCenterId ausente — adicionando.');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "stock_locations" ADD COLUMN IF NOT EXISTS "costCenterId" TEXT;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "stock_locations_costCenterId_idx" ON "stock_locations"("costCenterId");
  `);
}

export async function ensureStockLocationsTable(prisma: PrismaClient): Promise<void> {
  if (await tableExists(prisma, 'stock_locations')) {
    await ensureStockLocationCostCenter(prisma);
    return;
  }
  console.warn('[Schema] Tabela stock_locations ausente — criando automaticamente.');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "stock_locations" (
      "id" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "polo" TEXT,
      "filial" INTEGER NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "stock_locations_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "stock_locations_filial_code_key"
    ON "stock_locations"("filial", "code");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "stock_locations_code_idx" ON "stock_locations"("code");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "stock_locations_filial_idx" ON "stock_locations"("filial");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "stock_locations_isActive_idx" ON "stock_locations"("isActive");
  `);
  await ensureStockLocationCostCenter(prisma);
}

export async function ensureProductionSchema(prisma: PrismaClient): Promise<void> {
  try {
    await ensureUnaccentExtension(prisma);
    await ensureEmployeePhoneColumn(prisma);
    await ensureVehicleReservationSourceWhatsAppPhone(prisma);
    await ensureVehicleReservationBaixaCheckRemindedAt(prisma);
    await ensureMaterialRequestItemInReviewStatus(prisma);
    await ensureUserProfileSetupColumn(prisma);
    await ensureContractAddendaTable(prisma);
    await ensureContractBillingImportWithoutOsPleito(prisma);
    await ensureContractOrcafascioClientId(prisma);
    await ensureContractDefaultBdiDiscount(prisma);
    await ensureContractDefaultReajustes(prisma);
    await ensureContractDefaultTituloFundo(prisma);
    await ensureAppFeedbackTable(prisma);
    await ensurePleitoBudgetAdditives(prisma);
    await ensurePleitoBudgetComplement(prisma);
    await ensurePleitoRevisoesExtras(prisma);
    await ensureDpRequestMaterialLimpeza(prisma);
    await ensurePushVoipTokens(prisma);
    await ensureControladoriaTvPinTable(prisma);
    await ensureOrcamentoCaixaEntrada(prisma);
    await ensureMcpOauthSchema(prisma);
    await ensurePleitoBudgetValueConfirmed(prisma);
    await ensurePleitoObra(prisma);
    await ensurePleitoOsTemporaria(prisma);
    await ensurePleitoOsTemporariasAnteriores(prisma);
    await ensureQuoteMapDrafts(prisma);
    await ensureMaterialRequestCorrectionLogs(prisma);
    await ensureMaterialRequestItemCorrectionReviews(prisma);
    await ensurePaymentConditionFromTotvs(prisma);
    await ensureMaterialRequestObservacaoSolicitante(prisma);
    await ensureMetricasPreviaFolhaSnapshot(prisma);
    await ensureMetricasAgendaPagamentosSnapshot(prisma);
    await ensureGastosOperacionaisNaturezasConfig(prisma);
    await ensureMaterialRequestColumns(prisma);
    await ensureMaterialRequestItemColumns(prisma);
    await ensureUserReleasedIdentityColumns(prisma);
    await ensureMaterialRequestCommentsTable(prisma);
    await ensurePurchaseOrderCommentsTable(prisma);
    await ensureDemandSheetApprovals(prisma);
    await ensureDemandSheetPurchaseCancelled(prisma);
    await ensureEspelhoNfMirrorApprovalColumns(prisma);
    await ensureEspelhoNfMirrorFinalizationColumns(prisma);
    await ensureDemandSheetItensPedidos(prisma);
    await ensureDemandSheetDisplayNumber(prisma);
    await ensurePurchaseOrderStageApprovals(prisma);
    await ensurePurchaseOrderAttachmentsColumn(prisma);
    await ensurePurchaseOrderTotvsFields(prisma);
    await ensureUserTotvsCredentialsTable(prisma);
    await ensureContractBillingMeasurementColumns(prisma);
    await ensureConstructionMaterialTotvsIdPrd(prisma);
    await ensureConstructionMaterialTotvsAvgPaid(prisma);
    await ensureStockLocationsTable(prisma);
    await ensureSupplierOriginColumn(prisma);
    await ensureFinancialControlAguardarPagamentoStatus(prisma);
    await ensureFinancialControlLancadoStatus(prisma);
    await ensureMaterialDeliveryShortfallCancelado(prisma);
    await ensureMaterialDeliveryReceiptFields(prisma);
    await ensureFinancialControlNfNumberColumn(prisma);
    await ensureFinancialControlAttachmentsColumn(prisma);
    await ensureFinancialControlApplicationTypeColumn(prisma);
    await ensureDpRequestTypeAdmAsos(prisma);
    await ensureDpRequestAccountingDirectEnums(prisma);
    await ensureLicitacoesTables(prisma);
    await ensureLicitacaoColumns(prisma);
    await ensureLicitacaoRegiaoAceitesTable(prisma);
    await ensureLicitacaoRegiaoRejeitesTable(prisma);
    await ensureLicitacaoRegiaoManuaisTable(prisma);
    await ensurePncpEnviadosAnaliseTable(prisma);
    await ensurePncpRejeitadosTable(prisma);
    await ensurePncpKeywordsCustomTable(prisma);
    await ensurePncpNumeroCompraColumn(prisma);
    await ensureLicitacaoRegiaoSheetRowsTable(prisma);
    await ensureBancoCatsServicosTable(prisma);
    await ensureLicitacaoConfigTable(prisma);
    await ensureLicitacaoOrcamentosTable(prisma);
    await ensurePncpTables(prisma);
    await ensureDpContabilidadeTables(prisma);
    await ensureControleGeralTetoOrcamentarioTable(prisma);
    await ensureDriveStarTrashColumns(prisma);
    await ensureDriveFolderAppearanceColumns(prisma);
    await ensureUserActivityTracking(prisma);
    await ensureUserContractReunioesColumn(prisma);
    await ensureUserContractPleitosFaturamentoColumns(prisma);
    await ensureUserContractLiberadoColumn(prisma);
    await ensurePermissionAccessTables(prisma);
    await ensureAuditLogTracking(prisma);
    await ensureQuoteMapUnitPricePrecision(prisma);
    await ensureToolRentalRequestsSchema(prisma);
    await ensureGestaoOsSchema(prisma);
    await ensureTrilha1Schema(prisma);
    await ensureTrilha2Schema(prisma);
    await ensurePleitoNumeroSchema(prisma);
    await ensureIdsFixosDasListas(prisma);
    await ensurePunchPocColumns(prisma);
    await ensureSupportTicketsSchema(prisma);
    await ensureFluigDatasetMirrorSchema(prisma);
    await ensureFluigRequestLogTable(prisma);
    await ensureJuridicoProcessosTables(prisma);
    await ensureJuridicoProcessoAdvogadoColumns(prisma);
    await ensureOcsBoletoPixExtrasTable(prisma);
    await ensureObrasTable(prisma);
    await ensureDiarioObraOsColumns(prisma);
    await ensureEmpreiteirosTable(prisma);
    await ensureMedicaoDisplayNumber(prisma);
    await ensureCaixinhaPurchasesTable(prisma);
    await ensureCaixinhaAccountsTable(prisma);
    await ensureQuoteMapDiscountColumns(prisma);
    await repairInflatedFuelLiters(prisma);
    await ensureFuelWeeklyQuotaColumns(prisma);
    await ensureChatPinnedMessagesTable(prisma);
    console.log('[Schema] Verificação de tabelas/colunas críticas concluída.');
  } catch (e) {
    console.error('[Schema] Falha ao garantir esquema de produção:', e);
  }
}
