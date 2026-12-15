import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';
import type { GestaoOsAccessContext } from './gestaoOsAccess';

/**
 * Ficha do imóvel (POC 1.9, req 08): histórico das alterações do cadastro e visão
 * reunida do prédio (dados, OS ligadas e totais). Código novo, fora do serviço de cadastros.
 */

export const PROPERTY_TYPES: Record<string, string> = {
  OWNED: 'Próprio',
  RENTED: 'Alugado',
  LOANED: 'Cedido',
  OTHER: 'Outro'
};

/** Campos do cadastro que entram no histórico, na ordem em que aparecem. */
const TRACKED: Array<{ field: string; label: string }> = [
  { field: 'name', label: 'Nome' },
  { field: 'code', label: 'Código' },
  { field: 'isActive', label: 'Situação' },
  { field: 'costCenterId', label: 'Unidade (centro de custo)' },
  { field: 'branchId', label: 'Filial' },
  { field: 'propertyType', label: 'Tipo do imóvel' },
  { field: 'areaM2', label: 'Área (m²)' },
  { field: 'postalCode', label: 'CEP' },
  { field: 'street', label: 'Logradouro' },
  { field: 'streetNumber', label: 'Número' },
  { field: 'complement', label: 'Complemento' },
  { field: 'district', label: 'Bairro' },
  { field: 'city', label: 'Cidade' },
  { field: 'state', label: 'UF' },
  { field: 'address', label: 'Endereço (texto livre)' },
  { field: 'latitude', label: 'Latitude' },
  { field: 'longitude', label: 'Longitude' },
  { field: 'responsibleUserId', label: 'Responsável' },
  { field: 'prepostoUserId', label: 'Preposto' },
  { field: 'managerUserId', label: 'Gestor' },
  { field: 'fiscalUserId', label: 'Fiscal' },
  { field: 'responsibleName', label: 'Responsável (nome)' },
  { field: 'phone', label: 'Telefone' },
  { field: 'email', label: 'E-mail' }
];

const USER_FIELDS = new Set(['responsibleUserId', 'prepostoUserId', 'managerUserId', 'fiscalUserId']);

type Snapshot = Record<string, unknown>;
export type BuildingChangeEntry = { field: string; label: string; from: string | null; to: string | null };
export type BuildingActor = { id: string; name?: string | null };

function norm(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = typeof value === 'object' ? String((value as { toString(): string }).toString()) : String(value);
  const t = text.trim();
  return t === '' ? null : t;
}

/** Foto do cadastro agora (todas as colunas do prédio). */
export async function snapshotBuilding(id: string): Promise<Snapshot | null> {
  const row = await prisma.gestaoOsBuilding.findUnique({ where: { id } });
  return row ? (row as unknown as Snapshot) : null;
}

/** Troca ids por nomes legíveis para o histórico. */
async function labelResolver(snapshots: Snapshot[]) {
  const userIds = new Set<string>();
  const ccIds = new Set<string>();
  const branchIds = new Set<string>();
  for (const s of snapshots) {
    for (const f of USER_FIELDS) if (typeof s[f] === 'string' && s[f]) userIds.add(String(s[f]));
    if (typeof s.costCenterId === 'string' && s.costCenterId) ccIds.add(s.costCenterId);
    if (typeof s.branchId === 'string' && s.branchId) branchIds.add(s.branchId);
  }
  const [users, ccs, branches] = await Promise.all([
    userIds.size
      ? prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    ccIds.size
      ? prisma.costCenter.findMany({ where: { id: { in: [...ccIds] } }, select: { id: true, code: true, name: true } })
      : Promise.resolve([]),
    branchIds.size
      ? prisma.gestaoOsBranch.findMany({ where: { id: { in: [...branchIds] } }, select: { id: true, name: true } })
      : Promise.resolve([])
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const ccName = new Map(ccs.map((c) => [c.id, `${c.code} - ${c.name}`]));
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  return (field: string, raw: unknown): string | null => {
    const v = norm(raw);
    if (v == null) return null;
    if (USER_FIELDS.has(field)) return userName.get(v) ?? v;
    if (field === 'costCenterId') return ccName.get(v) ?? v;
    if (field === 'branchId') return branchName.get(v) ?? v;
    if (field === 'isActive') return v === 'true' ? 'Ativo' : 'Inativo';
    if (field === 'propertyType') return PROPERTY_TYPES[v] ?? v;
    return v;
  };
}

/** Compara o antes e o depois e grava uma linha de histórico (se algo mudou). */
export async function recordBuildingChange(
  before: Snapshot | null,
  after: Snapshot,
  actor: BuildingActor | null | undefined
) {
  const kind = before ? 'UPDATE' : 'CREATE';
  const resolve = await labelResolver(before ? [before, after] : [after]);
  const changes: BuildingChangeEntry[] = [];
  for (const { field, label } of TRACKED) {
    const a = norm(before?.[field]);
    const b = norm(after[field]);
    if (a === b) continue;
    if (!before && b == null) continue;
    changes.push({ field, label, from: before ? resolve(field, before[field]) : null, to: resolve(field, after[field]) });
  }
  if (!changes.length) return;
  let userName = actor?.name ?? null;
  if (actor?.id && !userName) {
    userName = (await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } }))?.name ?? null;
  }
  await prisma.gestaoOsBuildingChange.create({
    data: {
      buildingId: String(after.id),
      userId: actor?.id ?? null,
      userName,
      kind,
      changes: changes as unknown as object
    }
  });
}

/** Ficha do imóvel: dados, histórico de alterações e OS ligadas. */
export async function loadBuildingFicha(id: string, access: GestaoOsAccessContext) {
  if (!access.isAdmin && access.scopeBuildingIds && !access.scopeBuildingIds.includes(id)) {
    throw createError('Imóvel não encontrado', 404);
  }
  const b = await prisma.gestaoOsBuilding.findUnique({
    where: { id },
    include: { company: { select: { id: true, name: true } }, branch: { select: { id: true, name: true } } }
  });
  if (!b) throw createError('Imóvel não encontrado', 404);

  const snap = b as unknown as Snapshot;
  const resolve = await labelResolver([snap]);
  const costCenter = b.costCenterId
    ? await prisma.costCenter.findUnique({ where: { id: b.costCenterId }, select: { id: true, code: true, name: true } })
    : null;

  const [changes, orders, sectors, places, assets] = await Promise.all([
    prisma.gestaoOsBuildingChange.findMany({ where: { buildingId: id }, orderBy: { createdAt: 'desc' }, take: 200 }),
    prisma.gestaoOsWorkOrder.findMany({
      where: { buildingId: id },
      orderBy: { openedAt: 'desc' },
      take: 300,
      select: {
        id: true,
        displayNumber: true,
        osNumber: true,
        status: true,
        category: true,
        description: true,
        openedAt: true,
        locationLabel: true
      }
    }),
    prisma.gestaoOsSector.count({ where: { buildingId: id } }),
    prisma.gestaoOsPlace.count({ where: { sector: { buildingId: id } } }),
    prisma.gestaoOsAsset.count({ where: { place: { sector: { buildingId: id } } } })
  ]);

  // Custo da OS = orçamento aprovado (o sistema não guarda outro custo por OS).
  const budgets = orders.length
    ? await prisma.gestaoOsBudget.findMany({
        where: { workOrderId: { in: orders.map((o) => o.id) }, status: 'APPROVED' },
        select: { workOrderId: true, total: true }
      })
    : [];
  const approved = new Map<string, number>();
  for (const bd of budgets) approved.set(bd.workOrderId, (approved.get(bd.workOrderId) ?? 0) + Number(bd.total));

  const workOrders = orders.map((o) => ({
    id: o.id,
    number: o.osNumber ?? o.displayNumber,
    isOs: o.osNumber != null,
    status: o.status,
    category: o.category,
    description: o.description,
    location: o.locationLabel,
    openedAt: o.openedAt.toISOString(),
    approvedBudgetTotal: approved.get(o.id) ?? null
  }));

  const closed = new Set(['CLOSED', 'CANCELLED']);
  return {
    building: {
      id: b.id,
      name: b.name,
      code: b.code,
      isActive: b.isActive,
      company: b.company,
      branch: b.branch,
      costCenter,
      propertyType: b.propertyType,
      propertyTypeLabel: b.propertyType ? PROPERTY_TYPES[b.propertyType] ?? b.propertyType : null,
      areaM2: b.areaM2 == null ? null : Number(b.areaM2),
      postalCode: b.postalCode,
      street: b.street,
      streetNumber: b.streetNumber,
      complement: b.complement,
      district: b.district,
      city: b.city,
      state: b.state,
      address: b.address,
      latitude: b.latitude,
      longitude: b.longitude,
      responsibleName: b.responsibleName,
      phone: b.phone,
      email: b.email,
      people: {
        responsible: resolve('responsibleUserId', b.responsibleUserId),
        preposto: resolve('prepostoUserId', b.prepostoUserId),
        manager: resolve('managerUserId', b.managerUserId),
        fiscal: resolve('fiscalUserId', b.fiscalUserId)
      },
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString()
    },
    structure: { sectors, places, assets },
    totals: {
      workOrders: workOrders.length,
      open: workOrders.filter((o) => !closed.has(o.status)).length,
      approvedBudgetTotal: [...approved.values()].reduce((s, v) => s + v, 0)
    },
    changes: changes.map((c) => ({
      id: c.id,
      at: c.createdAt.toISOString(),
      kind: c.kind,
      byName: c.userName,
      entries: (Array.isArray(c.changes) ? c.changes : []) as unknown as BuildingChangeEntry[]
    })),
    workOrders
  };
}
