import {
  GestaoOsMaintenanceType,
  GestaoOsPriority,
  GestaoOsStatus,
  Prisma
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { prisma } from '../lib/prisma';
import { createError } from '../middleware/errorHandler';
import {
  assertCanTransition,
  assertCanViewWorkOrder,
  GESTAO_OS_ANALISAR_KEY,
  isGestaoOsManager,
  type GestaoOsAccessContext,
  workOrderVisibilityWhere
} from '../lib/gestaoOsAccess';
import { PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { resolveSlaDueAt } from '../lib/gestaoOsSla';
import { notifyGestaoOsEvent } from '../lib/gestaoOsNotify';
import { parseParts, parsePartsLoose } from '../lib/gestaoOsParts';
import { deductGestaoOsPartsFromStock } from '../lib/gestaoOsStockLink';
import { applyExecutionClock, clampExecutionMs } from '../lib/gestaoOsExecution';
import { recordGestaoOsAudit, type AuditAction } from '../lib/auditLog';
import { consumeCommitmentInTx, assertContractOperational } from '../lib/contractCommitments';
import { aboveLimitMessage, effectiveApprovalLimit, limitCovers, limitLabel } from '../lib/approvalLimits';
import { contractCommitmentService } from './ContractCommitmentService';
import {
  GestaoOsMeasurement,
  GestaoOsMeasurementItem,
  GestaoOsScheduleLogEntry,
  GestaoOsStage,
  fmtDate,
  fmtMoney,
  fmtNum,
  measuredQtyByStage,
  normalizeStageInput,
  parseIsoDate,
  parseMeasurements,
  parseSchedule,
  parseScheduleLog,
  round2,
  round4,
  isScheduleManager,
  stageExecutedQty
} from '../lib/gestaoOsSchedule';
import { findOpenSuspension, parseSuspensions, type GestaoOsSuspension } from '../lib/gestaoOsSuspension';
import {
  isChecklistEmpty,
  isExecutionChecklistComplete,
  resolveCategoryChecklistResponses,
  attachWarrantyToLocationTree,
  hydrateEmptyExecutionChecklist
} from '../lib/gestaoOsChecklistCopy';
import {
  isExecutionChecklistEvidenceComplete,
  loadBuildingEditalMap,
  loadUnitBuildingIds,
  parseCloseQrToken,
  parseOrigin,
  parseSacKind,
  parseTeamUserIds
} from '../lib/gestaoOsEdital';
import {
  enrichWorkOrderWithExtras,
  gestaoOsOpsService,
  loadWorkOrderExtras
} from './GestaoOsOpsService';
import { isAssignableGestaoOsTechnician } from '../lib/gestaoOsTechnicians';

const OPEN_TECHNICIAN_LOAD_STATUSES: GestaoOsStatus[] = [
  'OPEN',
  'UNDER_REVIEW',
  'APPROVED',
  'SAFETY_CHECK',
  'IN_PROGRESS',
  'WAITING_PARTS',
  'REWORK'
];

function newAssetQrToken(): string {
  return randomBytes(16).toString('hex');
}

export type GestaoOsProgressEntry = {
  id: string;
  at: string;
  byId: string;
  byName?: string;
  description: string;
  /** Percentual executado até este registro (0 a 100). */
  percent: number;
  /** Fase da OS no momento do registro. */
  phase: GestaoOsStatus;
  photos: GestaoOsAttachment[];
};

export type GestaoOsInspectionAction = {
  id: string;
  at: string;
  byId: string;
  byName?: string;
  text: string;
  /** Situação da inconformidade depois desta providência. */
  status: 'IN_TREATMENT' | 'RESOLVED';
  evidences: GestaoOsAttachment[];
};

export type GestaoOsInspectionEntry = {
  id: string;
  at: string;
  byId: string;
  byName?: string;
  kind: 'OBSERVATION' | 'NONCONFORMITY';
  description: string;
  /** Fase da OS no momento do registro. */
  phase: GestaoOsStatus;
  evidences: GestaoOsAttachment[];
  /** Só nas inconformidades. */
  status?: 'OPEN' | 'IN_TREATMENT' | 'RESOLVED';
  actions: GestaoOsInspectionAction[];
};

export type GestaoOsDocType = 'ART' | 'CAT' | 'LICENCA' | 'TECNICO';
const DOC_TYPES: GestaoOsDocType[] = ['ART', 'CAT', 'LICENCA', 'TECNICO'];

/** Cada análise do documento técnico; nada é apagado, a última vale. */
export type GestaoOsAttachmentReview = {
  status: 'VALIDATED' | 'REJECTED';
  byId: string;
  byName?: string;
  at: string;
  reason?: string;
};

export type GestaoOsAttachment = {
  url: string;
  name: string;
  mimeType?: string;
  /** ART, CAT, licença ou documento técnico; sem valor = anexo comum. */
  docType?: GestaoOsDocType;
  /** Só o servidor grava. Sem nenhuma análise = pendente. */
  reviews?: GestaoOsAttachmentReview[];
  /** Preenchidos pelo servidor: quem anexou, quando e em qual fase. */
  uploadedById?: string;
  uploadedByName?: string;
  uploadedAt?: string;
  phase?: GestaoOsStatus;
  deletedById?: string;
  deletedByName?: string;
  deletedAt?: string;
  deleteReason?: string;
};

const STATUS_FEED_LABELS: Record<GestaoOsStatus, string> = {
  OPEN: 'Aberta',
  UNDER_REVIEW: 'Em Análise',
  APPROVED: 'Aprovada',
  SAFETY_CHECK: 'Segurança do Trabalho',
  IN_PROGRESS: 'Em Execução',
  WAITING_PARTS: 'Aguardando Peça/Terceiro',
  COMPLETED: 'Concluída',
  REWORK: 'Aguardando Ajuste',
  CLOSED: 'Encerrada/Avaliada',
  CANCELLED: 'Cancelada'
};

const STATUS_TRANSITIONS: Record<GestaoOsStatus, GestaoOsStatus[]> = {
  OPEN: ['UNDER_REVIEW', 'CANCELLED'],
  UNDER_REVIEW: ['APPROVED', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  SAFETY_CHECK: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['WAITING_PARTS', 'COMPLETED', 'CANCELLED'],
  WAITING_PARTS: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: ['REWORK', 'CLOSED', 'CANCELLED'],
  REWORK: ['IN_PROGRESS', 'CANCELLED'],
  CLOSED: [],
  CANCELLED: []
};

function gestaoOsAuditLabel(wo: { osNumber?: number | null; displayNumber?: number | null }): string {
  return wo.osNumber != null ? `OS #${wo.osNumber}` : `Chamado #${wo.displayNumber ?? '?'}`;
}

const SUSPENDABLE_STATUSES: GestaoOsStatus[] = [
  'UNDER_REVIEW',
  'APPROVED',
  'SAFETY_CHECK',
  'IN_PROGRESS',
  'WAITING_PARTS',
  'REWORK'
];

/** Para qual fase a OS volta quando o gestor usa "Voltar etapa". */
const REVERT_TARGET: Partial<Record<GestaoOsStatus, GestaoOsStatus>> = {
  UNDER_REVIEW: 'OPEN',
  APPROVED: 'UNDER_REVIEW',
  SAFETY_CHECK: 'APPROVED',
  IN_PROGRESS: 'APPROVED',
  WAITING_PARTS: 'IN_PROGRESS',
  COMPLETED: 'IN_PROGRESS',
  REWORK: 'COMPLETED'
};

type GestaoOsSafetyChecklistItem = {
  id: string;
  label: string;
  checked: boolean;
  required: boolean;
};

const DEFAULT_SAFETY_CHECKLIST: GestaoOsSafetyChecklistItem[] = [
  { id: 'sst-helmet', label: 'Capacete de segurança', checked: false, required: true },
  { id: 'sst-goggles', label: 'Óculos de proteção', checked: false, required: true },
  { id: 'sst-ear', label: 'Protetor auricular (quando aplicável)', checked: false, required: true },
  { id: 'sst-gloves', label: 'Luvas adequadas à atividade', checked: false, required: true },
  { id: 'sst-boots', label: 'Calçado de segurança', checked: false, required: true },
  { id: 'sst-uniform', label: 'Uniforme / vestimenta adequada', checked: false, required: true },
  { id: 'sst-area', label: 'Área isolada / sinalizada quando necessário', checked: false, required: true },
  { id: 'sst-tools', label: 'Ferramentas e equipamentos em condições de uso', checked: false, required: true },
  { id: 'sst-fit', label: 'Estou apto e ciente dos riscos da atividade', checked: false, required: true }
];

function mergeSafetyChecklist(value: unknown): GestaoOsSafetyChecklistItem[] {
  const byId = new Map<string, { checked?: unknown }>();
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const id = String(row.id ?? '').trim();
      if (!id) continue;
      byId.set(id, row);
    }
  }
  return DEFAULT_SAFETY_CHECKLIST.map((item) => ({
    ...item,
    checked: Boolean(byId.get(item.id)?.checked)
  }));
}

function isSafetyChecklistComplete(items: GestaoOsSafetyChecklistItem[]): boolean {
  return items.length > 0 && items.every((item) => item.required === false || item.checked);
}

/** Ordenação da lista de chamados; o desempate é sempre do mais novo para o mais antigo. */
function workOrderOrderBy(
  sortBy?: string,
  sortDir?: string
): Prisma.GestaoOsWorkOrderOrderByWithRelationInput[] {
  const dir: Prisma.SortOrder = sortDir === 'asc' ? 'asc' : 'desc';
  const newestFirst: Prisma.GestaoOsWorkOrderOrderByWithRelationInput[] = [
    { openedAt: 'desc' },
    { displayNumber: 'desc' }
  ];
  switch (sortBy) {
    case 'id':
      // A coluna mostra o nº da OS e, antes de ela existir, o nº do chamado.
      return [{ osNumber: { sort: dir, nulls: 'last' } }, { displayNumber: dir }];
    case 'location':
      return [{ locationLabel: { sort: dir, nulls: 'last' } }, ...newestFirst];
    case 'priority':
      // O banco ordena o enum na ordem declarada: Baixa → Urgente.
      return [{ priority: dir }, ...newestFirst];
    case 'category':
      return [{ category: dir }, ...newestFirst];
    case 'requester':
      return [{ requester: { name: dir } }, ...newestFirst];
    case 'openedAt':
      return [{ openedAt: dir }, { displayNumber: dir }];
    default:
      return newestFirst;
  }
}

const workOrderInclude = {
  requester: { select: { id: true, name: true, email: true, cpf: true, profilePhotoUrl: true } },
  assignee: { select: { id: true, name: true, email: true, cpf: true, profilePhotoUrl: true } },
  building: { select: { id: true, name: true } },
  sector: { select: { id: true, name: true } },
  place: { select: { id: true, name: true } },
  asset: { select: { id: true, name: true, category: true, qrToken: true } },
  team: { select: { id: true, name: true, code: true } },
  provider: { select: { id: true, name: true, document: true, status: true } },
  events: {
    orderBy: { createdAt: 'asc' as const },
    include: { actor: { select: { id: true, name: true } } }
  }
} satisfies Prisma.GestaoOsWorkOrderInclude;

function parsePriority(value: unknown): GestaoOsPriority {
  const raw = String(value ?? 'MEDIUM').toUpperCase();
  if (raw === 'LOW' || raw === 'MEDIUM' || raw === 'HIGH' || raw === 'URGENT') return raw;
  throw createError('Prioridade inválida', 400);
}

function parseMaintenanceType(value: unknown): GestaoOsMaintenanceType | null {
  if (value == null || value === '') return null;
  const raw = String(value).toUpperCase();
  if (raw === 'CORRECTIVE' || raw === 'PREVENTIVE' || raw === 'PREDICTIVE') return raw;
  throw createError('Tipo de manutenção inválido', 400);
}

function parseStatus(value: unknown): GestaoOsStatus {
  const raw = String(value ?? '').toUpperCase();
  if ((Object.keys(STATUS_TRANSITIONS) as string[]).includes(raw)) {
    return raw as GestaoOsStatus;
  }
  throw createError('Status inválido', 400);
}

function parseAttachments(value: unknown): GestaoOsAttachment[] | undefined {
  if (value == null) return undefined;
  if (!Array.isArray(value)) throw createError('Anexos inválidos', 400);
  const parsed: GestaoOsAttachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const url = String(row.url ?? '').trim();
    const name = String(row.name ?? row.originalName ?? 'anexo').trim() || 'anexo';
    if (!url) continue;
    const docType = String(row.docType ?? '').toUpperCase() as GestaoOsDocType;
    parsed.push({
      url,
      name,
      mimeType: row.mimeType ? String(row.mimeType) : undefined,
      ...(DOC_TYPES.includes(docType) ? { docType } : {})
    });
  }
  return parsed;
}

/** Marca nos anexos quem enviou, quando e em qual fase (nunca vem do navegador). */
async function stampAttachments(
  files: GestaoOsAttachment[],
  actorId: string,
  phase: GestaoOsStatus
): Promise<GestaoOsAttachment[]> {
  if (!files.length) return files;
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
  const uploadedAt = new Date().toISOString();
  return files.map((file) => ({
    ...file,
    uploadedById: actorId,
    uploadedByName: actor?.name,
    uploadedAt,
    phase
  }));
}

async function allocateNextOsNumber(
  db: Prisma.TransactionClient | typeof prisma
): Promise<number> {
  await db.$executeRawUnsafe(`
    INSERT INTO "gestao_os_settings" ("id", "nextOsNumber", "updatedAt")
    VALUES ('default', 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("id") DO NOTHING;
  `);
  const settingsRows = await db.$queryRaw<{ nextOsNumber: number }[]>`
    SELECT "nextOsNumber" FROM "gestao_os_settings" WHERE "id" = 'default' LIMIT 1
  `;
  const configuredNext = Number(settingsRows[0]?.nextOsNumber ?? 1);
  const osAgg = await db.$queryRaw<{ max: number | null }[]>`
    SELECT MAX("osNumber")::int AS max FROM "gestao_os_work_orders"
  `;
  const maxOs = Number(osAgg[0]?.max ?? 0);
  const next = Math.max(maxOs + 1, configuredNext);
  await db.$executeRaw`
    UPDATE "gestao_os_settings"
    SET "nextOsNumber" = ${next + 1},
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = 'default'
  `;
  return next;
}

/** Fila única de numeração: quem chega depois espera a transação anterior terminar. */
async function lockNumbering(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gestao_os_numeracao'))`;
}

/** Dá o próximo número de OS ao chamado. Devolve null se ele já tinha número. */
export async function assignOsNumber(workOrderId: string): Promise<number | null> {
  return prisma.$transaction(async (tx) => {
    await lockNumbering(tx);
    const rows = await tx.$queryRaw<{ osNumber: number | null }[]>`
      SELECT "osNumber" FROM "gestao_os_work_orders" WHERE "id" = ${workOrderId} LIMIT 1
    `;
    if (!rows.length || rows[0].osNumber != null) return null;
    const next = await allocateNextOsNumber(tx);
    await tx.$executeRaw`
      UPDATE "gestao_os_work_orders" SET "osNumber" = ${next} WHERE "id" = ${workOrderId}
    `;
    return next;
  });
}

/** Unidade responsável pelo chamado: o centro de custo marcado no prédio. */
async function buildingUnitLabel(buildingId: string | null): Promise<string | null> {
  if (!buildingId) return null;
  const building = await prisma.gestaoOsBuilding.findUnique({
    where: { id: buildingId },
    select: { costCenterId: true }
  });
  if (!building?.costCenterId) return null;
  const costCenter = await prisma.costCenter.findUnique({
    where: { id: building.costCenterId },
    select: { code: true, name: true }
  });
  return costCenter ? `${costCenter.code} - ${costCenter.name}` : null;
}

async function attachOsNumbers<T extends { id: string }>(
  rows: T[]
): Promise<Array<T & { osNumber: number | null }>> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const found = await prisma.$queryRawUnsafe<{ id: string; osNumber: number | null }[]>(
    `SELECT "id", "osNumber" FROM "gestao_os_work_orders" WHERE "id" IN (${ids
      .map((id) => `'${id.replace(/'/g, "''")}'`)
      .join(',')})`
  );
  const map = new Map(found.map((r) => [r.id, r.osNumber]));
  return rows.map((row) => ({
    ...row,
    osNumber: map.has(row.id) ? map.get(row.id)! : null
  }));
}

async function persistWorkOrderExtras(
  id: string,
  extras: {
    slaHoursApplied?: number | null;
    slaWarnedAt?: Date | null;
    parts?: unknown;
    relatedWorkOrderId?: string | null;
    startPhotoUrl?: string | null;
    endPhotoUrl?: string | null;
    executionMs?: number | null;
    lastExecutionResumeAt?: Date | null;
    origin?: string | null;
    sacKind?: string | null;
    teamUserIds?: string[];
    fiscalRating?: number | null;
    fiscalRatingComment?: string | null;
    fiscalUserId?: string | null;
    attestedAt?: Date | null;
    closeQrVerifiedAt?: Date | null;
  }
) {
  const sets: string[] = [];
  if (extras.slaHoursApplied !== undefined) {
    sets.push(
      `"slaHoursApplied" = ${
        extras.slaHoursApplied == null ? 'NULL' : Number(extras.slaHoursApplied)
      }`
    );
  }
  if (extras.slaWarnedAt !== undefined) {
    sets.push(
      extras.slaWarnedAt
        ? `"slaWarnedAt" = '${extras.slaWarnedAt.toISOString()}'::timestamp`
        : `"slaWarnedAt" = NULL`
    );
  }
  if (extras.parts !== undefined) {
    const json = JSON.stringify(extras.parts ?? []).replace(/'/g, "''");
    sets.push(`"parts" = '${json}'::jsonb`);
  }
  if (extras.relatedWorkOrderId !== undefined) {
    sets.push(
      extras.relatedWorkOrderId
        ? `"relatedWorkOrderId" = '${String(extras.relatedWorkOrderId).replace(/'/g, "''")}'`
        : `"relatedWorkOrderId" = NULL`
    );
  }
  if (extras.startPhotoUrl !== undefined) {
    sets.push(
      extras.startPhotoUrl
        ? `"startPhotoUrl" = '${String(extras.startPhotoUrl).replace(/'/g, "''")}'`
        : `"startPhotoUrl" = NULL`
    );
  }
  if (extras.endPhotoUrl !== undefined) {
    sets.push(
      extras.endPhotoUrl
        ? `"endPhotoUrl" = '${String(extras.endPhotoUrl).replace(/'/g, "''")}'`
        : `"endPhotoUrl" = NULL`
    );
  }
  if (extras.executionMs !== undefined) {
    sets.push(`"executionMs" = ${clampExecutionMs(Number(extras.executionMs) || 0)}`);
  }
  if (extras.lastExecutionResumeAt !== undefined) {
    sets.push(
      extras.lastExecutionResumeAt
        ? `"lastExecutionResumeAt" = '${extras.lastExecutionResumeAt.toISOString()}'::timestamp`
        : `"lastExecutionResumeAt" = NULL`
    );
  }
  if (extras.origin !== undefined) {
    sets.push(`"origin" = '${String(extras.origin || 'REQUEST').replace(/'/g, "''")}'`);
  }
  if (extras.sacKind !== undefined) {
    sets.push(
      extras.sacKind
        ? `"sacKind" = '${String(extras.sacKind).replace(/'/g, "''")}'`
        : `"sacKind" = NULL`
    );
  }
  if (extras.teamUserIds !== undefined) {
    const json = JSON.stringify(extras.teamUserIds ?? []).replace(/'/g, "''");
    sets.push(`"teamUserIds" = '${json}'::jsonb`);
  }
  if (extras.fiscalRating !== undefined) {
    sets.push(
      extras.fiscalRating == null ? `"fiscalRating" = NULL` : `"fiscalRating" = ${Number(extras.fiscalRating)}`
    );
  }
  if (extras.fiscalRatingComment !== undefined) {
    sets.push(
      extras.fiscalRatingComment
        ? `"fiscalRatingComment" = '${String(extras.fiscalRatingComment).replace(/'/g, "''")}'`
        : `"fiscalRatingComment" = NULL`
    );
  }
  if (extras.fiscalUserId !== undefined) {
    sets.push(
      extras.fiscalUserId
        ? `"fiscalUserId" = '${String(extras.fiscalUserId).replace(/'/g, "''")}'`
        : `"fiscalUserId" = NULL`
    );
  }
  if (extras.attestedAt !== undefined) {
    sets.push(
      extras.attestedAt
        ? `"attestedAt" = '${extras.attestedAt.toISOString()}'::timestamp`
        : `"attestedAt" = NULL`
    );
  }
  if (extras.closeQrVerifiedAt !== undefined) {
    sets.push(
      extras.closeQrVerifiedAt
        ? `"closeQrVerifiedAt" = '${extras.closeQrVerifiedAt.toISOString()}'::timestamp`
        : `"closeQrVerifiedAt" = NULL`
    );
  }
  if (!sets.length) return;
  await prisma.$executeRawUnsafe(
    `UPDATE "gestao_os_work_orders" SET ${sets.join(', ')} WHERE "id" = '${id.replace(/'/g, "''")}'`
  );
}

async function enrichWorkOrders<
  T extends { id: string; status: GestaoOsStatus; dueAt?: Date | string | null }
>(rows: T[]) {
  const withOs = await attachOsNumbers(rows);
  const extras = await loadWorkOrderExtras(withOs.map((r) => r.id));
  return withOs.map((row) => enrichWorkOrderWithExtras(row, extras.get(row.id)));
}

function notifyPayloadFromWo(wo: {
  displayNumber: number;
  osNumber?: number | null;
  status: GestaoOsStatus;
  locationLabel?: string | null;
  category?: string | null;
  priority?: GestaoOsPriority;
  dueAt?: Date | string | null;
}) {
  const due =
    wo.dueAt == null
      ? null
      : wo.dueAt instanceof Date
        ? wo.dueAt
        : new Date(wo.dueAt);
  return {
    displayNumber: wo.displayNumber,
    osNumber: wo.osNumber ?? null,
    statusLabel: STATUS_FEED_LABELS[wo.status] || wo.status,
    locationLabel: wo.locationLabel,
    category: wo.category,
    priorityLabel: wo.priority || null,
    dueAtLabel: due && !Number.isNaN(due.getTime()) ? due.toLocaleString('pt-BR') : null
  };
}

async function buildLocationLabel(input: {
  buildingId?: string | null;
  sectorId?: string | null;
  placeId?: string | null;
  assetId?: string | null;
}): Promise<string | null> {
  const parts: string[] = [];
  if (input.buildingId) {
    const building = await prisma.gestaoOsBuilding.findUnique({ where: { id: input.buildingId } });
    if (building) parts.push(building.name);
  }
  if (input.sectorId) {
    const sector = await prisma.gestaoOsSector.findUnique({ where: { id: input.sectorId } });
    if (sector) parts.push(sector.name);
  }
  if (input.placeId) {
    const place = await prisma.gestaoOsPlace.findUnique({ where: { id: input.placeId } });
    if (place) parts.push(place.name);
  }
  if (input.assetId) {
    const asset = await prisma.gestaoOsAsset.findUnique({ where: { id: input.assetId } });
    if (asset) parts.push(asset.name);
  }
  return parts.length ? parts.join(' › ') : null;
}

async function ensureBuildingSectorAndPlace(buildingId: string): Promise<{
  sectorId: string;
  placeId: string;
}> {
  let sector = await prisma.gestaoOsSector.findFirst({
    where: { buildingId, isActive: true },
    orderBy: { name: 'asc' },
  });
  if (!sector) {
    sector = await prisma.gestaoOsSector.create({
      data: { buildingId, name: 'Geral', code: 'GERAL' },
    });
  }
  let place = await prisma.gestaoOsPlace.findFirst({
    where: { sectorId: sector.id, isActive: true },
    orderBy: { name: 'asc' },
  });
  if (!place) {
    place = await prisma.gestaoOsPlace.create({
      data: { sectorId: sector.id, name: 'Área comum', code: 'AREA' },
    });
  }
  return { sectorId: sector.id, placeId: place.id };
}

const DEFAULT_TREE = [
  {
    name: 'Sede Administrativa',
    code: 'SEDE',
    sectors: [
      {
        name: 'Administrativo',
        places: [
          {
            name: 'Recepção',
            assets: [
              { name: 'Ar-condicionado receptivo', category: 'Climatização' },
              { name: 'Iluminação geral', category: 'Elétrica' }
            ]
          },
          {
            name: 'Sala de reuniões',
            assets: [{ name: 'Projetor', category: 'TI' }]
          }
        ]
      },
      {
        name: 'Operações',
        places: [
          {
            name: 'Almoxarifado',
            assets: [{ name: 'Porta de acesso', category: 'Civil' }]
          }
        ]
      }
    ]
  },
  {
    name: 'Prédio Técnico',
    code: 'TEC',
    sectors: [
      {
        name: 'Manutenção',
        places: [
          {
            name: 'Casa de máquinas',
            assets: [
              { name: 'Bombas hidráulicas', category: 'Hidráulica' },
              { name: 'Quadro elétrico', category: 'Elétrica' }
            ]
          }
        ]
      }
    ]
  }
] as const;

const DEFAULT_CATEGORIES = [
  { name: 'Ar-condicionado / Climatização', code: 'HVAC' },
  { name: 'Iluminação', code: 'ILUM' },
  { name: 'Hidráulica', code: 'HIDRO' },
  { name: 'Automação', code: 'AUTO' },
  { name: 'Energia elétrica', code: 'ELET' },
  { name: 'Elevadores', code: 'ELEV' },
  { name: 'Bombas e motores', code: 'BOMB' },
  { name: 'Civil / Estruturas', code: 'CIVIL' },
  { name: 'Segurança do trabalho', code: 'SST' },
  { name: 'TI / Dados', code: 'TI' }
] as const;

export class GestaoOsService {
  async ensureDefaultCategories(companyId?: string | null) {
    for (const cat of DEFAULT_CATEGORIES) {
      const existing = await prisma.gestaoOsServiceCategory.findFirst({
        where: {
          name: cat.name,
          ...(companyId ? { companyId } : { companyId: null })
        }
      });
      if (existing) continue;
      await prisma.gestaoOsServiceCategory.create({
        data: {
          name: cat.name,
          code: cat.code,
          companyId: companyId || null,
          description: 'Categoria padrão do módulo de manutenção predial'
        }
      });
    }
  }

  async ensureDefaultLocations(companyId?: string | null) {
    const count = await prisma.gestaoOsBuilding.count({
      where: companyId ? { companyId } : undefined
    });
    if (count > 0) {
      await this.ensureDefaultCategories(companyId);
      return;
    }

    for (const buildingDef of DEFAULT_TREE) {
      await prisma.gestaoOsBuilding.create({
        data: {
          name: buildingDef.name,
          code: buildingDef.code,
          companyId: companyId || null,
          sectors: {
            create: buildingDef.sectors.map((sector) => ({
              name: sector.name,
              places: {
                create: sector.places.map((place) => ({
                  name: place.name,
                  assets: {
                    create: place.assets.map((asset) => ({
                      name: asset.name,
                      category: asset.category,
                      qrToken: newAssetQrToken()
                    }))
                  }
                }))
              }
            }))
          }
        }
      });
    }
    await this.ensureDefaultCategories(companyId);
  }

  async getLocationTree(companyId?: string | null) {
    await this.ensureDefaultLocations(companyId);
    const tree = await prisma.gestaoOsBuilding.findMany({
      where: {
        isActive: true,
        ...(companyId ? { companyId } : {})
      },
      orderBy: { name: 'asc' },
      include: {
        sectors: {
          where: { isActive: true },
          orderBy: { name: 'asc' },
          include: {
            places: {
              where: { isActive: true },
              orderBy: { name: 'asc' },
              include: {
                assets: {
                  where: { isActive: true },
                  orderBy: { name: 'asc' }
                }
              }
            }
          }
        }
      }
    });
    return attachWarrantyToLocationTree(tree);
  }

  async list(
    params: {
      search?: string;
      status?: string;
      priority?: string;
      requesterId?: string;
      assigneeId?: string;
      involvedUserId?: string;
      buildingId?: string;
      teamId?: string;
      origin?: string;
      category?: string;
      dateFrom?: string;
      dateTo?: string;
      unitPortal?: boolean;
      overdue?: boolean;
      /** Solicitante ou técnico responsável. */
      userId?: string;
      sectorId?: string;
      costCenterId?: string;
      limit?: number;
      sortBy?: string;
      sortDir?: string;
      /** Quando informado, devolve só aquela página (tamanho = limit, padrão 200). */
      page?: number;
    },
    access: GestaoOsAccessContext
  ) {
    const visibility = workOrderVisibilityWhere(access) as Prisma.GestaoOsWorkOrderWhereInput;
    const where: Prisma.GestaoOsWorkOrderWhereInput = { ...visibility };

    // Cada condição extra entra no AND, para os filtros sempre somarem.
    const extra: Prisma.GestaoOsWorkOrderWhereInput[] = [];
    if (params.status) where.status = parseStatus(params.status);
    if (params.overdue) {
      extra.push({
        dueAt: { lt: new Date() },
        status: {
          in: [
            'OPEN',
            'UNDER_REVIEW',
            'APPROVED',
            'SAFETY_CHECK',
            'IN_PROGRESS',
            'WAITING_PARTS',
            'REWORK'
          ]
        }
      });
    }
    if (params.userId) {
      extra.push({ OR: [{ requesterId: params.userId }, { assigneeId: params.userId }] });
    }
    if (params.sectorId) extra.push({ sectorId: params.sectorId });
    if (params.costCenterId) extra.push({ building: { is: { costCenterId: params.costCenterId } } });
    if (extra.length) where.AND = [...(Array.isArray(visibility.AND) ? visibility.AND : []), ...extra];
    if (params.priority) where.priority = parsePriority(params.priority);
    if (params.involvedUserId) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        {
          OR: [{ requesterId: params.involvedUserId }, { assigneeId: params.involvedUserId }]
        }
      ];
    } else {
      if (params.requesterId) where.requesterId = params.requesterId;
      if (params.assigneeId) where.assigneeId = params.assigneeId;
    }
    if (params.buildingId) where.buildingId = params.buildingId;
    if (params.teamId) where.teamId = params.teamId;
    if (params.origin) where.origin = parseOrigin(params.origin);
    if (params.category) where.category = params.category;

    // Intervalo de abertura do chamado: "até" cobre o dia inteiro informado.
    const openedFrom = params.dateFrom ? new Date(params.dateFrom) : null;
    const openedTo = params.dateTo ? new Date(params.dateTo) : null;
    if (openedTo && !Number.isNaN(openedTo.getTime())) openedTo.setHours(23, 59, 59, 999);
    if (openedFrom && !Number.isNaN(openedFrom.getTime())) {
      where.openedAt = { ...(where.openedAt as object), gte: openedFrom };
    }
    if (openedTo && !Number.isNaN(openedTo.getTime())) {
      where.openedAt = { ...(where.openedAt as object), lte: openedTo };
    }

    if (params.unitPortal) {
      const unitIds = await loadUnitBuildingIds(access.userId);
      if (!unitIds.length) return { rows: [], total: 0 };
      where.buildingId = params.buildingId
        ? params.buildingId
        : { in: unitIds };
      if (params.buildingId && !unitIds.includes(params.buildingId) && !access.canViewAll) {
        return { rows: [], total: 0 };
      }
    }

    const search = params.search?.trim();
    if (search) {
      const asNumber = Number(search.replace(/\D/g, ''));
      const numberFilters: Prisma.GestaoOsWorkOrderWhereInput[] = [];
      if (Number.isFinite(asNumber) && asNumber > 0) {
        numberFilters.push({ displayNumber: asNumber });
        const byOs = await prisma.$queryRawUnsafe<{ id: string }[]>(
          `SELECT "id" FROM "gestao_os_work_orders" WHERE "osNumber" = ${asNumber}`
        );
        if (byOs.length) numberFilters.push({ id: { in: byOs.map((r) => r.id) } });
      }
      where.OR = [
        { category: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { locationLabel: { contains: search, mode: 'insensitive' } },
        { providerName: { contains: search, mode: 'insensitive' } },
        ...numberFilters
      ];
    }

    const pageSize = params.limit && params.limit > 0 ? Math.min(params.limit, 500) : 200;
    const page = params.page && params.page > 0 ? Math.floor(params.page) : 0;
    const [rows, total] = await Promise.all([
      prisma.gestaoOsWorkOrder.findMany({
        where,
        include: workOrderInclude,
        orderBy: workOrderOrderBy(params.sortBy, params.sortDir),
        ...(page ? { skip: (page - 1) * pageSize } : {}),
        take: pageSize
      }),
      page ? prisma.gestaoOsWorkOrder.count({ where }) : Promise.resolve(0)
    ]);
    return { rows: await enrichWorkOrders(rows), total };
  }

  /** Opções dos filtros da Central: pessoas que aparecem em chamados e centros de custo. */
  async filterOptions(includeUsers: boolean) {
    const costCenters = await prisma.costCenter.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' }
    });
    if (!includeUsers) return { costCenters, users: [] };
    const [requesters, assignees] = await Promise.all([
      prisma.gestaoOsWorkOrder.findMany({ distinct: ['requesterId'], select: { requesterId: true } }),
      prisma.gestaoOsWorkOrder.findMany({ distinct: ['assigneeId'], select: { assigneeId: true } })
    ]);
    const ids = [
      ...new Set(
        [...requesters.map((r) => r.requesterId), ...assignees.map((r) => r.assigneeId)].filter(
          (id): id is string => Boolean(id)
        )
      )
    ];
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' }
    });
    return { costCenters, users };
  }

  async getById(id: string, _access?: GestaoOsAccessContext) {
    const row = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id },
      include: workOrderInclude
    });
    if (!row) throw createError('Chamado não encontrado', 404);
    const hydrated = await hydrateEmptyExecutionChecklist(row);
    const source = hydrated
      ? await prisma.gestaoOsWorkOrder.findUnique({
          where: { id },
          include: workOrderInclude
        })
      : row;
    if (!source) throw createError('Chamado não encontrado', 404);
    const [enriched] = await enrichWorkOrders([source]);
    let recurrence90dCount = 0;
    if (row.assetId) {
      const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      recurrence90dCount = await prisma.gestaoOsWorkOrder.count({
        where: {
          assetId: row.assetId,
          openedAt: { gte: since },
          status: { not: 'CANCELLED' }
        }
      });
    }
    let buildingCloseQrRequired = false;
    if (row.buildingId) {
      const building = (await loadBuildingEditalMap([row.buildingId])).get(row.buildingId);
      buildingCloseQrRequired = Boolean(building?.qrToken);
    }
    const responsibleUnit = await buildingUnitLabel(row.buildingId);
    return { ...enriched, recurrence90dCount, buildingCloseQrRequired, responsibleUnit };
  }

  async listTechnicians(companyId?: string | null) {
    const userSelect = {
      id: true,
      name: true,
      email: true,
      cpf: true,
      profilePhotoUrl: true,
      isActive: true,
      employee: { select: { position: true } }
    } as const;

    const toTechnician = (user: {
      id: string;
      name: string;
      email: string;
      cpf: string;
      profilePhotoUrl: string | null;
      employee: { position: string } | null;
    }) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      cpf: user.cpf,
      profilePhotoUrl: user.profilePhotoUrl,
      position: user.employee?.position ?? null
    });

    const openRows = await prisma.gestaoOsWorkOrder.findMany({
      where: { status: { in: OPEN_TECHNICIAN_LOAD_STATUSES }, assigneeId: { not: null } },
      select: { assigneeId: true, dueAt: true }
    });
    const now = Date.now();
    const loadByAssignee = new Map<string, { openCount: number; overdueCount: number }>();
    for (const row of openRows) {
      const id = row.assigneeId;
      if (!id) continue;
      const bucket = loadByAssignee.get(id) ?? { openCount: 0, overdueCount: 0 };
      bucket.openCount += 1;
      if (row.dueAt && row.dueAt.getTime() < now) bucket.overdueCount += 1;
      loadByAssignee.set(id, bucket);
    }

    const withLoad = <T extends { id: string }>(tech: T) => {
      const load = loadByAssignee.get(tech.id);
      return {
        ...tech,
        openCount: load?.openCount ?? 0,
        overdueCount: load?.overdueCount ?? 0
      };
    };

    if (companyId) {
      const members = await prisma.gestaoOsMembership.findMany({
        where: {
          companyId,
          isActive: true,
          profile: { in: ['TECHNICIAN', 'MANAGER', 'ADMIN'] }
        },
        include: { user: { select: userSelect } },
        take: 300
      });
      return members
        .filter((m) => m.user.isActive && m.user.employee && isAssignableGestaoOsTechnician(m.user))
        .map((m) => withLoad(toTechnician(m.user)));
    }

    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        employee: { isNot: null }
      },
      select: userSelect,
      orderBy: { name: 'asc' },
      take: 300
    });
    return users.filter(isAssignableGestaoOsTechnician).map((user) => withLoad(toTechnician(user)));
  }

  async create(
    input: {
      requesterId: string;
      category: string;
      description: string;
      priority?: unknown;
      buildingId?: string | null;
      sectorId?: string | null;
      placeId?: string | null;
      assetId?: string | null;
      attachments?: unknown;
      companyId?: string | null;
      dueAt?: string | null;
      maintenanceType?: unknown;
      relatedWorkOrderId?: string | null;
      autoAssign?: boolean;
      origin?: unknown;
      sacKind?: unknown;
      teamUserIds?: unknown;
      teamId?: string | null;
    },
    access: GestaoOsAccessContext
  ) {
    const category = String(input.category ?? '').trim();
    const description = String(input.description ?? '').trim();
    if (!category) throw createError('Informe a categoria/tipo de serviço', 400);
    if (!description) throw createError('Informe a descrição do problema', 400);

    const origin = parseOrigin(input.origin);

    let buildingId = input.buildingId || null;
    let sectorId = input.sectorId || null;
    let placeId = input.placeId || null;
    if (input.assetId && (!sectorId || !placeId || !buildingId)) {
      const asset = await prisma.gestaoOsAsset.findUnique({
        where: { id: String(input.assetId) },
        select: {
          place: {
            select: { id: true, sectorId: true, sector: { select: { buildingId: true } } }
          }
        }
      });
      if (asset?.place) {
        placeId = placeId || asset.place.id;
        sectorId = sectorId || asset.place.sectorId;
        buildingId = buildingId || asset.place.sector.buildingId;
      }
    }

    if (origin === 'UNPLANNED' && buildingId && (!sectorId || !placeId)) {
      const filled = await ensureBuildingSectorAndPlace(buildingId);
      sectorId = sectorId || filled.sectorId;
      placeId = placeId || filled.placeId;
    }

    if (!buildingId) throw createError('Selecione o prédio', 400);
    if (!sectorId) throw createError('Selecione o andar', 400);
    if (!placeId) throw createError('Selecione o local', 400);

    const companyId = input.companyId || access.companyId || null;
    const priority = parsePriority(input.priority);

    const locationLabel = await buildLocationLabel({
      buildingId,
      sectorId,
      placeId,
      assetId: input.assetId
    });

    const parsedAttachments = parseAttachments(input.attachments) ?? [];
    const sla = await resolveSlaDueAt({
      priority,
      assetId: input.assetId,
      explicitDueAt: input.dueAt,
      origin
    });
    const checklistResponses = await resolveCategoryChecklistResponses(category, companyId);

    let relatedWorkOrderId: string | null = null;
    if (input.relatedWorkOrderId) {
      const related = await prisma.gestaoOsWorkOrder.findUnique({
        where: { id: String(input.relatedWorkOrderId) },
        select: { id: true }
      });
      if (!related) throw createError('Chamado relacionado não encontrado', 400);
      relatedWorkOrderId = related.id;
    } else if (input.assetId) {
      // Sugestão automática de reincidência: último chamado aberto/fechado do mesmo ativo.
      const prev = await prisma.gestaoOsWorkOrder.findFirst({
        where: {
          assetId: input.assetId,
          status: { in: ['COMPLETED', 'CLOSED', 'IN_PROGRESS', 'WAITING_PARTS', 'REWORK'] }
        },
        orderBy: { openedAt: 'desc' },
        select: { id: true }
      });
      relatedWorkOrderId = prev?.id ?? null;
    }

    let assigneeId: string | null = null;
    const buildingMeta = buildingId
      ? (await loadBuildingEditalMap([buildingId])).get(buildingId)
      : undefined;
    if (input.autoAssign) {
      const suggested = await gestaoOsOpsService.suggestAssignee(access, {
        buildingId,
        category
      });
      // Nunca atribuir o próprio solicitante como executor na abertura
      assigneeId =
        suggested?.id && suggested.id !== input.requesterId ? suggested.id : null;
    }
    if (!assigneeId) {
      const candidate =
        buildingMeta?.prepostoUserId || buildingMeta?.managerUserId || null;
      // Preposto/gestor da localidade só vira responsável se não for quem abriu o chamado
      assigneeId = candidate && candidate !== input.requesterId ? candidate : null;
    }

    const sacKind = origin === 'SAC' ? parseSacKind(input.sacKind) : null;

    // Equipe informada na abertura tem prioridade; senão herda a equipe vinculada à localidade.
    let teamId = input.teamId?.trim() || null;
    if (!teamId && buildingId) {
      const defaultTeam = await prisma.gestaoOsTeamBuilding.findFirst({
        where: { buildingId, team: { isActive: true } },
        orderBy: { createdAt: 'asc' },
        select: { teamId: true }
      });
      teamId = defaultTeam?.teamId ?? null;
    }

    const attachments = await stampAttachments(parsedAttachments, input.requesterId, 'OPEN');
    const created = await prisma.$transaction(async (tx) => {
      await lockNumbering(tx);
      const agg = await tx.gestaoOsWorkOrder.aggregate({ _max: { displayNumber: true } });
      const displayNumber = (agg._max.displayNumber ?? 0) + 1;

      return tx.gestaoOsWorkOrder.create({
        data: {
          displayNumber,
          companyId: companyId || null,
          status: GestaoOsStatus.OPEN,
          priority,
          maintenanceType: parseMaintenanceType(input.maintenanceType),
          category,
          description,
          buildingId: buildingId || null,
          sectorId: sectorId || null,
          placeId: placeId || null,
          assetId: input.assetId || null,
          teamId,
          locationLabel,
          requesterId: input.requesterId,
          assigneeId,
          dueAt: sla.dueAt,
          attachments: attachments as Prisma.InputJsonValue,
          ...(checklistResponses.length
            ? { checklistResponses: checklistResponses as Prisma.InputJsonValue }
            : {}),
          events: {
            create: {
              toStatus: GestaoOsStatus.OPEN,
              note: `Chamado aberto · SLA ${sla.slaHoursApplied}h (${sla.source})`,
              actorId: input.requesterId
            }
          }
        },
        include: workOrderInclude
      });
    });

    await persistWorkOrderExtras(created.id, {
      slaHoursApplied: sla.slaHoursApplied,
      relatedWorkOrderId,
      origin,
      sacKind
    });

    const enriched = await this.getById(created.id, access);

    const requester = await prisma.user.findUnique({
      where: { id: input.requesterId },
      select: { email: true, name: true }
    });
    const analysts = await prisma.user.findMany({
      where: {
        isActive: true,
        userPermissions: {
          some: {
            module: GESTAO_OS_ANALISAR_KEY,
            action: PERMISSION_ACCESS_ACTION,
            allowed: true
          }
        }
      },
      select: { email: true, name: true },
      take: 40
    });
    const openKind =
      origin === 'UNPLANNED' ? 'unplanned' : origin === 'SAC' ? 'sac_opened' : 'opened';
    notifyGestaoOsEvent(openKind, notifyPayloadFromWo(enriched), [
      ...(requester ? [requester] : []),
      ...analysts
    ]);
    const routeIds = [
      buildingMeta?.prepostoUserId,
      buildingMeta?.managerUserId,
      origin === 'SAC' || origin === 'UNPLANNED' ? buildingMeta?.responsibleUserId : null
    ].filter((id): id is string => Boolean(id));
    if (routeIds.length) {
      const routed = await prisma.user.findMany({
        where: { id: { in: routeIds } },
        select: { email: true, name: true }
      });
      if (routed.length) {
        notifyGestaoOsEvent(openKind, notifyPayloadFromWo(enriched), routed);
      }
    }
    if (assigneeId) {
      const assignee = await prisma.user.findUnique({
        where: { id: assigneeId },
        select: { email: true, name: true }
      });
      if (assignee) {
        notifyGestaoOsEvent('assigned', notifyPayloadFromWo(enriched), [assignee]);
      }
    }

    return enriched;
  }

  async update(
    id: string,
    actorId: string,
    input: {
      priority?: unknown;
      maintenanceType?: unknown;
      assigneeId?: string | null;
      providerName?: string | null;
      providerId?: string | null;
      category?: string;
      description?: string;
      attachments?: unknown;
      completionNote?: string | null;
      dueAt?: string | null;
      checklistResponses?: unknown;
      safetyChecklistResponses?: unknown;
      safetyPhotoUrl?: string | null;
      signatureRequesterUrl?: string | null;
      signatureTechnicianUrl?: string | null;
      parts?: unknown;
      relatedWorkOrderId?: string | null;
      startPhotoUrl?: string | null;
      endPhotoUrl?: string | null;
      autoAssign?: boolean;
      teamUserIds?: unknown;
      teamId?: string | null;
    },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    if (current.status === 'CLOSED' || current.status === 'CANCELLED') {
      throw createError('OS encerrada ou cancelada não pode ser editada', 400);
    }
    if (
      !isGestaoOsManager(access) &&
      current.assigneeId !== actorId &&
      !(
        Array.isArray((current as { teamUserIds?: unknown }).teamUserIds) &&
        ((current as { teamUserIds?: unknown }).teamUserIds as unknown[]).map(String).includes(actorId)
      ) &&
      current.requesterId !== actorId
    ) {
      throw createError('Sem permissão para editar esta OS', 403);
    }

    // Solicitante só pode editar campos leves; progresso de execução é do responsável/equipe/analista
    const isFieldActor =
      isGestaoOsManager(access) ||
      current.assigneeId === actorId ||
      (Array.isArray((current as { teamUserIds?: unknown }).teamUserIds) &&
        ((current as { teamUserIds?: unknown }).teamUserIds as unknown[])
          .map(String)
          .includes(actorId));
    if (
      !isFieldActor &&
      current.requesterId === actorId &&
      (input.checklistResponses !== undefined ||
        input.safetyChecklistResponses !== undefined ||
        input.safetyPhotoUrl !== undefined ||
        input.parts !== undefined ||
        input.startPhotoUrl !== undefined ||
        input.endPhotoUrl !== undefined ||
        input.signatureTechnicianUrl !== undefined ||
        input.assigneeId !== undefined ||
        input.autoAssign)
    ) {
      throw createError(
        'Somente o técnico responsável (ou a equipe) pode atualizar a execução deste chamado',
        403
      );
    }

    const data: Prisma.GestaoOsWorkOrderUpdateInput = {};
    if (input.priority != null) data.priority = parsePriority(input.priority);
    if (input.maintenanceType !== undefined) {
      data.maintenanceType = parseMaintenanceType(input.maintenanceType);
    }
    let nextAssigneeId: string | null | undefined = undefined;
    if (input.autoAssign) {
      const suggested = await gestaoOsOpsService.suggestAssignee(access, {
        buildingId: current.buildingId,
        category: input.category ?? current.category
      });
      nextAssigneeId = suggested?.id ?? null;
      data.assignee = nextAssigneeId
        ? { connect: { id: nextAssigneeId } }
        : { disconnect: true };
    } else if (input.assigneeId !== undefined) {
      nextAssigneeId = input.assigneeId ? String(input.assigneeId) : null;
      data.assignee = nextAssigneeId
        ? { connect: { id: nextAssigneeId } }
        : { disconnect: true };
    }
    if (input.providerName !== undefined) {
      data.providerName = input.providerName ? String(input.providerName).trim() : null;
    }
    if (input.providerId !== undefined) {
      // Empresa executora (rede credenciada): só o gestor define, e só empresa ativa.
      if (!isGestaoOsManager(access)) {
        throw createError('Só o gestor define a empresa executora da OS', 403);
      }
      if (input.providerId) {
        const provider = await prisma.gestaoOsProvider.findUnique({
          where: { id: String(input.providerId) },
          select: { id: true, name: true, status: true }
        });
        if (!provider) throw createError('Empresa credenciada não encontrada', 404);
        const currentProviderId = (current as { providerId?: string | null }).providerId ?? null;
        if (provider.status !== 'ACTIVE' && provider.id !== currentProviderId) {
          throw createError(
            `A empresa ${provider.name} não está ativa na rede credenciada e não pode receber OS`,
            400
          );
        }
        data.provider = { connect: { id: provider.id } };
        data.providerName = provider.name;
      } else {
        data.provider = { disconnect: true };
        data.providerName = null;
      }
    }
    if (input.teamId !== undefined) {
      data.team = input.teamId ? { connect: { id: String(input.teamId) } } : { disconnect: true };
    }
    if (input.category != null) {
      const category = String(input.category).trim();
      if (!category) throw createError('Categoria inválida', 400);
      data.category = category;
    }
    if (input.description != null) {
      const description = String(input.description).trim();
      if (!description) throw createError('Descrição inválida', 400);
      data.description = description;
    }
    if (input.attachments !== undefined) {
      // Mantém autor, data e fase dos arquivos que já estavam na OS.
      const saved = Array.isArray(current.attachments)
        ? (current.attachments as GestaoOsAttachment[])
        : [];
      const added = (parseAttachments(input.attachments) ?? []).filter(
        (file) => !saved.some((item) => item.url === file.url)
      );
      data.attachments = [...saved, ...added] as Prisma.InputJsonValue;
    }
    if (input.completionNote !== undefined) {
      data.completionNote = input.completionNote ? String(input.completionNote).trim() : null;
    }
    if (input.dueAt !== undefined) {
      const d = input.dueAt ? new Date(input.dueAt) : null;
      data.dueAt = d && !Number.isNaN(d.getTime()) ? d : null;
    }
    if (input.checklistResponses !== undefined) {
      data.checklistResponses = (input.checklistResponses ?? null) as Prisma.InputJsonValue;
    }
    if (input.safetyChecklistResponses !== undefined) {
      data.safetyChecklistResponses = mergeSafetyChecklist(
        input.safetyChecklistResponses
      ) as Prisma.InputJsonValue;
    }
    if (input.safetyPhotoUrl !== undefined) {
      data.safetyPhotoUrl = input.safetyPhotoUrl ? String(input.safetyPhotoUrl).trim() : null;
    }
    if (input.signatureRequesterUrl !== undefined) {
      data.signatureRequesterUrl = input.signatureRequesterUrl
        ? String(input.signatureRequesterUrl).trim()
        : null;
    }
    if (input.signatureTechnicianUrl !== undefined) {
      const raw = input.signatureTechnicianUrl
        ? String(input.signatureTechnicianUrl).trim()
        : '';
      data.signatureTechnicianUrl =
        raw && !/^mobile:/i.test(raw) && !/^app:/i.test(raw) ? raw : null;
    }

    const changes: Array<{ label: string; from: string; to: string }> = [];
    {
      const show = (value: unknown) =>
        value == null || String(value).trim() === '' ? '—' : String(value).trim().slice(0, 160);
      const was = current as unknown as Record<string, unknown> & { assignee?: { name?: string } | null };
      const PRIORITY_PT: Record<string, string> = { LOW: 'Baixa', MEDIUM: 'Média', HIGH: 'Alta', URGENT: 'Urgente' };
      if (data.priority !== undefined && data.priority !== was.priority) {
        changes.push({
          label: 'Prioridade',
          from: PRIORITY_PT[String(was.priority)] ?? show(was.priority),
          to: PRIORITY_PT[String(data.priority)] ?? show(data.priority)
        });
      }
      if (data.maintenanceType !== undefined && data.maintenanceType !== was.maintenanceType) {
        changes.push({ label: 'Tipo de manutenção', from: show(was.maintenanceType), to: show(data.maintenanceType) });
      }
      if (nextAssigneeId !== undefined && nextAssigneeId !== (was.assigneeId ?? null)) {
        const next = nextAssigneeId
          ? await prisma.user.findUnique({ where: { id: nextAssigneeId }, select: { name: true } })
          : null;
        changes.push({ label: 'Responsável', from: show(was.assignee?.name), to: show(next?.name) });
      }
      if (data.providerName !== undefined && (data.providerName ?? null) !== (was.providerName ?? null)) {
        changes.push({ label: 'Empresa/prestador', from: show(was.providerName), to: show(data.providerName) });
      }
      if (data.category !== undefined && data.category !== was.category) {
        changes.push({ label: 'Categoria', from: show(was.category), to: show(data.category) });
      }
      if (data.description !== undefined && data.description !== was.description) {
        changes.push({ label: 'Descrição', from: show(was.description), to: show(data.description) });
      }
      if (data.dueAt !== undefined) {
        const fmt = (value: unknown) =>
          value ? new Date(value as string | Date).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';
        if (fmt(data.dueAt) !== fmt(was.dueAt)) {
          changes.push({ label: 'Prazo', from: fmt(was.dueAt), to: fmt(data.dueAt) });
        }
      }
    }

    await prisma.gestaoOsWorkOrder.update({
      where: { id },
      data,
      include: workOrderInclude
    });
    if (changes.length) {
      await this.appendChangeLog(id, actorId, changes);
      recordGestaoOsAudit({
        userId: actorId,
        action: 'UPDATE',
        workOrderId: id,
        osLabel: gestaoOsAuditLabel(current),
        summary: `Alterou ${changes.map((c) => c.label.toLowerCase()).join(', ')} da OS`,
        oldData: Object.fromEntries(changes.map((c) => [c.label, c.from])),
        newData: Object.fromEntries(changes.map((c) => [c.label, c.to]))
      });
    }

    const extras: Parameters<typeof persistWorkOrderExtras>[1] = {};
    if (input.parts !== undefined) extras.parts = parseParts(input.parts);
    if (input.relatedWorkOrderId !== undefined) {
      extras.relatedWorkOrderId = input.relatedWorkOrderId
        ? String(input.relatedWorkOrderId)
        : null;
    }
    if (input.startPhotoUrl !== undefined) {
      extras.startPhotoUrl = input.startPhotoUrl ? String(input.startPhotoUrl).trim() : null;
    }
    if (input.endPhotoUrl !== undefined) {
      extras.endPhotoUrl = input.endPhotoUrl ? String(input.endPhotoUrl).trim() : null;
    }
    if (input.teamUserIds !== undefined) extras.teamUserIds = parseTeamUserIds(input.teamUserIds);
    if (Object.keys(extras).length) await persistWorkOrderExtras(id, extras);

    const enriched = await this.getById(id, access);
    if (nextAssigneeId && nextAssigneeId !== current.assigneeId) {
      const assignee = await prisma.user.findUnique({
        where: { id: nextAssigneeId },
        select: { email: true, name: true }
      });
      if (assignee) {
        notifyGestaoOsEvent('assigned', notifyPayloadFromWo(enriched), [assignee]);
      }
    }
    if (input.parts !== undefined) {
      notifyGestaoOsEvent(
        'parts',
        notifyPayloadFromWo(enriched),
        [enriched.requester, enriched.assignee].filter(Boolean) as Array<{
          email?: string | null;
          name?: string | null;
        }>
      );
    }

    void actorId;
    return enriched;
  }

  /** Inclui arquivos em uma OS já aberta, em qualquer fase até o encerramento. */
  async addAttachments(
    id: string,
    actorId: string,
    value: unknown,
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    const team = (current as { teamUserIds?: unknown }).teamUserIds;
    const allowed =
      isGestaoOsManager(access) ||
      current.requesterId === actorId ||
      current.assigneeId === actorId ||
      (Array.isArray(team) && team.map(String).includes(actorId)) ||
      (!!access.executorProviderId && current.providerId === access.executorProviderId);
    if (!allowed) throw createError('Sem permissão para anexar arquivos nesta OS', 403);

    const incoming = (parseAttachments(value) ?? []).filter((file) =>
      file.url.startsWith('/uploads/gestao-os/')
    );
    if (!incoming.length) throw createError('Selecione ao menos um arquivo', 400);

    await prisma.$transaction(async (tx) => {
      // Trava a linha para dois envios ao mesmo tempo não se sobrescreverem.
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, attachments: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (row.status === 'CLOSED' || row.status === 'CANCELLED') {
        throw createError('OS encerrada ou cancelada não aceita novos anexos', 400);
      }
      const existing = Array.isArray(row.attachments)
        ? (row.attachments as GestaoOsAttachment[])
        : [];
      const stamped = await stampAttachments(incoming, actorId, row.status);
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: { attachments: [...existing, ...stamped] as Prisma.InputJsonValue }
      });
    });

    return this.getById(id, access);
  }

  // ─── Cronograma, evolução física e medições (requisito 29) ──────────

  private assertScheduleOpen(current: { status: string }, what: string) {
    if (current.status === 'CLOSED' || current.status === 'CANCELLED') {
      throw createError(`OS encerrada ou cancelada não aceita ${what}`, 400);
    }
  }

  private canExecuteOs(current: { assigneeId?: string | null }, actorId: string, access: GestaoOsAccessContext) {
    const team = (current as { teamUserIds?: unknown }).teamUserIds;
    return (
      isGestaoOsManager(access) ||
      current.assigneeId === actorId ||
      (Array.isArray(team) && team.map(String).includes(actorId))
    );
  }

  /**
   * Salva as etapas do cronograma (só o gestor). Antes do planejamento inicial, livre.
   * Depois, qualquer mudança de quantidade, preço ou prazo é reprogramação e exige justificativa.
   */
  async saveSchedule(
    id: string,
    actorId: string,
    input: { stages?: unknown; reason?: unknown },
    access: GestaoOsAccessContext
  ) {
    if (!isScheduleManager(access)) throw createError('Só o gestor (Analisar OS) monta e reprograma o cronograma', 403);
    const current = await this.getById(id, access);
    this.assertScheduleOpen(current, 'mudanças no cronograma');
    if (!Array.isArray(input.stages)) throw createError('Envie as etapas do cronograma', 400);
    if (input.stages.length === 0) throw createError('Cadastre ao menos uma etapa', 400);
    if (input.stages.length > 100) throw createError('Máximo de 100 etapas por OS', 400);
    const incoming = input.stages.map((s, i) => normalizeStageInput(s, i));
    const reason = String(input.reason ?? '').trim();
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { schedule: true, scheduleLog: true, measurements: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const schedule = parseSchedule(row.schedule);
      const log = parseScheduleLog(row.scheduleLog);
      const measured = measuredQtyByStage(parseMeasurements(row.measurements));
      const byId = new Map(schedule.stages.map((s) => [s.id, s]));
      const now = new Date().toISOString();
      const changes: NonNullable<GestaoOsScheduleLogEntry['changes']> = [];
      const nextStages: GestaoOsStage[] = [];

      for (const stage of incoming) {
        const prev = stage.id ? byId.get(stage.id) : undefined;
        if (!prev) {
          nextStages.push({ ...stage, id: randomBytes(6).toString('hex'), progress: [] });
          if (schedule.baselineAt) {
            changes.push({
              stage: stage.name,
              label: 'Etapa incluída',
              from: '—',
              to: `${fmtNum(stage.plannedQty)} ${stage.unit} × ${fmtMoney(stage.unitPrice)}`
            });
          }
          continue;
        }
        byId.delete(prev.id);
        const minQty = Math.max(stageExecutedQty(prev), measured.get(prev.id) ?? 0);
        if (stage.plannedQty < minQty) {
          throw createError(
            `A quantidade prevista de "${stage.name}" não pode ficar abaixo do já executado ou medido (${fmtNum(minQty)} ${prev.unit})`,
            400
          );
        }
        if (schedule.baselineAt) {
          const diff = (label: string, from: string, to: string) => {
            if (from !== to) changes.push({ stage: stage.name, label, from, to });
          };
          diff('Descrição', prev.name, stage.name);
          diff('Unidade', prev.unit, stage.unit);
          diff('Quantidade prevista', fmtNum(prev.plannedQty), fmtNum(stage.plannedQty));
          diff('Preço unitário', fmtMoney(prev.unitPrice), fmtMoney(stage.unitPrice));
          diff('Início previsto', fmtDate(prev.plannedStart), fmtDate(stage.plannedStart));
          diff('Fim previsto', fmtDate(prev.plannedEnd), fmtDate(stage.plannedEnd));
          diff('Marco', prev.milestone ? 'Sim' : 'Não', stage.milestone ? 'Sim' : 'Não');
        }
        nextStages.push({ ...prev, ...stage, id: prev.id });
      }
      for (const removed of byId.values()) {
        if (stageExecutedQty(removed) > 0 || (measured.get(removed.id) ?? 0) > 0) {
          throw createError(`A etapa "${removed.name}" já tem execução ou medição e não pode ser retirada`, 400);
        }
        if (schedule.baselineAt) {
          changes.push({
            stage: removed.name,
            label: 'Etapa retirada',
            from: `${fmtNum(removed.plannedQty)} ${removed.unit}`,
            to: '—'
          });
        }
      }

      let entry: GestaoOsScheduleLogEntry;
      if (schedule.baselineAt) {
        if (changes.length === 0) throw createError('Nenhuma mudança no cronograma', 400);
        if (reason.length < 10) throw createError('Informe a justificativa da reprogramação (mín. 10 caracteres)', 400);
        if (reason.length > 1000) throw createError('Justificativa muito longa (máx. 1000 caracteres)', 400);
        entry = {
          id: randomBytes(8).toString('hex'),
          at: now,
          byId: actorId,
          byName: actor?.name,
          kind: 'REPROGRAM',
          title: 'Cronograma reprogramado',
          reason,
          changes
        };
      } else {
        entry = {
          id: randomBytes(8).toString('hex'),
          at: now,
          byId: actorId,
          byName: actor?.name,
          kind: 'STAGES_SAVED',
          title: 'Etapas do cronograma salvas',
          detail: `${nextStages.length} etapa(s); valor previsto ${fmtMoney(
            nextStages.reduce((a, s) => a + s.plannedQty * s.unitPrice, 0)
          )}`
        };
      }
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          schedule: { ...schedule, stages: nextStages } as unknown as Prisma.InputJsonValue,
          scheduleLog: [...log, entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getById(id, access);
  }

  /** Fecha o planejamento inicial: guarda a cópia das etapas para comparar com o executado. */
  async setScheduleBaseline(id: string, actorId: string, access: GestaoOsAccessContext) {
    if (!isScheduleManager(access)) throw createError('Só o gestor (Analisar OS) fecha o planejamento inicial', 403);
    const current = await this.getById(id, access);
    this.assertScheduleOpen(current, 'mudanças no cronograma');
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { schedule: true, scheduleLog: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const schedule = parseSchedule(row.schedule);
      if (schedule.baselineAt) throw createError('O planejamento inicial já foi fechado', 400);
      if (schedule.stages.length === 0) throw createError('Cadastre as etapas antes de fechar o planejamento', 400);
      const now = new Date().toISOString();
      const total = schedule.stages.reduce((a, s) => a + s.plannedQty * s.unitPrice, 0);
      const entry: GestaoOsScheduleLogEntry = {
        id: randomBytes(8).toString('hex'),
        at: now,
        byId: actorId,
        byName: actor?.name,
        kind: 'BASELINE',
        title: 'Planejamento inicial fechado',
        detail: `${schedule.stages.length} etapa(s); valor previsto ${fmtMoney(total)}. Preços unitários aprovados e travados.`
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          schedule: {
            baselineAt: now,
            baselineById: actorId,
            baselineByName: actor?.name,
            stages: schedule.stages.map((s) => ({
              ...s,
              baseline: {
                plannedQty: s.plannedQty,
                unitPrice: s.unitPrice,
                plannedStart: s.plannedStart,
                plannedEnd: s.plannedEnd
              }
            }))
          } as unknown as Prisma.InputJsonValue,
          scheduleLog: [...parseScheduleLog(row.scheduleLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getById(id, access);
  }

  /** Evolução física: quantidade executada acumulada de uma etapa (técnico, equipe ou gestor). */
  async addStageProgress(
    id: string,
    actorId: string,
    input: { stageId?: unknown; executedQty?: unknown; note?: unknown },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    if (!this.canExecuteOs(current, actorId, access)) {
      throw createError('Só o técnico, a equipe ou o gestor registram a evolução física', 403);
    }
    if (findOpenSuspension((current as { suspensions?: unknown }).suspensions)) {
      throw createError('A OS está suspensa. Retome a OS antes de registrar a evolução', 400);
    }
    if (current.status !== 'IN_PROGRESS' && current.status !== 'WAITING_PARTS') {
      throw createError('Só dá para registrar a evolução com a OS em execução ou aguardando peça', 400);
    }
    const stageId = String(input.stageId ?? '');
    const executedQty = round4(Number(String(input.executedQty ?? '').replace(',', '.')));
    if (!Number.isFinite(executedQty) || executedQty < 0) throw createError('Informe a quantidade executada', 400);
    const note = String(input.note ?? '').trim().slice(0, 500) || undefined;
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, schedule: true, scheduleLog: true, progressLogs: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const schedule = parseSchedule(row.schedule);
      if (!schedule.baselineAt) throw createError('Feche o planejamento inicial antes de registrar a evolução', 400);
      const stage = schedule.stages.find((s) => s.id === stageId);
      if (!stage) throw createError('Etapa não encontrada', 404);
      const last = stageExecutedQty(stage);
      if (executedQty < last) {
        throw createError(`A quantidade não pode ser menor que o último registro (${fmtNum(last)} ${stage.unit})`, 400);
      }
      if (executedQty === last) throw createError('A quantidade é igual ao último registro', 400);
      if (executedQty > stage.plannedQty) {
        throw createError(
          `A quantidade passa do previsto (${fmtNum(stage.plannedQty)} ${stage.unit}). Peça ao gestor para reprogramar a etapa`,
          400
        );
      }
      const now = new Date().toISOString();
      stage.progress = [...(stage.progress ?? []), { at: now, byId: actorId, byName: actor?.name, executedQty, note }];
      const total = schedule.stages.reduce((a, s) => a + s.plannedQty * s.unitPrice, 0);
      const done = schedule.stages.reduce((a, s) => a + stageExecutedQty(s) * s.unitPrice, 0);
      const physical = total > 0 ? Math.floor((done / total) * 100) : 0;
      const stagePct = Math.round((executedQty / stage.plannedQty) * 100);
      const description = `Cronograma: ${stage.name} com ${fmtNum(executedQty)} de ${fmtNum(stage.plannedQty)} ${stage.unit} (${stagePct}%)${note ? `. ${note}` : ''}`;

      // A evolução também entra no Andamento (requisito 27), sem baixar o percentual já registrado.
      const progressLogs = Array.isArray(row.progressLogs) ? (row.progressLogs as unknown as GestaoOsProgressEntry[]) : [];
      const lastPercent = progressLogs.length ? progressLogs[progressLogs.length - 1].percent : 0;
      const progressEntry: GestaoOsProgressEntry = {
        id: randomBytes(8).toString('hex'),
        at: now,
        byId: actorId,
        byName: actor?.name,
        description: description.slice(0, 1000),
        percent: Math.max(lastPercent, physical),
        phase: row.status,
        photos: []
      };
      const entry: GestaoOsScheduleLogEntry = {
        id: randomBytes(8).toString('hex'),
        at: now,
        byId: actorId,
        byName: actor?.name,
        kind: 'PROGRESS',
        title: 'Evolução física registrada',
        detail: `${stage.name}: ${fmtNum(last)} → ${fmtNum(executedQty)} ${stage.unit} (${stagePct}%). Físico da OS: ${physical}%${note ? `. ${note}` : ''}`
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          schedule: schedule as unknown as Prisma.InputJsonValue,
          progressLogs: [...progressLogs, progressEntry] as unknown as Prisma.InputJsonValue,
          scheduleLog: [...parseScheduleLog(row.scheduleLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getById(id, access);
  }

  /** Nova medição: quantidade executada no período × preço unitário aprovado da etapa. Fica pendente. */
  async createMeasurement(
    id: string,
    actorId: string,
    input: { periodStart?: unknown; periodEnd?: unknown; note?: unknown; items?: unknown },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    if (!this.canExecuteOs(current, actorId, access)) {
      throw createError('Só o técnico, a equipe ou o gestor lançam medição', 403);
    }
    this.assertScheduleOpen(current, 'novas medições');
    if (findOpenSuspension((current as { suspensions?: unknown }).suspensions)) {
      throw createError('A OS está suspensa. Retome a OS antes de lançar medição', 400);
    }
    const periodStart = parseIsoDate(input.periodStart, 'início do período');
    const periodEnd = parseIsoDate(input.periodEnd, 'fim do período');
    if (periodEnd < periodStart) throw createError('O fim do período é antes do início', 400);
    const note = String(input.note ?? '').trim().slice(0, 500) || undefined;
    const rawItems = Array.isArray(input.items) ? input.items : [];
    const wanted = new Map<string, number>();
    for (const raw of rawItems) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const qty = round4(Number(String(r.quantity ?? '').replace(',', '.')));
      if (!Number.isFinite(qty) || qty < 0) throw createError('Quantidade inválida na medição', 400);
      if (qty > 0) wanted.set(String(r.stageId ?? ''), qty);
    }
    if (wanted.size === 0) throw createError('Informe a quantidade medida de ao menos uma etapa', 400);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { schedule: true, scheduleLog: true, measurements: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const schedule = parseSchedule(row.schedule);
      if (!schedule.baselineAt) throw createError('Feche o planejamento inicial antes de medir', 400);
      const measurements = parseMeasurements(row.measurements);
      const measured = measuredQtyByStage(measurements);
      const items: GestaoOsMeasurementItem[] = [];
      for (const [stageId, quantity] of wanted) {
        const stage = schedule.stages.find((s) => s.id === stageId);
        if (!stage) throw createError('Etapa da medição não encontrada', 404);
        const saldo = round4(stage.plannedQty - (measured.get(stage.id) ?? 0));
        if (quantity > saldo) {
          throw createError(
            `"${stage.name}": a medição passa do saldo previsto (${fmtNum(saldo)} ${stage.unit}). Reprograme a etapa antes`,
            400
          );
        }
        items.push({
          stageId: stage.id,
          stageName: stage.name,
          unit: stage.unit,
          quantity,
          unitPrice: stage.unitPrice,
          amount: round2(quantity * stage.unitPrice)
        });
      }
      const now = new Date().toISOString();
      const number = measurements.reduce((max, m) => Math.max(max, m.number), 0) + 1;
      const total = round2(items.reduce((a, i) => a + i.amount, 0));
      const measurement: GestaoOsMeasurement = {
        id: randomBytes(8).toString('hex'),
        number,
        periodStart,
        periodEnd,
        note,
        items,
        total,
        status: 'PENDING',
        createdAt: now,
        createdById: actorId,
        createdByName: actor?.name
      };
      const entry: GestaoOsScheduleLogEntry = {
        id: randomBytes(8).toString('hex'),
        at: now,
        byId: actorId,
        byName: actor?.name,
        kind: 'MEASUREMENT',
        title: `Medição nº ${number} lançada (aguardando aprovação)`,
        detail: `Período ${fmtDate(periodStart)} a ${fmtDate(periodEnd)}: ${items
          .map((i) => `${i.stageName} ${fmtNum(i.quantity)} ${i.unit} × ${fmtMoney(i.unitPrice)} = ${fmtMoney(i.amount)}`)
          .join('; ')}. Total ${fmtMoney(total)}`
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          measurements: [...measurements, measurement] as unknown as Prisma.InputJsonValue,
          scheduleLog: [...parseScheduleLog(row.scheduleLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getById(id, access);
  }

  /** Aprova ou rejeita uma medição pendente (gestor; quem lançou não decide a própria, salvo administrador). */
  async decideMeasurement(
    id: string,
    actorId: string,
    input: { measurementId?: unknown; decision?: unknown; reason?: unknown },
    access: GestaoOsAccessContext
  ) {
    if (!isScheduleManager(access)) throw createError('Só o gestor (Analisar OS) aprova ou rejeita medição', 403);
    const current = await this.getById(id, access);
    this.assertScheduleOpen(current, 'decisão de medição');
    const decision = String(input.decision ?? '').toUpperCase();
    if (decision !== 'APPROVE' && decision !== 'REJECT') throw createError('Decisão inválida', 400);
    const reason = String(input.reason ?? '').trim();
    if (decision === 'REJECT' && reason.length < 5) throw createError('Informe o motivo da rejeição', 400);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    // Req 07: alçada de valor para aprovar medição. Acima dela não conclui; registra e segue para quem tem alçada.
    if (decision === 'APPROVE') {
      const pending = parseMeasurements(
        (await prisma.gestaoOsWorkOrder.findUnique({ where: { id }, select: { measurements: true } }))?.measurements
      ).find((x) => x.id === String(input.measurementId ?? ''));
      if (pending && pending.status === 'PENDING') {
        const limit = await effectiveApprovalLimit(actorId, 'MEASUREMENT');
        if (!limitCovers(limit, pending.total)) {
          await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
            const row = await tx.gestaoOsWorkOrder.findUnique({ where: { id }, select: { scheduleLog: true } });
            const entry: GestaoOsScheduleLogEntry = {
              id: randomBytes(8).toString('hex'),
              at: new Date().toISOString(),
              byId: actorId,
              byName: actor?.name,
              kind: 'MEASUREMENT_FORWARDED',
              title: `Medição nº ${pending.number} acima da alçada: encaminhada à alçada superior`,
              detail: `Alçada de ${actor?.name ?? 'quem tentou aprovar'}: ${limitLabel(limit)}; medição de ${fmtMoney(pending.total)}. Aguarda aprovador com alçada suficiente.`
            };
            await tx.gestaoOsWorkOrder.update({
              where: { id },
              data: { scheduleLog: [...parseScheduleLog(row?.scheduleLog), entry] as unknown as Prisma.InputJsonValue }
            });
          });
          throw createError(aboveLimitMessage('MEASUREMENT', limit, pending.total), 403);
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { measurements: true, scheduleLog: true, commitmentId: true, displayNumber: true, osNumber: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const measurements = parseMeasurements(row.measurements);
      const m = measurements.find((x) => x.id === String(input.measurementId ?? ''));
      if (!m) throw createError('Medição não encontrada', 404);
      if (m.status !== 'PENDING') throw createError('Esta medição já foi decidida', 400);
      if (m.createdById === actorId && !access.isAdmin) {
        throw createError('Quem lançou a medição não pode aprovar ou rejeitar a própria', 403);
      }
      const now = new Date().toISOString();
      m.status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      m.decidedAt = now;
      m.decidedById = actorId;
      m.decidedByName = actor?.name;
      if (decision === 'REJECT') m.rejectReason = reason.slice(0, 500);
      // Req 10: com empenho vinculado, a aprovação consome o saldo e é bloqueada se não houver saldo.
      let commitmentNote = '';
      if (decision === 'APPROVE' && row.commitmentId) {
        const osLabel = `OS ${row.osNumber ?? row.displayNumber}`;
        const used = await consumeCommitmentInTx(tx, {
          commitmentId: row.commitmentId,
          amount: m.total,
          reason: `Medição nº ${m.number} aprovada (${fmtDate(m.periodStart)} a ${fmtDate(m.periodEnd)})`,
          sourceType: 'GESTAO_OS_MEASUREMENT',
          sourceId: m.id,
          sourceLabel: `Medição nº ${m.number} da ${osLabel}`,
          workOrderId: id,
          byId: actorId,
          byName: actor?.name
        });
        m.commitmentNumber = used.number;
        commitmentNote = `. Empenho ${used.number}: saldo após a medição ${fmtMoney(used.balanceAfter)}`;
      }
      const entry: GestaoOsScheduleLogEntry = {
        id: randomBytes(8).toString('hex'),
        at: now,
        byId: actorId,
        byName: actor?.name,
        kind: decision === 'APPROVE' ? 'MEASUREMENT_APPROVED' : 'MEASUREMENT_REJECTED',
        title: `Medição nº ${m.number} ${decision === 'APPROVE' ? 'aprovada' : 'rejeitada'}`,
        detail: `Total ${fmtMoney(m.total)}${decision === 'REJECT' ? `. Motivo: ${m.rejectReason}` : ''}${commitmentNote}`
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          measurements: measurements as unknown as Prisma.InputJsonValue,
          scheduleLog: [...parseScheduleLog(row.scheduleLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getById(id, access);
  }

  /** Empenho da OS: atual e os que podem ser escolhidos (contratos do centro de custo do prédio). */
  async getCommitmentInfo(id: string, access: GestaoOsAccessContext) {
    const current = await this.getById(id, access);
    const row = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id },
      select: { commitmentId: true, building: { select: { costCenterId: true } } }
    });
    const costCenterId = row?.building?.costCenterId ?? null;
    const manager = isScheduleManager(access);
    const selected = row?.commitmentId
      ? await contractCommitmentService.summaryForCommitment(row.commitmentId)
      : null;
    // Primeiro os empenhos dos contratos do centro de custo do prédio; sem nenhum, mostra todos.
    let options = manager ? await contractCommitmentService.optionsForCostCenter(costCenterId) : [];
    let filteredByCostCenter = !!costCenterId;
    if (manager && costCenterId && options.length === 0) {
      options = await contractCommitmentService.optionsForCostCenter(null);
      filteredByCostCenter = false;
    }
    return {
      workOrderId: current.id,
      selected,
      options,
      filteredByCostCenter,
      canSet: isScheduleManager(access) && current.status !== 'CLOSED' && current.status !== 'CANCELLED'
    };
  }

  /** Vincula (ou retira) o empenho que paga as medições da OS. Só o gestor (Analisar OS). */
  async setCommitment(id: string, actorId: string, input: { commitmentId?: unknown }, access: GestaoOsAccessContext) {
    if (!isScheduleManager(access)) throw createError('Só o gestor (Analisar OS) define o empenho da OS', 403);
    const current = await this.getById(id, access);
    this.assertScheduleOpen(current, 'troca de empenho');
    const commitmentId = input.commitmentId ? String(input.commitmentId) : null;
    let label = 'Empenho retirado da OS';
    if (commitmentId) {
      const c = await prisma.contractCommitment.findUnique({ where: { id: commitmentId }, select: { number: true, contractId: true } });
      if (!c) throw createError('Empenho não encontrado', 404);
      const contract = await prisma.contract.findUnique({
        where: { id: c.contractId },
        select: { number: true, status: true, endDate: true }
      });
      if (!contract) throw createError('Contrato do empenho não encontrado', 404);
      assertContractOperational(contract, 'vincular este empenho');
      label = `Empenho ${c.number} (contrato ${contract.number}) vinculado à OS`;
    }
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({ where: { id }, select: { scheduleLog: true } });
      const entry: GestaoOsScheduleLogEntry = {
        id: randomBytes(8).toString('hex'),
        at: new Date().toISOString(),
        byId: actorId,
        byName: actor?.name,
        kind: 'STAGES_SAVED',
        title: label
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          commitmentId,
          scheduleLog: [...parseScheduleLog(row?.scheduleLog), entry] as unknown as Prisma.InputJsonValue
        }
      });
    });
    return this.getCommitmentInfo(id, access);
  }

  /** Registro de andamento da execução; só acrescenta, nunca edita nem apaga. */
  async addProgress(
    id: string,
    actorId: string,
    input: { description?: unknown; percent?: unknown; photos?: unknown },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    if (findOpenSuspension((current as { suspensions?: unknown }).suspensions)) {
      throw createError('A OS está suspensa. Retome a OS antes de registrar andamento', 400);
    }
    const team = (current as { teamUserIds?: unknown }).teamUserIds;
    const allowed =
      isGestaoOsManager(access) ||
      current.assigneeId === actorId ||
      (Array.isArray(team) && team.map(String).includes(actorId)) ||
      (!!access.executorProviderId && current.providerId === access.executorProviderId);
    if (!allowed) {
      throw createError('Só o técnico, a equipe ou o gestor registram andamento', 403);
    }

    const description = String(input.description ?? '').trim();
    if (description.length < 3) throw createError('Descreva o andamento', 400);
    if (description.length > 1000) throw createError('Descrição muito longa (máx. 1000 caracteres)', 400);
    const percent = Number(input.percent);
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      throw createError('Informe o percentual executado entre 0 e 100', 400);
    }
    const photos = (parseAttachments(input.photos) ?? [])
      .filter((file) => file.url.startsWith('/uploads/gestao-os/'))
      .slice(0, 10)
      .map(({ url, name, mimeType }) => ({ url, name, mimeType }));

    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, progressLogs: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (row.status !== 'IN_PROGRESS' && row.status !== 'WAITING_PARTS') {
        throw createError(
          'Só dá para registrar andamento com a OS em execução ou aguardando peça',
          400
        );
      }
      const logs = Array.isArray(row.progressLogs)
        ? (row.progressLogs as GestaoOsProgressEntry[])
        : [];
      const lastPercent = logs.length ? logs[logs.length - 1].percent : 0;
      if (percent < lastPercent) {
        throw createError(`O percentual não pode ser menor que o último registro (${lastPercent}%)`, 400);
      }
      const entry: GestaoOsProgressEntry = {
        id: randomBytes(8).toString('hex'),
        at: new Date().toISOString(),
        byId: actorId,
        byName: actor?.name,
        description,
        percent,
        phase: row.status,
        photos
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: { progressLogs: [...logs, entry] as Prisma.InputJsonValue }
      });
    });

    return this.getById(id, access);
  }

  private assertCanSuspend(
    current: { assigneeId?: string | null },
    actorId: string,
    access: GestaoOsAccessContext
  ) {
    const team = (current as { teamUserIds?: unknown }).teamUserIds;
    const allowed =
      isGestaoOsManager(access) ||
      current.assigneeId === actorId ||
      (Array.isArray(team) && team.map(String).includes(actorId));
    if (!allowed) {
      throw createError('Só o técnico, a equipe ou o gestor suspendem ou retomam a OS', 403);
    }
  }

  /** Suspende a OS com motivo: o prazo (SLA) e o tempo de execução param até retomar. */
  async suspend(id: string, actorId: string, input: { reason?: unknown }, access: GestaoOsAccessContext) {
    const current = await this.getById(id, access);
    this.assertCanSuspend(current, actorId, access);
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 3) throw createError('Informe o motivo da suspensão', 400);
    if (reason.length > 500) throw createError('Motivo muito longo (máx. 500 caracteres)', 400);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: {
          status: true,
          suspensions: true,
          startedAt: true,
          executionMs: true,
          lastExecutionResumeAt: true
        }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (!SUSPENDABLE_STATUSES.includes(row.status)) {
        throw createError('A OS não pode ser suspensa nesta fase', 400);
      }
      const list = parseSuspensions(row.suspensions);
      if (findOpenSuspension(list)) throw createError('A OS já está suspensa', 400);
      // Para o relógio de execução (só conta enquanto em execução).
      const clock = applyExecutionClock({
        currentStatus: row.status,
        nextStatus: 'WAITING_PARTS',
        now,
        startedAt: row.startedAt,
        executionMs: row.executionMs,
        lastExecutionResumeAt: row.lastExecutionResumeAt
      });
      const entry: GestaoOsSuspension = {
        id: randomBytes(8).toString('hex'),
        at: now.toISOString(),
        byId: actorId,
        byName: actor?.name,
        reason,
        phase: row.status
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          suspensions: [...list, entry] as Prisma.InputJsonValue,
          executionMs: clock.executionMs,
          lastExecutionResumeAt: clock.lastExecutionResumeAt
        }
      });
    });

    return this.getById(id, access);
  }

  /** Retoma a OS: empurra o prazo pelo tempo parado e religa o relógio de execução. */
  async resume(id: string, actorId: string, access: GestaoOsAccessContext) {
    const current = await this.getById(id, access);
    this.assertCanSuspend(current, actorId, access);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, suspensions: true, dueAt: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const list = parseSuspensions(row.suspensions);
      const open = findOpenSuspension(list);
      if (!open) throw createError('A OS não está suspensa', 400);
      const pausedMs = Math.max(0, now.getTime() - new Date(open.at).getTime());
      const next = list.map((item) =>
        item.id === open.id
          ? { ...item, resumedAt: now.toISOString(), resumedById: actorId, resumedByName: actor?.name }
          : item
      );
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          suspensions: next as Prisma.InputJsonValue,
          ...(row.dueAt ? { dueAt: new Date(row.dueAt.getTime() + pausedMs) } : {}),
          ...(row.status === 'IN_PROGRESS' ? { lastExecutionResumeAt: now } : {})
        }
      });
    });

    return this.getById(id, access);
  }

  /** Só o gestor: volta a OS para a fase anterior, com justificativa registrada na linha do tempo. */
  async revertStep(id: string, actorId: string, input: { reason?: unknown }, access: GestaoOsAccessContext) {
    if (!isGestaoOsManager(access)) throw createError('Só o gestor pode voltar a etapa da OS', 403);
    const current = await this.getById(id, access);
    if (findOpenSuspension((current as { suspensions?: unknown }).suspensions)) {
      throw createError('A OS está suspensa. Retome a OS antes de voltar a etapa', 400);
    }
    const target = REVERT_TARGET[current.status];
    if (!target) {
      throw createError(`Não dá para voltar a etapa de uma OS ${STATUS_FEED_LABELS[current.status]}`, 400);
    }
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 3) throw createError('Informe a justificativa para voltar a etapa', 400);
    if (reason.length > 500) throw createError('Justificativa muito longa (máx. 500 caracteres)', 400);

    const now = new Date();
    const clock = applyExecutionClock({
      currentStatus: current.status,
      nextStatus: target,
      now,
      startedAt: current.startedAt,
      executionMs: (current as { executionMs?: number | null }).executionMs,
      lastExecutionResumeAt: (current as { lastExecutionResumeAt?: string | null }).lastExecutionResumeAt
    });
    const changed = await prisma.gestaoOsWorkOrder.updateMany({
      where: { id, status: current.status },
      data: {
        status: target,
        executionMs: clock.executionMs,
        lastExecutionResumeAt: clock.lastExecutionResumeAt,
        ...(current.status === 'COMPLETED' ? { completedAt: null } : {})
      }
    });
    if (changed.count === 0) {
      throw createError('A OS mudou de fase enquanto você operava. Atualize a tela e tente de novo', 409);
    }
    await prisma.gestaoOsWorkOrderEvent.create({
      data: {
        workOrderId: id,
        fromStatus: current.status,
        toStatus: target,
        note: `Etapa revertida: ${reason}`,
        actorId
      }
    });

    const enriched = await this.getById(id, access);
    recordGestaoOsAudit({
      userId: actorId,
      action: 'UPDATE',
      workOrderId: id,
      osLabel: gestaoOsAuditLabel(enriched),
      summary: `Voltou a etapa da OS: ${STATUS_FEED_LABELS[current.status]} → ${STATUS_FEED_LABELS[target]}`,
      oldData: { fase: STATUS_FEED_LABELS[current.status] },
      newData: { fase: STATUS_FEED_LABELS[target], justificativa: reason }
    });
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true, email: true } });
    notifyGestaoOsEvent(
      'status',
      { ...notifyPayloadFromWo(enriched), actorName: actor?.name, note: `Etapa revertida: ${reason}` },
      [enriched.requester, enriched.assignee].filter(Boolean) as Array<{
        email?: string | null;
        name?: string | null;
      }>
    );
    return enriched;
  }

  private assertCanInspect(current: { assigneeId?: string | null }, actorId: string, access: GestaoOsAccessContext) {
    const team = (current as { teamUserIds?: unknown }).teamUserIds;
    const allowed =
      isGestaoOsManager(access) ||
      current.assigneeId === actorId ||
      (Array.isArray(team) && team.map(String).includes(actorId));
    if (!allowed) {
      throw createError('Só o técnico, a equipe ou o gestor registram a fiscalização', 403);
    }
  }

  private inspectionEvidences(value: unknown): GestaoOsAttachment[] {
    return (parseAttachments(value) ?? [])
      .filter((file) => file.url.startsWith('/uploads/gestao-os/'))
      .slice(0, 10)
      .map(({ url, name, mimeType }) => ({ url, name, mimeType }));
  }

  /** Constatação ou inconformidade da fiscalização; só acrescenta, nunca edita nem apaga. */
  async addInspection(
    id: string,
    actorId: string,
    input: { kind?: unknown; description?: unknown; evidences?: unknown },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    this.assertCanInspect(current, actorId, access);

    const kind = input.kind === 'NONCONFORMITY' ? 'NONCONFORMITY' : 'OBSERVATION';
    const description = String(input.description ?? '').trim();
    if (description.length < 5) throw createError('Descreva a constatação (mínimo 5 caracteres)', 400);
    if (description.length > 2000) throw createError('Descrição muito longa (máx. 2000 caracteres)', 400);
    const evidences = this.inspectionEvidences(input.evidences);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, inspections: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (!['IN_PROGRESS', 'WAITING_PARTS', 'REWORK', 'COMPLETED'].includes(row.status)) {
        throw createError('A fiscalização é registrada com a OS em execução', 400);
      }
      const list = Array.isArray(row.inspections) ? (row.inspections as GestaoOsInspectionEntry[]) : [];
      const entry: GestaoOsInspectionEntry = {
        id: randomBytes(8).toString('hex'),
        at: new Date().toISOString(),
        byId: actorId,
        byName: actor?.name,
        kind,
        description,
        phase: row.status,
        evidences,
        ...(kind === 'NONCONFORMITY' ? { status: 'OPEN' as const } : {}),
        actions: []
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: { inspections: [...list, entry] as Prisma.InputJsonValue }
      });
    });

    return this.getById(id, access);
  }

  /** Providência sobre uma inconformidade: muda a situação e fica registrada. */
  async addInspectionAction(
    id: string,
    actorId: string,
    input: { inspectionId?: unknown; text?: unknown; status?: unknown; evidences?: unknown },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    this.assertCanInspect(current, actorId, access);

    const inspectionId = String(input.inspectionId ?? '');
    const text = String(input.text ?? '').trim();
    if (text.length < 3) throw createError('Descreva a providência', 400);
    if (text.length > 2000) throw createError('Texto muito longo (máx. 2000 caracteres)', 400);
    const status = input.status === 'RESOLVED' ? 'RESOLVED' : 'IN_TREATMENT';
    const evidences = this.inspectionEvidences(input.evidences);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, inspections: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (row.status === 'CLOSED' || row.status === 'CANCELLED') {
        throw createError('Esta OS já foi encerrada', 400);
      }
      const list = Array.isArray(row.inspections) ? (row.inspections as GestaoOsInspectionEntry[]) : [];
      const index = list.findIndex((item) => item.id === inspectionId);
      if (index < 0) throw createError('Registro de fiscalização não encontrado', 404);
      const target = list[index];
      if (target.kind !== 'NONCONFORMITY') {
        throw createError('Providência só se registra em inconformidade', 400);
      }
      if (target.status === 'RESOLVED') {
        throw createError('Esta inconformidade já foi resolvida', 400);
      }
      const action: GestaoOsInspectionAction = {
        id: randomBytes(8).toString('hex'),
        at: new Date().toISOString(),
        byId: actorId,
        byName: actor?.name,
        text,
        status,
        evidences
      };
      const next = list.map((item, i) =>
        i === index ? { ...item, status, actions: [...(item.actions ?? []), action] } : item
      );
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: { inspections: next as Prisma.InputJsonValue }
      });
    });

    return this.getById(id, access);
  }

  /** Validação ou rejeição de ART, CAT, licença ou documento técnico (só o gestor). */
  async reviewAttachment(
    id: string,
    actorId: string,
    input: { url?: unknown; status?: unknown; reason?: unknown },
    access: GestaoOsAccessContext
  ) {
    if (!isGestaoOsManager(access)) {
      throw createError('Só o gestor pode validar ou rejeitar documentos', 403);
    }
    const url = String(input.url ?? '').trim();
    const status = String(input.status ?? '').toUpperCase();
    if (status !== 'VALIDATED' && status !== 'REJECTED') {
      throw createError('Escolha validar ou rejeitar', 400);
    }
    const reason = String(input.reason ?? '').trim();
    if (status === 'REJECTED' && reason.length < 5) {
      throw createError('Informe o motivo da rejeição', 400);
    }
    if (reason.length > 500) throw createError('Motivo muito longo (máx. 500 caracteres)', 400);

    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { attachments: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      const existing = Array.isArray(row.attachments)
        ? (row.attachments as GestaoOsAttachment[])
        : [];
      const target = existing.find((file) => file.url === url);
      if (!target) throw createError('Anexo não encontrado', 404);
      if (!target.docType) {
        throw createError('Só ART, CAT, licença ou documento técnico passam por validação', 400);
      }
      if (target.uploadedById === actorId && !access.isAdmin) {
        throw createError('Quem anexou o documento não pode analisá-lo', 403);
      }
      const review: GestaoOsAttachmentReview = {
        status,
        byId: actorId,
        byName: actor?.name,
        at: new Date().toISOString(),
        ...(reason ? { reason } : {})
      };
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          attachments: existing.map((file) =>
            file.url === url ? { ...file, reviews: [...(file.reviews ?? []), review] } : file
          ) as Prisma.InputJsonValue
        }
      });
    });

    return this.getById(id, access);
  }

  /** Exclusão lógica: sai da lista, mas fica registrada com autor, data e motivo. */
  async removeAttachment(
    id: string,
    actorId: string,
    input: { url?: unknown; reason?: unknown },
    access: GestaoOsAccessContext
  ) {
    const url = String(input.url ?? '').trim();
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 5) throw createError('Informe o motivo da exclusão', 400);
    if (reason.length > 500) throw createError('Motivo muito longo (máx. 500 caracteres)', 400);

    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({
        where: { id },
        select: { status: true, attachments: true, deletedAttachments: true }
      });
      if (!row) throw createError('Chamado não encontrado', 404);
      if (row.status === 'CLOSED' || row.status === 'CANCELLED') {
        throw createError('OS encerrada ou cancelada não permite excluir anexos', 400);
      }
      const existing = Array.isArray(row.attachments)
        ? (row.attachments as GestaoOsAttachment[])
        : [];
      const target = existing.find((file) => file.url === url);
      if (!target) throw createError('Anexo não encontrado', 404);
      if (!isGestaoOsManager(access) && target.uploadedById !== actorId) {
        throw createError('Só quem anexou ou o gestor pode excluir este arquivo', 403);
      }
      const removed = Array.isArray(row.deletedAttachments)
        ? (row.deletedAttachments as GestaoOsAttachment[])
        : [];
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: {
          attachments: existing.filter((file) => file.url !== url) as Prisma.InputJsonValue,
          deletedAttachments: [
            ...removed,
            {
              ...target,
              deletedById: actorId,
              deletedByName: actor?.name,
              deletedAt: new Date().toISOString(),
              deleteReason: reason
            }
          ] as Prisma.InputJsonValue
        }
      });
    });

    return this.getById(id, access);
  }

  async transitionStatus(
    id: string,
    actorId: string,
    input: {
      status: unknown;
      note?: string | null;
      cancelReason?: string | null;
      priority?: unknown;
      maintenanceType?: unknown;
      assigneeId?: string | null;
      providerName?: string | null;
      completionNote?: string | null;
      rating?: number | null;
      ratingComment?: string | null;
      attachments?: unknown;
      checklistResponses?: unknown;
      signatureRequesterUrl?: string | null;
      signatureTechnicianUrl?: string | null;
      dueAt?: string | null;
      safetyChecklistResponses?: unknown;
      safetyPhotoUrl?: string | null;
      parts?: unknown;
      startPhotoUrl?: string | null;
      endPhotoUrl?: string | null;
      autoAssign?: boolean;
      relatedWorkOrderId?: string | null;
      teamUserIds?: unknown;
      fiscalRating?: number | null;
      fiscalRatingComment?: string | null;
      closeQrToken?: string | null;
    },
    access: GestaoOsAccessContext
  ) {
    const current = await this.getById(id, access);
    if (findOpenSuspension((current as { suspensions?: unknown }).suspensions)) {
      throw createError('A OS está suspensa. Retome a OS antes de mudar de fase', 400);
    }
    const nextStatus = parseStatus(input.status);
    const allowed = STATUS_TRANSITIONS[current.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw createError(
        `Transição inválida: ${current.status} → ${nextStatus}`,
        400
      );
    }

    assertCanTransition(access, current.status, nextStatus, {
      requesterId: current.requesterId,
      assigneeId: current.assigneeId,
      companyId: current.companyId,
      teamUserIds: (current as { teamUserIds?: unknown }).teamUserIds
    });

    if (nextStatus === 'CANCELLED') {
      const reason = String(input.cancelReason ?? '').trim();
      if (!reason) throw createError('Informe a justificativa do cancelamento', 400);
    }

    if (nextStatus === 'REWORK') {
      const reason = String(input.note ?? '').trim();
      if (!reason) throw createError('Informe o que precisa ser ajustado', 400);
    }

    if (nextStatus === 'APPROVED') {
      if (!input.maintenanceType && !current.maintenanceType) {
        throw createError('Defina o tipo de manutenção ao aprovar a OS', 400);
      }
      const willAssign =
        Boolean(input.autoAssign) ||
        Boolean(input.assigneeId) ||
        Boolean(current.assigneeId);
      if (!willAssign) {
        throw createError('Defina o técnico responsável ao aprovar a OS', 400);
      }
    }

    const startPhoto = String(
      input.startPhotoUrl !== undefined
        ? input.startPhotoUrl ?? ''
        : (current as { startPhotoUrl?: string | null }).startPhotoUrl ?? ''
    ).trim();
    const endPhoto = String(
      input.endPhotoUrl !== undefined
        ? input.endPhotoUrl ?? ''
        : (current as { endPhotoUrl?: string | null }).endPhotoUrl ?? ''
    ).trim();

    if (
      (current.status === 'APPROVED' || current.status === 'SAFETY_CHECK') &&
      nextStatus === 'IN_PROGRESS'
    ) {
      const safetyItems = mergeSafetyChecklist(
        input.safetyChecklistResponses !== undefined
          ? input.safetyChecklistResponses
          : current.safetyChecklistResponses
      );
      const photo = String(
        input.safetyPhotoUrl !== undefined
          ? input.safetyPhotoUrl ?? ''
          : current.safetyPhotoUrl ?? ''
      ).trim();
      if (!isSafetyChecklistComplete(safetyItems)) {
        throw createError(
          'Preencha o checklist de segurança do trabalho antes de iniciar a execução',
          400
        );
      }
      if (!photo) {
        throw createError(
          'Envie uma foto usando os equipamentos de proteção antes de iniciar a execução',
          400
        );
      }
      if (!startPhoto) {
        throw createError('Envie a foto de início do serviço antes de iniciar a execução', 400);
      }
    }

    if (nextStatus === 'COMPLETED') {
      if (!endPhoto) {
        throw createError('Envie a foto de conclusão do serviço antes de concluir', 400);
      }
      const executionChecklist =
        input.checklistResponses !== undefined
          ? input.checklistResponses
          : current.checklistResponses;
      if (!isExecutionChecklistComplete(executionChecklist)) {
        throw createError(
          'Preencha todo o checklist de execução antes de concluir a OS',
          400
        );
      }
      if (!isExecutionChecklistEvidenceComplete(executionChecklist)) {
        throw createError(
          'Cada item do checklist precisa de horário de início/fim e fotos de antes e depois',
          400
        );
      }
      if (current.buildingId) {
        const building = (await loadBuildingEditalMap([current.buildingId])).get(current.buildingId);
        if (building?.qrToken) {
          const scanned = parseCloseQrToken(input.closeQrToken);
          if (!scanned || scanned !== building.qrToken) {
            throw createError(
              'Leia o QR Code do responsável da localidade para encerrar a OS',
              400
            );
          }
        }
      }
    }

    if (nextStatus === 'WAITING_PARTS') {
      const parts =
        input.parts !== undefined
          ? parseParts(input.parts)
          : parsePartsLoose((current as { parts?: unknown }).parts ?? []);
      if (!parts.length) {
        throw createError(
          'Informe ao menos uma peça/material (nome, fornecedor, valor ou previsão) ao aguardar peça',
          400
        );
      }
    }

    if (nextStatus === 'CLOSED') {
      const rating = input.rating != null ? Number(input.rating) : current.rating;
      if (rating != null && (!Number.isFinite(rating) || rating < 1 || rating > 5)) {
        throw createError('Avaliação deve ser entre 1 e 5', 400);
      }
      const opsClose = access.canEncerrar || access.canAnalisar || access.isAdmin;
      if (opsClose) {
        const fiscal =
          input.fiscalRating != null
            ? Number(input.fiscalRating)
            : (current as { fiscalRating?: number | null }).fiscalRating;
        if (fiscal == null || !Number.isFinite(fiscal) || fiscal < 1 || fiscal > 5) {
          throw createError('Informe a nota do fiscal (1 a 5) para atestar o faturamento', 400);
        }
        if (current.buildingId) {
          const building = (await loadBuildingEditalMap([current.buildingId])).get(
            current.buildingId
          );
          const fiscalId = building?.fiscalUserId;
          if (fiscalId && actorId !== fiscalId && !access.isAdmin) {
            throw createError(
              'Só o fiscal da localidade (ou um administrador) pode atestar o encerramento',
              403
            );
          }
        }
      }
    }

    const now = new Date();
    const data: Prisma.GestaoOsWorkOrderUpdateInput = {
      status: nextStatus
    };

    if (input.priority != null) data.priority = parsePriority(input.priority);
    if (input.maintenanceType !== undefined) {
      data.maintenanceType = parseMaintenanceType(input.maintenanceType);
    }

    let assignedId: string | null | undefined = undefined;
    if (input.autoAssign && !input.assigneeId) {
      const suggested = await gestaoOsOpsService.suggestAssignee(access, {
        buildingId: current.buildingId,
        category: current.category
      });
      assignedId = suggested?.id ?? null;
      data.assignee = assignedId ? { connect: { id: assignedId } } : { disconnect: true };
    } else if (input.assigneeId !== undefined) {
      assignedId = input.assigneeId ? String(input.assigneeId) : null;
      data.assignee = assignedId
        ? { connect: { id: assignedId } }
        : { disconnect: true };
    }

    if (input.providerName !== undefined) {
      data.providerName = input.providerName ? String(input.providerName).trim() : null;
    }
    if (input.completionNote !== undefined) {
      data.completionNote = input.completionNote ? String(input.completionNote).trim() : null;
    }
    if (input.attachments !== undefined) {
      const incoming = parseAttachments(input.attachments) ?? [];
      const existing = Array.isArray(current.attachments)
        ? (current.attachments as GestaoOsAttachment[])
        : [];
      data.attachments = [...existing, ...incoming] as Prisma.InputJsonValue;
    }
    if (input.checklistResponses !== undefined) {
      data.checklistResponses = (input.checklistResponses ?? null) as Prisma.InputJsonValue;
    } else if (
      nextStatus === 'APPROVED' &&
      isChecklistEmpty(current.checklistResponses)
    ) {
      const copied = await resolveCategoryChecklistResponses(
        String(current.category || ''),
        current.companyId
      );
      if (copied.length) {
        data.checklistResponses = copied as Prisma.InputJsonValue;
      }
    }
    if (input.safetyChecklistResponses !== undefined || nextStatus === 'APPROVED') {
      data.safetyChecklistResponses = mergeSafetyChecklist(
        input.safetyChecklistResponses !== undefined
          ? input.safetyChecklistResponses
          : current.safetyChecklistResponses
      ) as Prisma.InputJsonValue;
    }
    if (input.safetyPhotoUrl !== undefined) {
      data.safetyPhotoUrl = input.safetyPhotoUrl ? String(input.safetyPhotoUrl).trim() : null;
    }
    if (
      (current.status === 'APPROVED' || current.status === 'SAFETY_CHECK') &&
      nextStatus === 'IN_PROGRESS'
    ) {
      data.safetyChecklistResponses = mergeSafetyChecklist(
        input.safetyChecklistResponses !== undefined
          ? input.safetyChecklistResponses
          : current.safetyChecklistResponses
      ) as Prisma.InputJsonValue;
      const photo = String(
        input.safetyPhotoUrl !== undefined
          ? input.safetyPhotoUrl ?? ''
          : current.safetyPhotoUrl ?? ''
      ).trim();
      data.safetyPhotoUrl = photo || null;
    }
    if (input.signatureRequesterUrl !== undefined) {
      data.signatureRequesterUrl = input.signatureRequesterUrl
        ? String(input.signatureRequesterUrl).trim()
        : null;
    }
    if (input.signatureTechnicianUrl !== undefined) {
      const raw = input.signatureTechnicianUrl
        ? String(input.signatureTechnicianUrl).trim()
        : '';
      data.signatureTechnicianUrl =
        raw && !/^mobile:/i.test(raw) && !/^app:/i.test(raw) ? raw : null;
    }

    let slaHoursToPersist: number | null | undefined = undefined;
    if (input.dueAt !== undefined) {
      const d = input.dueAt ? new Date(input.dueAt) : null;
      data.dueAt = d && !Number.isNaN(d.getTime()) ? d : null;
    } else if (nextStatus === 'APPROVED' && !current.dueAt) {
      const sla = await resolveSlaDueAt({
        priority: (input.priority != null
          ? parsePriority(input.priority)
          : current.priority) as GestaoOsPriority,
        assetId: current.assetId,
        from: now
      });
      data.dueAt = sla.dueAt;
      slaHoursToPersist = sla.slaHoursApplied;
    }

    if (nextStatus === 'APPROVED') data.approvedAt = now;
    const clock = applyExecutionClock({
      currentStatus: current.status,
      nextStatus,
      now,
      startedAt: current.startedAt,
      executionMs: (current as { executionMs?: number | null }).executionMs,
      lastExecutionResumeAt: (current as { lastExecutionResumeAt?: string | null })
        .lastExecutionResumeAt
    });
    if (clock.startedAt) data.startedAt = clock.startedAt;
    if (current.status === 'REWORK' && nextStatus === 'IN_PROGRESS') {
      data.completedAt = null;
    }
    if (nextStatus === 'COMPLETED') data.completedAt = now;
    if (nextStatus === 'CLOSED') {
      data.closedAt = now;
      if (input.rating != null) data.rating = Number(input.rating);
      if (input.ratingComment !== undefined) {
        data.ratingComment = input.ratingComment ? String(input.ratingComment).trim() : null;
      }
    }
    if (nextStatus === 'CANCELLED') {
      data.cancelledAt = now;
      data.cancelReason = String(input.cancelReason).trim();
    }

    // Na primeira análise o chamado vira OS e recebe o número. Vale também para OS
    // antigas que ficaram sem número, na próxima mudança de fase.
    const createdOsNumber =
      nextStatus === 'CANCELLED' ? null : await assignOsNumber(id);

    const noteParts: string[] = [];
    const noteText = String(input.note ?? '').trim();
    if (noteText) noteParts.push(noteText);
    if (nextStatus === 'CANCELLED') {
      noteParts.push(String(input.cancelReason).trim());
    }
    if (createdOsNumber != null) {
      noteParts.push(`OS #${createdOsNumber} criada a partir do chamado`);
    }
    if (slaHoursToPersist != null) {
      noteParts.push(`SLA ${slaHoursToPersist}h definido na aprovação`);
    }
    const note = noteParts.filter(Boolean).join(' · ') || null;

    await prisma.gestaoOsWorkOrder.update({
      where: { id },
      data: {
        ...data,
        events: {
          create: {
            fromStatus: current.status,
            toStatus: nextStatus,
            note,
            actorId
          }
        }
      },
      include: workOrderInclude
    });

    const extras: Parameters<typeof persistWorkOrderExtras>[1] = {};
    if (slaHoursToPersist !== undefined) extras.slaHoursApplied = slaHoursToPersist;
    if (nextStatus === 'WAITING_PARTS') {
      const parts =
        input.parts !== undefined
          ? parseParts(input.parts)
          : parsePartsLoose((current as { parts?: unknown }).parts ?? []);
      extras.parts = await deductGestaoOsPartsFromStock({
        parts,
        actorId,
        osLabel:
          current.osNumber != null ? `OS #${current.osNumber}` : `Chamado #${current.displayNumber}`
      });
    } else if (input.parts !== undefined) {
      extras.parts = parseParts(input.parts);
    }
    if (input.startPhotoUrl !== undefined || (nextStatus === 'IN_PROGRESS' && startPhoto)) {
      extras.startPhotoUrl = startPhoto || null;
    }
    if (input.endPhotoUrl !== undefined || (nextStatus === 'COMPLETED' && endPhoto)) {
      extras.endPhotoUrl = endPhoto || null;
    }
    if (input.relatedWorkOrderId !== undefined) {
      extras.relatedWorkOrderId = input.relatedWorkOrderId
        ? String(input.relatedWorkOrderId)
        : null;
    }
    extras.executionMs = clock.executionMs;
    extras.lastExecutionResumeAt = clock.lastExecutionResumeAt;
    if (input.teamUserIds !== undefined) extras.teamUserIds = parseTeamUserIds(input.teamUserIds);
    if (nextStatus === 'CLOSED' && input.fiscalRating != null) {
      extras.fiscalRating = Number(input.fiscalRating);
      extras.fiscalRatingComment = input.fiscalRatingComment
        ? String(input.fiscalRatingComment).trim()
        : null;
      extras.fiscalUserId = actorId;
      extras.attestedAt = now;
    }
    if (nextStatus === 'COMPLETED' && parseCloseQrToken(input.closeQrToken)) {
      extras.closeQrVerifiedAt = now;
    }
    if (Object.keys(extras).length) await persistWorkOrderExtras(id, extras);

    const enriched = await this.getById(id, access);
    recordGestaoOsAudit({
      userId: actorId,
      action: 'UPDATE',
      workOrderId: id,
      osLabel: gestaoOsAuditLabel(enriched),
      summary: `Mudou a fase da OS: ${STATUS_FEED_LABELS[current.status]} → ${STATUS_FEED_LABELS[nextStatus]}`,
      oldData: { fase: STATUS_FEED_LABELS[current.status] },
      newData: { fase: STATUS_FEED_LABELS[nextStatus], ...(note ? { observacao: note } : {}) }
    });
    const actor = await prisma.user.findUnique({
      where: { id: actorId },
      select: { name: true, email: true }
    });
    notifyGestaoOsEvent(
      'status',
      {
        ...notifyPayloadFromWo(enriched),
        actorName: actor?.name,
        note
      },
      [enriched.requester, enriched.assignee].filter(Boolean) as Array<{
        email?: string | null;
        name?: string | null;
      }>
    );
    if (assignedId && assignedId !== current.assigneeId) {
      const assignee = await prisma.user.findUnique({
        where: { id: assignedId },
        select: { email: true, name: true }
      });
      if (assignee) {
        notifyGestaoOsEvent('assigned', notifyPayloadFromWo(enriched), [assignee]);
      }
    }

    return enriched;
  }

  async summary(access: GestaoOsAccessContext) {
    const visibility = workOrderVisibilityWhere(access) as Prisma.GestaoOsWorkOrderWhereInput;
    const groups = await prisma.gestaoOsWorkOrder.groupBy({
      by: ['status'],
      where: visibility,
      _count: { _all: true }
    });
    const byStatus = Object.fromEntries(
      groups.map((g) => [g.status, g._count._all])
    ) as Partial<Record<GestaoOsStatus, number>>;
    const openLike =
      (byStatus.OPEN ?? 0) +
      (byStatus.UNDER_REVIEW ?? 0) +
      (byStatus.APPROVED ?? 0) +
      (byStatus.SAFETY_CHECK ?? 0) +
      (byStatus.IN_PROGRESS ?? 0) +
      (byStatus.WAITING_PARTS ?? 0) +
      (byStatus.REWORK ?? 0);
    const overdue = await prisma.gestaoOsWorkOrder.count({
      where: {
        ...visibility,
        dueAt: { lt: new Date() },
        status: { notIn: ['CLOSED', 'CANCELLED', 'COMPLETED'] }
      }
    });
    return {
      byStatus,
      openLike,
      overdue,
      total: groups.reduce((s, g) => s + g._count._all, 0)
    };
  }

  /** Guarda quem alterou qual dado, quando, e o valor antes e depois (só acrescenta). */
  private async appendChangeLog(
    id: string,
    actorId: string,
    changes: Array<{ label: string; from: string; to: string }>
  ) {
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_work_orders" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsWorkOrder.findUnique({ where: { id }, select: { changeLog: true } });
      const list = Array.isArray(row?.changeLog) ? (row!.changeLog as unknown[]) : [];
      const at = new Date().toISOString();
      const added = changes.map((change) => ({
        id: randomBytes(8).toString('hex'),
        at,
        byId: actorId,
        byName: actor?.name,
        ...change
      }));
      await tx.gestaoOsWorkOrder.update({
        where: { id },
        data: { changeLog: [...list, ...added] as Prisma.InputJsonValue }
      });
    });
  }

  /** Histórico completo da OS: tudo o que aconteceu, em ordem de data. */
  async getTimeline(id: string, access: GestaoOsAccessContext) {
    await this.getById(id, access);
    const row = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id },
      select: {
        attachments: true,
        deletedAttachments: true,
        progressLogs: true,
        inspections: true,
        changeLog: true,
        suspensions: true,
        scheduleLog: true,
        events: {
          orderBy: { createdAt: 'asc' as const },
          include: { actor: { select: { name: true } } }
        },
        comments: {
          orderBy: { createdAt: 'asc' as const },
          include: { author: { select: { name: true } } }
        }
      }
    });
    if (!row) throw createError('Chamado não encontrado', 404);

    type Item = {
      id: string;
      at: string;
      kind: string;
      title: string;
      detail?: string;
      byName?: string;
      phase?: GestaoOsStatus;
    };
    const items: Item[] = [];
    const arr = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
    const DOC_LABEL: Record<string, string> = {
      ART: 'ART',
      CAT: 'CAT',
      LICENCA: 'Licença',
      TECNICO: 'Documento técnico'
    };

    for (const event of row.events) {
      const to = STATUS_FEED_LABELS[event.toStatus];
      const from = event.fromStatus ? STATUS_FEED_LABELS[event.fromStatus] : null;
      items.push({
        id: `event-${event.id}`,
        at: event.createdAt.toISOString(),
        kind: 'STATUS',
        title: from ? `Fase alterada: ${from} → ${to}` : 'Chamado aberto',
        detail: event.note?.trim() && event.note.trim() !== 'Chamado aberto' ? event.note.trim() : undefined,
        byName: event.actor?.name,
        phase: event.toStatus
      });
    }

    const files = [...arr<GestaoOsAttachment>(row.attachments), ...arr<GestaoOsAttachment>(row.deletedAttachments)];
    files.forEach((file, index) => {
      const label = file.docType ? ` (${DOC_LABEL[file.docType] ?? file.docType})` : '';
      if (file.uploadedAt) {
        items.push({
          id: `file-${index}-${file.uploadedAt}`,
          at: file.uploadedAt,
          kind: 'ATTACHMENT',
          title: 'Documento anexado',
          detail: `${file.name}${label}`,
          byName: file.uploadedByName,
          phase: file.phase
        });
      }
      for (const review of file.reviews ?? []) {
        items.push({
          id: `review-${index}-${review.at}`,
          at: review.at,
          kind: 'REVIEW',
          title: review.status === 'VALIDATED' ? 'Documento validado' : 'Documento rejeitado',
          detail: `${file.name}${label}${review.reason ? `. Motivo: ${review.reason}` : ''}`,
          byName: review.byName
        });
      }
      if (file.deletedAt) {
        items.push({
          id: `file-del-${index}-${file.deletedAt}`,
          at: file.deletedAt,
          kind: 'ATTACHMENT_REMOVED',
          title: 'Documento excluído',
          detail: `${file.name}${file.deleteReason ? `. Motivo: ${file.deleteReason}` : ''}`,
          byName: file.deletedByName
        });
      }
    });

    for (const log of arr<GestaoOsProgressEntry>(row.progressLogs)) {
      items.push({
        id: `progress-${log.id}`,
        at: log.at,
        kind: 'PROGRESS',
        title: `Andamento registrado: ${log.percent}%`,
        detail: log.description,
        byName: log.byName,
        phase: log.phase
      });
    }

    for (const entry of arr<GestaoOsInspectionEntry>(row.inspections)) {
      items.push({
        id: `insp-${entry.id}`,
        at: entry.at,
        kind: 'INSPECTION',
        title: entry.kind === 'NONCONFORMITY' ? 'Fiscalização: inconformidade registrada' : 'Fiscalização: constatação registrada',
        detail: entry.description,
        byName: entry.byName,
        phase: entry.phase
      });
      for (const action of entry.actions ?? []) {
        items.push({
          id: `insp-act-${action.id}`,
          at: action.at,
          kind: 'INSPECTION_ACTION',
          title: action.status === 'RESOLVED' ? 'Fiscalização: inconformidade resolvida' : 'Fiscalização: providência em tratamento',
          detail: action.text,
          byName: action.byName
        });
      }
    }

    for (const change of arr<{ id: string; at: string; byName?: string; label: string; from: string; to: string }>(row.changeLog)) {
      items.push({
        id: `change-${change.id}`,
        at: change.at,
        kind: 'DATA_CHANGE',
        title: `Dado alterado: ${change.label}`,
        detail: `De "${change.from}" para "${change.to}"`,
        byName: change.byName
      });
    }

    for (const entry of parseScheduleLog(row.scheduleLog)) {
      const changeText = (entry.changes ?? [])
        .map((c) => `${c.stage}: ${c.label} de "${c.from}" para "${c.to}"`)
        .join('; ');
      items.push({
        id: `sched-${entry.id}`,
        at: entry.at,
        kind: entry.kind.startsWith('MEASUREMENT') ? 'MEASUREMENT' : 'SCHEDULE',
        title: entry.title,
        detail:
          [entry.detail, changeText, entry.reason ? `Justificativa: ${entry.reason}` : '']
            .filter(Boolean)
            .join('. ') || undefined,
        byName: entry.byName
      });
    }

    for (const susp of parseSuspensions(row.suspensions)) {
      items.push({
        id: `susp-${susp.id}`,
        at: susp.at,
        kind: 'SUSPENSION',
        title: 'OS suspensa',
        detail: `Motivo: ${susp.reason}`,
        byName: susp.byName,
        phase: susp.phase as GestaoOsStatus | undefined
      });
      if (susp.resumedAt) {
        items.push({
          id: `resume-${susp.id}`,
          at: susp.resumedAt,
          kind: 'RESUME',
          title: 'OS retomada',
          detail: 'O prazo foi estendido pelo tempo em que ficou suspensa.',
          byName: susp.resumedByName
        });
      }
    }

    const deleterIds = [...new Set(row.comments.map((c) => c.deletedById).filter((v): v is string => Boolean(v)))];
    const deleters = deleterIds.length
      ? await prisma.user.findMany({ where: { id: { in: deleterIds } }, select: { id: true, name: true } })
      : [];
    const deleterName = new Map(deleters.map((u) => [u.id, u.name]));
    // Req 26: comentário interno é só da equipe; a credenciada não o vê.
    const hideInternal = Boolean(access.executorProviderId);
    for (const comment of row.comments) {
      if (hideInternal && comment.internal) continue;
      items.push({
        id: `comment-${comment.id}`,
        at: comment.createdAt.toISOString(),
        kind: 'COMMENT',
        title: comment.internal ? 'Comentário interno' : 'Comentário registrado',
        detail: comment.deletedAt ? undefined : comment.content,
        byName:
          comment.authorCompany && !comment.author.name.includes(comment.authorCompany)
            ? `${comment.author.name} (${comment.authorCompany})`
            : comment.author.name
      });
      if (comment.deletedAt) {
        items.push({
          id: `comment-del-${comment.id}`,
          at: comment.deletedAt.toISOString(),
          kind: 'COMMENT_REMOVED',
          title: `Comentário de ${comment.author.name} excluído`,
          byName: comment.deletedById ? deleterName.get(comment.deletedById) : undefined
        });
      }
    }

    // Autorização de execução à credenciada (POC 1.4, req 25)
    const authorizations = await prisma.gestaoOsAuthorization.findMany({ where: { workOrderId: id } });
    for (const a of authorizations) {
      const code = `AUT-${String(a.number).padStart(4, '0')}`;
      items.push({
        id: `auth-${a.id}`,
        at: a.authorizedAt.toISOString(),
        kind: 'AUTHORIZATION',
        title: `Execução autorizada para ${a.providerName} (${code})`,
        detail: a.object,
        byName: a.authorizedByName ?? undefined
      });
      if (a.firstViewedAt) {
        items.push({
          id: `auth-view-${a.id}`,
          at: a.firstViewedAt.toISOString(),
          kind: 'AUTHORIZATION_VIEWED',
          title: `Credenciada abriu a autorização ${code}`,
          byName: a.firstViewedByName ?? undefined
        });
      }
      if (a.revokedAt) {
        items.push({
          id: `auth-rev-${a.id}`,
          at: a.revokedAt.toISOString(),
          kind: 'AUTHORIZATION_REVOKED',
          title: `Autorização ${code} revogada`,
          detail: a.revokeReason ?? undefined,
          byName: a.revokedByName ?? undefined
        });
      }
    }

    // Pedidos de proposta (POC 1.5, req 14 e 15): sem valores, e nunca para a credenciada (há concorrentes).
    if (!access.executorProviderId) {
      const requests = await prisma.gestaoOsProposalRequest.findMany({ where: { workOrderId: id } });
      const invites = requests.length
        ? await prisma.gestaoOsProposalInvite.findMany({ where: { requestId: { in: requests.map((r) => r.id) } } })
        : [];
      for (const r of requests) {
        const code = `COT-${String(r.number).padStart(4, '0')}`;
        const own = invites.filter((i) => i.requestId === r.id);
        items.push({
          id: `prop-${r.id}`,
          at: r.createdAt.toISOString(),
          kind: 'PROPOSAL_REQUEST',
          title: `Pedido de proposta ${code} enviado a ${own.length} empresa(s)`,
          detail: own.map((i) => i.providerName).join(', '),
          byName: r.createdByName ?? undefined
        });
        for (const i of own) {
          if (i.viewedAt) {
            items.push({
              id: `prop-view-${i.id}`,
              at: i.viewedAt.toISOString(),
              kind: 'PROPOSAL_VIEWED',
              title: `${i.providerName} abriu o pedido ${code}`,
              byName: i.viewedByName ?? undefined
            });
          }
          if (i.answeredAt) {
            const declined = i.status === 'DECLINED';
            items.push({
              id: `prop-answer-${i.id}`,
              at: i.answeredAt.toISOString(),
              kind: declined ? 'PROPOSAL_DECLINED' : 'PROPOSAL_RECEIVED',
              title: declined ? `${i.providerName} declinou o pedido ${code}` : `Proposta de ${i.providerName} recebida (${code})`,
              detail: declined ? i.declineReason ?? undefined : undefined,
              byName: i.answeredByName ?? undefined
            });
          }
          for (const [index, h] of (Array.isArray(i.history) ? (i.history as any[]) : []).entries()) {
            items.push({
              id: `prop-reopen-${i.id}-${index}`,
              at: String(h.reopenedAt),
              kind: 'PROPOSAL_REOPENED',
              title: `Resposta de ${i.providerName} reaberta (${code})`,
              detail: h.reopenReason ?? undefined,
              byName: h.reopenedByName ?? undefined
            });
          }
        }
        if (r.cancelledAt) {
          items.push({
            id: `prop-cancel-${r.id}`,
            at: r.cancelledAt.toISOString(),
            kind: 'PROPOSAL_CANCELLED',
            title: `Pedido de proposta ${code} cancelado`,
            detail: r.cancelReason ?? undefined,
            byName: r.cancelledByName ?? undefined
          });
        }
      }
    }

    items.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return items;
  }

  async listComments(workOrderId: string, access: GestaoOsAccessContext) {
    const row = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id: workOrderId },
      select: {
        id: true,
        requesterId: true,
        assigneeId: true,
        events: {
          orderBy: { createdAt: 'asc' as const },
          include: { actor: { select: { id: true, name: true, profilePhotoUrl: true } } }
        },
        comments: {
          orderBy: { createdAt: 'asc' as const },
          include: { author: { select: { id: true, name: true, profilePhotoUrl: true } } }
        }
      }
    });
    if (!row) throw createError('Chamado não encontrado', 404);
    assertCanViewWorkOrder(access, row);

    type Author = { id: string; name: string; profilePhotoUrl?: string | null; company?: string | null };
    type FeedItem = {
      id: string;
      kind: 'comment' | 'system';
      content: string;
      createdAt: string;
      author: Author | null;
      /** Comentário interno: a credenciada não vê. */
      internal?: boolean;
    };
    const isCredenciada = Boolean(access.executorProviderId);

    const feed: FeedItem[] = [];

    for (const event of row.events) {
      const who = event.actor?.name || 'Sistema';
      const to = STATUS_FEED_LABELS[event.toStatus];
      const from = event.fromStatus ? STATUS_FEED_LABELS[event.fromStatus] : null;
      const line = from
        ? `${who} alterou de ${from} para ${to}`
        : `${who} abriu o chamado`;
      feed.push({
        id: `sys-event-${event.id}`,
        kind: 'system',
        content: event.note?.trim() && event.note.trim() !== 'Chamado aberto'
          ? `${line}. ${event.note.trim()}`
          : line,
        createdAt: event.createdAt.toISOString(),
        author: event.actor
          ? {
              id: event.actor.id,
              name: event.actor.name,
              profilePhotoUrl: event.actor.profilePhotoUrl
            }
          : null
      });
    }

    const deletedIds = [...new Set(row.comments.map((c) => c.deletedById).filter((v): v is string => Boolean(v)))];
    const deletedBy = deletedIds.length
      ? await prisma.user.findMany({ where: { id: { in: deletedIds } }, select: { id: true, name: true } })
      : [];
    const deletedName = new Map(deletedBy.map((u) => [u.id, u.name]));
    for (const comment of row.comments) {
      if (isCredenciada && comment.internal) continue;
      if (comment.deletedAt) {
        feed.push({
          id: comment.id,
          kind: 'system',
          content: `Comentário de ${comment.author.name} excluído por ${
            (comment.deletedById && deletedName.get(comment.deletedById)) || 'usuário'
          }`,
          createdAt: comment.deletedAt.toISOString(),
          author: null
        });
        continue;
      }
      feed.push({
        id: comment.id,
        kind: 'comment',
        content: comment.content,
        createdAt: comment.createdAt.toISOString(),
        internal: comment.internal,
        author: {
          id: comment.author.id,
          name: comment.author.name,
          profilePhotoUrl: comment.author.profilePhotoUrl,
          company: comment.authorCompany
        }
      });
    }

    feed.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    // Abrir a conversa conta como lida (aviso de mensagem nova).
    await this.markCommentsRead(workOrderId, access.userId);
    return feed;
  }

  /** Marca a conversa da OS como lida por este usuário, agora. */
  async markCommentsRead(workOrderId: string, userId: string) {
    const now = new Date();
    await prisma.gestaoOsCommentRead.upsert({
      where: { workOrderId_userId: { workOrderId, userId } },
      create: { workOrderId, userId, readAt: now },
      update: { readAt: now }
    });
  }

  async createComment(
    workOrderId: string,
    userId: string,
    content: string,
    access: GestaoOsAccessContext,
    opts: { internal?: boolean; company?: string | null } = {}
  ) {
    const text = content.trim();
    if (!text) throw createError('Escreva um comentário', 400);
    if (text.length > 4000) throw createError('Comentário muito longo (máx. 4000 caracteres)', 400);

    const row = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id: workOrderId },
      select: { id: true, requesterId: true, assigneeId: true }
    });
    if (!row) throw createError('Chamado não encontrado', 404);
    assertCanViewWorkOrder(access, row);

    // A credenciada nunca escreve comentário interno.
    const internal = Boolean(opts.internal) && !access.executorProviderId;
    const comment = await prisma.gestaoOsWorkOrderComment.create({
      data: {
        workOrderId,
        userId,
        content: text,
        internal,
        authorCompany: opts.company?.trim() || null
      },
      include: {
        author: { select: { id: true, name: true, profilePhotoUrl: true } }
      }
    });

    return {
      id: comment.id,
      kind: 'comment' as const,
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
      internal: comment.internal,
      author: {
        id: comment.author.id,
        name: comment.author.name,
        profilePhotoUrl: comment.author.profilePhotoUrl,
        company: comment.authorCompany
      }
    };
  }

  async deleteComment(commentId: string, userId: string, isAdmin: boolean) {
    const comment = await prisma.gestaoOsWorkOrderComment.findUnique({
      where: { id: commentId },
      select: { id: true, userId: true, deletedAt: true }
    });
    if (!comment || comment.deletedAt) throw createError('Comentário não encontrado', 404);
    if (!isAdmin && comment.userId !== userId) {
      throw createError('Sem permissão para excluir este comentário', 403);
    }
    // Não apaga de verdade: o comentário fica guardado com quem excluiu e quando.
    const removed = await prisma.gestaoOsWorkOrderComment.update({
      where: { id: commentId },
      data: { deletedAt: new Date(), deletedById: userId },
      select: { workOrderId: true, userId: true }
    });
    const wo = await prisma.gestaoOsWorkOrder.findUnique({
      where: { id: removed.workOrderId },
      select: { osNumber: true, displayNumber: true }
    });
    if (wo) {
      recordGestaoOsAudit({
        userId,
        action: 'DELETE',
        workOrderId: removed.workOrderId,
        osLabel: gestaoOsAuditLabel(wo),
        summary: 'Excluiu comentário da OS',
        newData: { autorDoComentario: removed.userId }
      });
    }
  }

  async atteste(
    id: string,
    actorId: string,
    input: { fiscalRating?: number | null; fiscalRatingComment?: string | null },
    access: GestaoOsAccessContext
  ) {
    if (!access.canEncerrar && !access.canAnalisar && !access.isAdmin) {
      throw createError('Sem permissão para atestar o faturamento', 403);
    }
    const current = await this.getById(id, access);
    if (current.status !== 'COMPLETED' && current.status !== 'CLOSED') {
      throw createError('Ateste só é permitido após a conclusão da OS', 400);
    }
    if (current.buildingId) {
      const building = (await loadBuildingEditalMap([current.buildingId])).get(current.buildingId);
      const fiscalId = building?.fiscalUserId;
      if (fiscalId && actorId !== fiscalId && !access.isAdmin) {
        throw createError(
          'Só o fiscal da localidade (ou um administrador) pode atestar o faturamento',
          403
        );
      }
    }
    const fiscal = Number(input.fiscalRating);
    if (!Number.isFinite(fiscal) || fiscal < 1 || fiscal > 5) {
      throw createError('Informe a nota do fiscal (1 a 5)', 400);
    }
    await persistWorkOrderExtras(id, {
      fiscalRating: fiscal,
      fiscalRatingComment: input.fiscalRatingComment
        ? String(input.fiscalRatingComment).trim()
        : null,
      fiscalUserId: actorId,
      attestedAt: new Date()
    });
    return this.getById(id, access);
  }
}

/**
 * Registro de auditoria das demais operações da OS (quem, quando, qual OS).
 * Alterações de dados e mudanças de fase são registradas dentro do próprio método,
 * porque lá o valor anterior e o posterior estão disponíveis.
 */
type AuditedSpec = {
  action: AuditAction;
  summary: string;
  actor: (args: unknown[]) => string | undefined;
  osId: (args: unknown[], result: unknown) => string | undefined;
  detail?: (args: unknown[]) => Record<string, unknown>;
};
const asText = (value: unknown) => (typeof value === 'string' ? value : undefined);
const pick = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
const AUDITED_METHODS: Record<string, AuditedSpec> = {
  create: {
    action: 'CREATE',
    summary: 'Abriu o chamado',
    actor: (a) => asText(pick(a[0], 'requesterId')),
    osId: (_a, r) => asText(pick(r, 'id'))
  },
  addAttachments: {
    action: 'UPDATE',
    summary: 'Anexou documento(s) à OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({
      arquivos: Array.isArray(a[2])
        ? (a[2] as Array<{ name?: string }>).map((f) => f?.name).filter(Boolean)
        : undefined
    })
  },
  removeAttachment: {
    action: 'DELETE',
    summary: 'Excluiu documento da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ motivo: pick(a[2], 'reason'), arquivo: pick(a[2], 'url') })
  },
  reviewAttachment: {
    action: 'UPDATE',
    summary: 'Validou ou rejeitou documento da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ decisao: pick(a[2], 'status'), motivo: pick(a[2], 'reason'), arquivo: pick(a[2], 'url') })
  },
  addProgress: {
    action: 'CREATE',
    summary: 'Registrou andamento da execução',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ percentual: pick(a[2], 'percent') })
  },
  addInspection: {
    action: 'CREATE',
    summary: 'Registrou fiscalização técnica',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ tipo: pick(a[2], 'kind') })
  },
  addInspectionAction: {
    action: 'UPDATE',
    summary: 'Registrou providência da fiscalização',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ situacao: pick(a[2], 'status') })
  },
  suspend: {
    action: 'UPDATE',
    summary: 'Suspendeu a OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ motivo: pick(a[2], 'reason') })
  },
  resume: {
    action: 'UPDATE',
    summary: 'Retomou a OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0])
  },
  saveSchedule: {
    action: 'UPDATE',
    summary: 'Salvou ou reprogramou o cronograma da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ justificativa: pick(a[2], 'reason') })
  },
  setScheduleBaseline: {
    action: 'UPDATE',
    summary: 'Fechou o planejamento inicial do cronograma',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0])
  },
  addStageProgress: {
    action: 'UPDATE',
    summary: 'Registrou evolução física no cronograma',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ quantidadeExecutada: pick(a[2], 'executedQty') })
  },
  createMeasurement: {
    action: 'CREATE',
    summary: 'Lançou medição da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0])
  },
  decideMeasurement: {
    action: 'APPROVE',
    summary: 'Decidiu medição da OS (aprovar ou rejeitar)',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ decisao: pick(a[2], 'decision'), motivo: pick(a[2], 'reason') })
  },
  setCommitment: {
    action: 'UPDATE',
    summary: 'Definiu o empenho da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ empenho: pick(a[2], 'commitmentId') })
  },
  createComment: {
    action: 'CREATE',
    summary: 'Comentou na OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0])
  },
  atteste: {
    action: 'APPROVE',
    summary: 'Atestou o faturamento da OS',
    actor: (a) => asText(a[1]),
    osId: (a) => asText(a[0]),
    detail: (a) => ({ notaFiscal: pick(a[2], 'fiscalRating') })
  }
};

for (const [name, spec] of Object.entries(AUDITED_METHODS)) {
  const proto = GestaoOsService.prototype as unknown as Record<
    string,
    (this: unknown, ...args: unknown[]) => Promise<unknown>
  >;
  const original = proto[name];
  if (typeof original !== 'function') continue;
  proto[name] = async function (this: unknown, ...args: unknown[]) {
    const result = await original.apply(this, args);
    try {
      const userId = spec.actor(args);
      const osId = spec.osId(args, result);
      if (userId && osId) {
        const wo = await prisma.gestaoOsWorkOrder.findUnique({
          where: { id: osId },
          select: { osNumber: true, displayNumber: true }
        });
        if (wo) {
          const extra = spec.detail?.(args);
          recordGestaoOsAudit({
            userId,
            action: spec.action,
            workOrderId: osId,
            osLabel: gestaoOsAuditLabel(wo),
            summary: spec.summary,
            newData: extra
              ? Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined))
              : null
          });
        }
      }
    } catch {
      // auditoria nunca derruba a operação
    }
    return result;
  };
}

export const gestaoOsService = new GestaoOsService();
