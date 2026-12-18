import type { PrismaClient } from '@prisma/client';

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

/**
 * Garante tabelas de Gestão de OS (manutenção predial + cadastros).
 * Idempotente — seguro em bootstrap de produção/dev.
 */
export async function ensureGestaoOsSchema(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsMaintenanceType" AS ENUM ('CORRECTIVE', 'PREVENTIVE', 'PREDICTIVE');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsStatus" AS ENUM (
        'OPEN', 'UNDER_REVIEW', 'APPROVED', 'SAFETY_CHECK', 'IN_PROGRESS',
        'WAITING_PARTS', 'COMPLETED', 'REWORK', 'CLOSED', 'CANCELLED'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TYPE "GestaoOsStatus" ADD VALUE IF NOT EXISTS 'SAFETY_CHECK'`
    );
  } catch {
    /* valor já existe ou o tipo acabou de ser criado com SAFETY_CHECK */
  }
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TYPE "GestaoOsStatus" ADD VALUE IF NOT EXISTS 'REWORK'`
    );
  } catch {
    /* valor já existe ou o tipo acabou de ser criado com REWORK */
  }
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsProfile" AS ENUM ('REQUESTER', 'MANAGER', 'TECHNICIAN', 'ADMIN');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_settings" (
      "id" TEXT PRIMARY KEY DEFAULT 'default',
      "nextOsNumber" INTEGER NOT NULL DEFAULT 1,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "gestao_os_settings" ("id", "nextOsNumber", "updatedAt")
    VALUES ('default', 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("id") DO NOTHING;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_companies" (
      "id" TEXT PRIMARY KEY,
      "name" TEXT NOT NULL,
      "tradeName" TEXT,
      "document" TEXT,
      "code" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_branches" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT NOT NULL REFERENCES "gestao_os_companies"("id") ON DELETE CASCADE,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "address" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_providers" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL,
      "name" TEXT NOT NULL,
      "document" TEXT,
      "specialty" TEXT,
      "contactName" TEXT,
      "phone" TEXT,
      "email" TEXT,
      "notes" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Cronograma, evolução física e medições da OS (requisito 29).
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "commitmentId" TEXT;`
  );
  for (const col of ['schedule', 'scheduleLog', 'measurements']) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_work_orders" ADD COLUMN IF NOT EXISTS "${col}" JSONB;`
    );
  }

  // Rede credenciada (requisito 23): dados completos e situação cadastral.
  for (const [col, type] of [["tradeName","TEXT"],["street","TEXT"],["streetNumber","TEXT"],["district","TEXT"],["city","TEXT"],["state","TEXT"],["zipCode","TEXT"],["responsibleName","TEXT"],["specialtyIds","JSONB"],["statusLog","JSONB"]]) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_providers" ADD COLUMN IF NOT EXISTS "${col}" ${type};`
    );
  }
  if (!(await columnExists(prisma, 'gestao_os_providers', 'status'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_providers" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE';`
    );
    await prisma.$executeRawUnsafe(
      `UPDATE "gestao_os_providers" SET "status" = 'INACTIVE' WHERE "isActive" = false;`
    );
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_service_categories" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "description" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_memberships" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT NOT NULL REFERENCES "gestao_os_companies"("id") ON DELETE CASCADE,
      "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "profile" "GestaoOsProfile" NOT NULL DEFAULT 'REQUESTER',
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_buildings" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL,
      "branchId" TEXT REFERENCES "gestao_os_branches"("id") ON DELETE SET NULL,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  if (!(await columnExists(prisma, 'gestao_os_buildings', 'companyId'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_buildings" ADD COLUMN "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL;`
    );
  }
  if (!(await columnExists(prisma, 'gestao_os_buildings', 'branchId'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_buildings" ADD COLUMN "branchId" TEXT REFERENCES "gestao_os_branches"("id") ON DELETE SET NULL;`
    );
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_sectors" (
      "id" TEXT PRIMARY KEY,
      "buildingId" TEXT NOT NULL REFERENCES "gestao_os_buildings"("id") ON DELETE CASCADE,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_places" (
      "id" TEXT PRIMARY KEY,
      "sectorId" TEXT NOT NULL REFERENCES "gestao_os_sectors"("id") ON DELETE CASCADE,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_assets" (
      "id" TEXT PRIMARY KEY,
      "placeId" TEXT NOT NULL REFERENCES "gestao_os_places"("id") ON DELETE CASCADE,
      "name" TEXT NOT NULL,
      "code" TEXT,
      "category" TEXT,
      "qrToken" TEXT NOT NULL UNIQUE,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  if (!(await columnExists(prisma, 'gestao_os_assets', 'qrToken'))) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "gestao_os_assets" ADD COLUMN "qrToken" TEXT;`);
    await prisma.$executeRawUnsafe(`
      UPDATE "gestao_os_assets"
      SET "qrToken" = replace(gen_random_uuid()::text, '-', '')
      WHERE "qrToken" IS NULL OR "qrToken" = '';
    `);
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_assets_qrToken_key" ON "gestao_os_assets"("qrToken");`
    );
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_work_orders" (
      "id" TEXT PRIMARY KEY,
      "displayNumber" INTEGER NOT NULL UNIQUE,
      "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL,
      "status" "GestaoOsStatus" NOT NULL DEFAULT 'OPEN',
      "priority" "GestaoOsPriority" NOT NULL DEFAULT 'MEDIUM',
      "maintenanceType" "GestaoOsMaintenanceType",
      "category" TEXT NOT NULL,
      "description" TEXT NOT NULL,
      "buildingId" TEXT REFERENCES "gestao_os_buildings"("id") ON DELETE SET NULL,
      "sectorId" TEXT REFERENCES "gestao_os_sectors"("id") ON DELETE SET NULL,
      "placeId" TEXT REFERENCES "gestao_os_places"("id") ON DELETE SET NULL,
      "assetId" TEXT REFERENCES "gestao_os_assets"("id") ON DELETE SET NULL,
      "providerId" TEXT REFERENCES "gestao_os_providers"("id") ON DELETE SET NULL,
      "locationLabel" TEXT,
      "requesterId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
      "assigneeId" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
      "providerName" TEXT,
      "attachments" JSONB,
      "cancelReason" TEXT,
      "completionNote" TEXT,
      "rating" INTEGER,
      "ratingComment" TEXT,
      "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "approvedAt" TIMESTAMP(3),
      "startedAt" TIMESTAMP(3),
      "completedAt" TIMESTAMP(3),
      "closedAt" TIMESTAMP(3),
      "cancelledAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  if (!(await columnExists(prisma, 'gestao_os_work_orders', 'companyId'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_work_orders" ADD COLUMN "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL;`
    );
  }
  if (!(await columnExists(prisma, 'gestao_os_work_orders', 'providerId'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_work_orders" ADD COLUMN "providerId" TEXT REFERENCES "gestao_os_providers"("id") ON DELETE SET NULL;`
    );
  }
  if (!(await columnExists(prisma, 'gestao_os_work_orders', 'osNumber'))) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "gestao_os_work_orders" ADD COLUMN "osNumber" INTEGER;`);
    // Registros já avançados no fluxo passam a ter OS = número antigo.
    await prisma.$executeRawUnsafe(`
      UPDATE "gestao_os_work_orders"
      SET "osNumber" = "displayNumber"
      WHERE "osNumber" IS NULL AND "status" <> 'OPEN';
    `);
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_work_orders_osNumber_key" ON "gestao_os_work_orders"("osNumber");`
    );
  }

  // Separa numeração de chamado (displayNumber) da numeração de OS (osNumber / nextOsNumber).
  // Antes a abertura consumia nextOsNumber como displayNumber — corrige uma vez.
  if (!(await columnExists(prisma, 'gestao_os_settings', 'chamadoSeqSeparated'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_settings" ADD COLUMN "chamadoSeqSeparated" BOOLEAN NOT NULL DEFAULT false;`
    );
  }
  const sepRows = await prisma.$queryRaw<{ chamadoSeqSeparated: boolean }[]>`
    SELECT "chamadoSeqSeparated" FROM "gestao_os_settings" WHERE "id" = 'default' LIMIT 1
  `;
  if (!sepRows[0]?.chamadoSeqSeparated) {
    // Evita conflito de UNIQUE em displayNumber durante o remap.
    await prisma.$executeRawUnsafe(`
      UPDATE "gestao_os_work_orders"
      SET "displayNumber" = -ABS("displayNumber")
      WHERE "osNumber" IS NULL;
    `);
    await prisma.$executeRawUnsafe(`
      WITH base AS (
        SELECT COALESCE(MAX("displayNumber"), 0)::int AS max_n
        FROM "gestao_os_work_orders"
        WHERE "osNumber" IS NOT NULL
      ),
      ordered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY "openedAt" ASC, id ASC) AS rn
        FROM "gestao_os_work_orders"
        WHERE "osNumber" IS NULL
      )
      UPDATE "gestao_os_work_orders" AS w
      SET "displayNumber" = (SELECT max_n FROM base) + o.rn
      FROM ordered AS o
      WHERE w.id = o.id;
    `);
    await prisma.$executeRawUnsafe(`
      UPDATE "gestao_os_settings"
      SET "chamadoSeqSeparated" = true,
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = 'default';
    `);
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_work_order_events" (
      "id" TEXT PRIMARY KEY,
      "workOrderId" TEXT NOT NULL REFERENCES "gestao_os_work_orders"("id") ON DELETE CASCADE,
      "fromStatus" "GestaoOsStatus",
      "toStatus" "GestaoOsStatus" NOT NULL,
      "note" TEXT,
      "actorId" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_branches_companyId_idx" ON "gestao_os_branches"("companyId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_providers_companyId_idx" ON "gestao_os_providers"("companyId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_service_categories_companyId_idx" ON "gestao_os_service_categories"("companyId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_memberships_companyId_userId_key" ON "gestao_os_memberships"("companyId", "userId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_service_categories_companyId_name_key" ON "gestao_os_service_categories"("companyId", "name");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_sectors_buildingId_idx" ON "gestao_os_sectors"("buildingId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_places_sectorId_idx" ON "gestao_os_places"("sectorId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_assets_placeId_idx" ON "gestao_os_assets"("placeId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_status_idx" ON "gestao_os_work_orders"("status");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_requesterId_idx" ON "gestao_os_work_orders"("requesterId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_order_events_workOrderId_createdAt_idx" ON "gestao_os_work_order_events"("workOrderId", "createdAt");`
  );

  // SLA + assinaturas + checklist na WO
  for (const col of [
    ['dueAt', 'TIMESTAMP(3)'],
    ['checklistResponses', 'JSONB'],
    ['safetyChecklistResponses', 'JSONB'],
    ['safetyPhotoUrl', 'TEXT'],
    ['signatureRequesterUrl', 'TEXT'],
    ['signatureTechnicianUrl', 'TEXT'],
    ['deletedAttachments', 'JSONB'],
    ['progressLogs', 'JSONB'],
    ['inspections', 'JSONB'],
    ['changeLog', 'JSONB'],
    ['suspensions', 'JSONB']
  ] as const) {
    if (!(await columnExists(prisma, 'gestao_os_work_orders', col[0]))) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "gestao_os_work_orders" ADD COLUMN "${col[0]}" ${col[1]};`
      );
    }
  }
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_dueAt_idx" ON "gestao_os_work_orders"("dueAt");`
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deletedById" TEXT;`
  );
  // POC 1.9 (req 08): ficha do imóvel
  await prisma.$executeRawUnsafe(
    `ALTER TABLE IF EXISTS "gestao_os_buildings" ADD COLUMN IF NOT EXISTS "propertyType" TEXT, ADD COLUMN IF NOT EXISTS "areaM2" DECIMAL(12,2), ADD COLUMN IF NOT EXISTS "postalCode" TEXT, ADD COLUMN IF NOT EXISTS "street" TEXT, ADD COLUMN IF NOT EXISTS "streetNumber" TEXT, ADD COLUMN IF NOT EXISTS "complement" TEXT, ADD COLUMN IF NOT EXISTS "district" TEXT, ADD COLUMN IF NOT EXISTS "city" TEXT, ADD COLUMN IF NOT EXISTS "state" TEXT;`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_building_changes" (
      "id" TEXT NOT NULL,
      "buildingId" TEXT NOT NULL,
      "userId" TEXT,
      "userName" TEXT,
      "kind" TEXT NOT NULL DEFAULT 'UPDATE',
      "changes" JSONB NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "gestao_os_building_changes_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_building_changes_buildingId_createdAt_idx" ON "gestao_os_building_changes"("buildingId", "createdAt");`
  );
  // POC 1.10 (req 32): nível de acesso por arquivo
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_file_access" (
      "id" TEXT NOT NULL,
      "fileUrl" TEXT NOT NULL,
      "restricted" BOOLEAN NOT NULL DEFAULT true,
      "allowedUserIds" JSONB NOT NULL DEFAULT '[]',
      "allowedPositions" JSONB NOT NULL DEFAULT '[]',
      "allowedBranchIds" JSONB NOT NULL DEFAULT '[]',
      "createdById" TEXT,
      "createdByName" TEXT,
      "history" JSONB NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "gestao_os_file_access_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_file_access_fileUrl_key" ON "gestao_os_file_access"("fileUrl");`
  );
  // POC E2 (req 45): tokens da API de dados para BI
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_bi_tokens" (
      "id" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "tokenHash" TEXT NOT NULL,
      "tokenPrefix" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "createdById" TEXT,
      "createdByName" TEXT,
      "expiresAt" TIMESTAMP(3),
      "revokedAt" TIMESTAMP(3),
      "revokedByName" TEXT,
      "lastUsedAt" TIMESTAMP(3),
      "requestCount" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "gestao_os_bi_tokens_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_bi_tokens_tokenHash_key" ON "gestao_os_bi_tokens"("tokenHash");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_bi_tokens_userId_idx" ON "gestao_os_bi_tokens"("userId");`
  );
  // POC 2.10 (req 35): assinatura eletrônica e versões de documentos
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "gestao_os_assinaturas" (
  "id" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "documentId" TEXT,
  "documentVersion" INTEGER NOT NULL DEFAULT 1,
  "fileName" TEXT,
  "sha256" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "comment" TEXT,
  "signerId" TEXT NOT NULL,
  "signerName" TEXT NOT NULL,
  "signerPosition" TEXT,
  "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_assinaturas_pkey" PRIMARY KEY ("id")
);`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_fileUrl_idx" ON "gestao_os_assinaturas"("fileUrl");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_documentId_idx" ON "gestao_os_assinaturas"("documentId");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_assinaturas_signerId_idx" ON "gestao_os_assinaturas"("signerId");`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "gestao_os_document_versions" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileName" TEXT,
  "mimeType" TEXT,
  "note" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gestao_os_document_versions_pkey" PRIMARY KEY ("id")
);`);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_document_versions_documentId_version_key" ON "gestao_os_document_versions"("documentId", "version");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_document_versions_documentId_idx" ON "gestao_os_document_versions"("documentId");`);
  // POC 2.11 (req 44): levantamento de quantitativos
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "gestao_os_levantamentos" (
  "id" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "fileName" TEXT,
  "fileKind" TEXT NOT NULL,
  "fileSha256" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PRELIMINAR',
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "details" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkedById" TEXT,
  "checkedByName" TEXT,
  "checkedAt" TIMESTAMP(3),
  "checkNote" TEXT,
  "workOrderId" TEXT,
  "budgetId" TEXT,
  "incorporatedAt" TIMESTAMP(3),
  CONSTRAINT "gestao_os_levantamentos_pkey" PRIMARY KEY ("id")
);`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_levantamentos_fileUrl_idx" ON "gestao_os_levantamentos"("fileUrl");`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_levantamentos_status_idx" ON "gestao_os_levantamentos"("status");`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "gestao_os_levantamento_itens" (
  "id" TEXT NOT NULL,
  "levantamentoId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "element" TEXT NOT NULL,
  "measure" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "extractedQuantity" DECIMAL(18,4) NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "note" TEXT,
  "included" BOOLEAN NOT NULL DEFAULT true,
  "referenceCode" TEXT,
  "referenceBase" TEXT,
  "referenceDesc" TEXT,
  "referenceUnit" TEXT,
  CONSTRAINT "gestao_os_levantamento_itens_pkey" PRIMARY KEY ("id")
);`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "gestao_os_levantamento_itens_levantamentoId_idx" ON "gestao_os_levantamento_itens"("levantamentoId");`);
  // POC 1.6 (req 26): conversa com a credenciada
  await prisma.$executeRawUnsafe(
    `ALTER TABLE IF EXISTS "gestao_os_work_order_comments" ADD COLUMN IF NOT EXISTS "internal" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS "authorCompany" TEXT;`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_comment_reads" (
      "id" TEXT NOT NULL,
      "workOrderId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "gestao_os_comment_reads_pkey" PRIMARY KEY ("id")
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_comment_reads_workOrderId_userId_key" ON "gestao_os_comment_reads"("workOrderId", "userId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_comment_reads_userId_idx" ON "gestao_os_comment_reads"("userId");`
  );
  await prisma.$executeRawUnsafe(`
    UPDATE "gestao_os_work_order_comments" c
    SET "authorCompany" = COALESCE(NULLIF(p."tradeName", ''), p."name")
    FROM "gestao_os_user_agents" a
    JOIN "gestao_os_providers" p ON p."id" = a."providerId"
    WHERE c."userId" = a."userId" AND a."agentType" = 'CREDENCIADA' AND c."authorCompany" IS NULL;
  `);

  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsPlanType" AS ENUM ('PREVENTIVE', 'PMOC', 'SAFETY');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "GestaoOsDocumentKind" AS ENUM ('MANUAL', 'WARRANTY', 'LAUDO', 'ART', 'OTHER');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_checklist_templates" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT REFERENCES "gestao_os_companies"("id") ON DELETE SET NULL,
      "name" TEXT NOT NULL,
      "planType" "GestaoOsPlanType" NOT NULL DEFAULT 'PREVENTIVE',
      "category" TEXT,
      "items" JSONB NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  if (!(await columnExists(prisma, 'gestao_os_service_categories', 'checklistId'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_service_categories" ADD COLUMN "checklistId" TEXT REFERENCES "gestao_os_checklist_templates"("id") ON DELETE SET NULL;`
    );
  }

  if (!(await columnExists(prisma, 'gestao_os_assets', 'warrantyEndsAt'))) {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_assets" ADD COLUMN "warrantyEndsAt" TIMESTAMP(3);`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "gestao_os_assets_warrantyEndsAt_idx" ON "gestao_os_assets"("warrantyEndsAt");`
    );
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_maintenance_plans" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT NOT NULL REFERENCES "gestao_os_companies"("id") ON DELETE CASCADE,
      "name" TEXT NOT NULL,
      "planType" "GestaoOsPlanType" NOT NULL DEFAULT 'PREVENTIVE',
      "description" TEXT,
      "category" TEXT,
      "buildingId" TEXT REFERENCES "gestao_os_buildings"("id") ON DELETE SET NULL,
      "assetId" TEXT REFERENCES "gestao_os_assets"("id") ON DELETE SET NULL,
      "checklistId" TEXT REFERENCES "gestao_os_checklist_templates"("id") ON DELETE SET NULL,
      "intervalDays" INTEGER NOT NULL DEFAULT 30,
      "nextDueAt" TIMESTAMP(3) NOT NULL,
      "lastGeneratedAt" TIMESTAMP(3),
      "assigneeId" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
      "scheduledTime" TEXT,
      "technicianIds" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "rotateTechnicians" BOOLEAN NOT NULL DEFAULT false,
      "rotationIndex" INTEGER NOT NULL DEFAULT 0,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_plan_runs" (
      "id" TEXT PRIMARY KEY,
      "planId" TEXT NOT NULL REFERENCES "gestao_os_maintenance_plans"("id") ON DELETE CASCADE,
      "workOrderId" TEXT REFERENCES "gestao_os_work_orders"("id") ON DELETE SET NULL,
      "dueAt" TIMESTAMP(3) NOT NULL,
      "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_documents" (
      "id" TEXT PRIMARY KEY,
      "companyId" TEXT NOT NULL REFERENCES "gestao_os_companies"("id") ON DELETE CASCADE,
      "buildingId" TEXT REFERENCES "gestao_os_buildings"("id") ON DELETE SET NULL,
      "assetId" TEXT REFERENCES "gestao_os_assets"("id") ON DELETE SET NULL,
      "kind" "GestaoOsDocumentKind" NOT NULL DEFAULT 'OTHER',
      "title" TEXT NOT NULL,
      "fileUrl" TEXT NOT NULL,
      "fileName" TEXT,
      "mimeType" TEXT,
      "notes" TEXT,
      "uploadedById" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_maintenance_plans_companyId_idx" ON "gestao_os_maintenance_plans"("companyId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_maintenance_plans_nextDueAt_idx" ON "gestao_os_maintenance_plans"("nextDueAt");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_documents_companyId_idx" ON "gestao_os_documents"("companyId");`
  );

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "gestao_os_work_order_comments" (
      "id" TEXT PRIMARY KEY,
      "workOrderId" TEXT NOT NULL REFERENCES "gestao_os_work_orders"("id") ON DELETE CASCADE,
      "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "content" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_order_comments_workOrderId_idx" ON "gestao_os_work_order_comments"("workOrderId");`
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "gestao_os_work_order_comments_userId_idx" ON "gestao_os_work_order_comments"("userId");`
  );

  if (await columnExists(prisma, 'gestao_os_maintenance_plans', 'id')) {
    for (const col of [
      ['scheduledTime', 'TEXT'],
      ['technicianIds', `JSONB NOT NULL DEFAULT '[]'::jsonb`],
      ['rotateTechnicians', 'BOOLEAN NOT NULL DEFAULT false'],
      ['rotationIndex', 'INTEGER NOT NULL DEFAULT 0']
    ] as const) {
      if (!(await columnExists(prisma, 'gestao_os_maintenance_plans', col[0]))) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "gestao_os_maintenance_plans" ADD COLUMN "${col[0]}" ${col[1]};`
        );
      }
    }
  }

  if (await columnExists(prisma, 'gestao_os_equipments', 'id')) {
    for (const col of [
      ['defaultSlaHours', 'INTEGER'],
      ['expectedLifeYears', 'INTEGER'],
      ['notes', 'TEXT'],
      ['attachments', 'JSONB']
    ] as const) {
      if (!(await columnExists(prisma, 'gestao_os_equipments', col[0]))) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "gestao_os_equipments" ADD COLUMN "${col[0]}" ${col[1]};`
        );
      }
    }
  }

  if (await columnExists(prisma, 'gestao_os_work_orders', 'id')) {
    for (const col of [
      ['slaHoursApplied', 'INTEGER'],
      ['slaWarnedAt', 'TIMESTAMP(3)'],
      ['parts', 'JSONB'],
      ['relatedWorkOrderId', 'TEXT'],
      ['startPhotoUrl', 'TEXT'],
      ['endPhotoUrl', 'TEXT'],
      ['executionMs', 'INTEGER NOT NULL DEFAULT 0'],
      ['lastExecutionResumeAt', 'TIMESTAMP(3)']
    ] as const) {
      if (!(await columnExists(prisma, 'gestao_os_work_orders', col[0]))) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "gestao_os_work_orders" ADD COLUMN "${col[0]}" ${col[1]};`
        );
      }
    }
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_relatedWorkOrderId_idx" ON "gestao_os_work_orders"("relatedWorkOrderId");`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_assetId_idx" ON "gestao_os_work_orders"("assetId");`
    );
  }

  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "gestao_os_work_orders" ALTER COLUMN "status" SET DEFAULT 'OPEN';`
    );
  } catch {
    /* tabela/enum ainda não prontos */
  }

  try {
    await prisma.$executeRawUnsafe(`
      UPDATE "gestao_os_work_orders"
      SET "status" = 'APPROVED'
      WHERE "status" = 'SAFETY_CHECK'
    `);
  } catch {
    /* enum/tabela ainda não prontos */
  }

  try {
    await prisma.$executeRawUnsafe(
      `ALTER TYPE "GestaoOsDocumentKind" ADD VALUE IF NOT EXISTS 'CHECKLIST_IFSP'`
    );
  } catch {
    /* valor já existe */
  }
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TYPE "GestaoOsDocumentKind" ADD VALUE IF NOT EXISTS 'MANUAL_PATRIMONIO'`
    );
  } catch {
    /* valor já existe */
  }

  if (await columnExists(prisma, 'gestao_os_assets', 'id')) {
    if (!(await columnExists(prisma, 'gestao_os_assets', 'serialNumber'))) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "gestao_os_assets" ADD COLUMN "serialNumber" TEXT;`
      );
    }
  }

  if (await columnExists(prisma, 'gestao_os_buildings', 'id')) {
    for (const col of [
      ['address', 'TEXT'],
      ['latitude', 'DOUBLE PRECISION'],
      ['longitude', 'DOUBLE PRECISION'],
      ['responsibleUserId', 'TEXT'],
      ['prepostoUserId', 'TEXT'],
      ['managerUserId', 'TEXT'],
      ['fiscalUserId', 'TEXT'],
      ['costCenterId', 'TEXT'],
      ['qrToken', 'TEXT']
    ] as const) {
      if (!(await columnExists(prisma, 'gestao_os_buildings', col[0]))) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "gestao_os_buildings" ADD COLUMN "${col[0]}" ${col[1]};`
        );
      }
    }
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "gestao_os_buildings_qrToken_key" ON "gestao_os_buildings"("qrToken") WHERE "qrToken" IS NOT NULL;`
    );
  }

  if (await columnExists(prisma, 'gestao_os_work_orders', 'id')) {
    for (const col of [
      ['origin', `TEXT NOT NULL DEFAULT 'REQUEST'`],
      ['sacKind', 'TEXT'],
      ['teamUserIds', `JSONB NOT NULL DEFAULT '[]'::jsonb`],
      ['fiscalRating', 'INTEGER'],
      ['fiscalRatingComment', 'TEXT'],
      ['fiscalUserId', 'TEXT'],
      ['attestedAt', 'TIMESTAMP(3)'],
      ['closeQrVerifiedAt', 'TIMESTAMP(3)']
    ] as const) {
      if (!(await columnExists(prisma, 'gestao_os_work_orders', col[0]))) {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "gestao_os_work_orders" ADD COLUMN "${col[0]}" ${col[1]};`
        );
      }
    }
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "gestao_os_work_orders_origin_idx" ON "gestao_os_work_orders"("origin");`
    );
  }
}
