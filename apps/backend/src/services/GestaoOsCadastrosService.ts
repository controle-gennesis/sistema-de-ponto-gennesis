import { GestaoOsProfile, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { prisma } from '../lib/prisma';
import { createError } from '../middleware/errorHandler';
import {
  attachWarrantyToLocationTree,
  loadAssetWarrantyMap,
  loadCategoryChecklistId,
  persistAssetWarranty,
  persistCategoryChecklistId,
  parseChecklistLabels,
  parseOptionalDate,
  upsertChecklistTemplate
} from '../lib/gestaoOsChecklistCopy';
import {
  persistAssetSerial,
  persistBuildingEdital,
  loadAssetSerialMap,
  loadBuildingEditalMap,
  loadUnitBuildingIds
} from '../lib/gestaoOsEdital';
import { gestaoOsService } from './GestaoOsService';
import {
  PROPERTY_TYPES,
  recordBuildingChange,
  snapshotBuilding,
  type BuildingActor
} from '../lib/gestaoOsBuildingFicha';

/** Campos de caracterização do imóvel (req 08), prontos para gravar. Só devolve o que veio no pedido. */
function buildingCharacterization(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  const text = (v: unknown) => (v == null ? null : String(v).trim() || null);
  for (const f of ['postalCode', 'street', 'streetNumber', 'complement', 'district', 'city'] as const) {
    if (input[f] !== undefined) out[f] = text(input[f]);
  }
  if (input.state !== undefined) {
    const uf = text(input.state)?.toUpperCase() ?? null;
    if (uf && !/^[A-Z]{2}$/.test(uf)) throw createError('UF deve ter 2 letras', 400);
    out.state = uf;
  }
  if (input.propertyType !== undefined) {
    const t = text(input.propertyType)?.toUpperCase() ?? null;
    if (t && !PROPERTY_TYPES[t]) throw createError('Tipo do imóvel inválido', 400);
    out.propertyType = t;
  }
  if (input.areaM2 !== undefined) {
    const raw = input.areaM2 == null ? '' : String(input.areaM2).trim().replace(',', '.');
    if (raw === '') out.areaM2 = null;
    else {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) throw createError('Área inválida', 400);
      out.areaM2 = n;
    }
  }
  return out;
}

async function qrCodeToDataUrl(
  text: string,
  opts?: { margin?: number; width?: number; errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }
): Promise<string> {
  try {
    const QRCode = (await import('qrcode')).default;
    return QRCode.toDataURL(text, opts);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("Cannot find module 'qrcode'") || msg.includes('Cannot find package')) {
      throw createError(
        'Dependência qrcode não instalada. Rode npm install na raiz do monorepo e reinicie o backend.',
        500
      );
    }
    throw e;
  }
}

function parseOptionalNonNegativeInt(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

const EQUIPMENT_DOC_KINDS = new Set([
  'MANUAL',
  'WARRANTY',
  'LAUDO',
  'CHECKLIST_IFSP',
  'MANUAL_PATRIMONIO',
  'OTHER'
]);

function parseEquipmentAttachments(value: unknown): Prisma.InputJsonValue | undefined {
  if (value == null) return undefined;
  if (!Array.isArray(value)) throw createError('Anexos inválidos', 400);
  const parsed: Array<{ url: string; name: string; mimeType?: string; kind?: string }> = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const url = String(row.url ?? '').trim();
    const name = String(row.name ?? row.originalName ?? 'anexo').trim() || 'anexo';
    if (!url) continue;
    const kindRaw = String(row.kind ?? '').toUpperCase();
    parsed.push({
      url,
      name,
      ...(row.mimeType ? { mimeType: String(row.mimeType) } : {}),
      ...(EQUIPMENT_DOC_KINDS.has(kindRaw) ? { kind: kindRaw } : {})
    });
  }
  return parsed as Prisma.InputJsonValue;
}

function newQrToken(): string {
  return randomBytes(16).toString('hex');
}

function parseProfile(value: unknown): GestaoOsProfile {
  const raw = String(value ?? 'REQUESTER').toUpperCase();
  if (raw === 'REQUESTER' || raw === 'MANAGER' || raw === 'TECHNICIAN' || raw === 'ADMIN') {
    return raw;
  }
  throw createError('Perfil de acesso inválido', 400);
}

function frontendBaseUrl(): string {
  return (
    process.env.FRONTEND_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    'http://localhost:3000'
  ).replace(/\/$/, '');
}

function assetQrPayloadUrl(qrToken: string): string {
  return `${frontendBaseUrl()}/ponto/meus-chamados?qr=${encodeURIComponent(qrToken)}`;
}

function buildingCloseQrPayload(qrToken: string): string {
  return `gennesis-os-close:${qrToken}`;
}

const DEFAULT_CATEGORIES = [
  { name: 'Elétrica', code: 'ELE' },
  { name: 'Hidráulica', code: 'HID' },
  { name: 'Climatização / Refrigeração', code: 'CLI' },
  { name: 'TI / Telefonia', code: 'TI' },
  { name: 'Civil / Alvenaria', code: 'CIV' },
  { name: 'Pintura', code: 'PIN' },
  { name: 'Marcenaria', code: 'MAR' },
  { name: 'Limpeza / Conservação', code: 'LIM' },
  { name: 'Segurança / Acesso', code: 'SEG' },
  { name: 'Outros', code: 'OUT' }
] as const;

const PROVIDER_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'DESCREDENCIADA'] as const;
type ProviderStatus = (typeof PROVIDER_STATUSES)[number];
export const PROVIDER_STATUS_LABEL: Record<ProviderStatus, string> = {
  ACTIVE: 'Ativa',
  SUSPENDED: 'Suspensa',
  INACTIVE: 'Inativa',
  DESCREDENCIADA: 'Descredenciada'
};

function parseIdList(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.map(String).filter(Boolean))] : [];
}

/** Dígitos verificadores do CNPJ. */
export function isValidCnpj(digits: string): boolean {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(digits[12]) && calc(13) === Number(digits[13]);
}

export class GestaoOsCadastrosService {
  // ─── Empresas / Filiais ───────────────────────────────────────────

  async listCompanies(opts?: { userId?: string; isAdmin?: boolean }) {
    const where =
      opts?.isAdmin || !opts?.userId
        ? {}
        : { members: { some: { userId: opts.userId, isActive: true } } };
    return prisma.gestaoOsCompany.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        branches: { orderBy: { name: 'asc' } },
        _count: { select: { members: true, buildings: true, providers: true } }
      }
    });
  }

  async createCompany(
    input: {
      name?: string;
      tradeName?: string | null;
      document?: string | null;
      code?: string | null;
    },
    creatorUserId?: string
  ) {
    const name = String(input.name ?? '').trim();
    if (!name) throw createError('Informe o nome da empresa', 400);
    const company = await prisma.gestaoOsCompany.create({
      data: {
        name,
        tradeName: input.tradeName?.trim() || null,
        document: input.document?.trim() || null,
        code: input.code?.trim() || null,
        ...(creatorUserId
          ? {
              members: {
                create: {
                  userId: creatorUserId,
                  profile: 'ADMIN'
                }
              }
            }
          : {})
      },
      include: { branches: true, members: true }
    });
    // Seed categorias e locais padrão da empresa
    await gestaoOsService.ensureDefaultLocations(company.id);
    return company;
  }

  async updateCompany(
    id: string,
    input: {
      name?: string;
      tradeName?: string | null;
      document?: string | null;
      code?: string | null;
      isActive?: boolean;
    }
  ) {
    const existing = await prisma.gestaoOsCompany.findUnique({ where: { id } });
    if (!existing) throw createError('Empresa não encontrada', 404);
    return prisma.gestaoOsCompany.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.tradeName !== undefined ? { tradeName: input.tradeName?.trim() || null } : {}),
        ...(input.document !== undefined ? { document: input.document?.trim() || null } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      },
      include: { branches: { orderBy: { name: 'asc' } } }
    });
  }

  async createBranch(input: {
    companyId?: string;
    name?: string;
    code?: string | null;
    address?: string | null;
  }) {
    const companyId = String(input.companyId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!companyId) throw createError('Informe a empresa da filial', 400);
    if (!name) throw createError('Informe o nome da filial', 400);
    const company = await prisma.gestaoOsCompany.findUnique({ where: { id: companyId } });
    if (!company) throw createError('Empresa não encontrada', 404);
    return prisma.gestaoOsBranch.create({
      data: {
        companyId,
        name,
        code: input.code?.trim() || null,
        address: input.address?.trim() || null
      }
    });
  }

  async updateBranch(
    id: string,
    input: {
      name?: string;
      code?: string | null;
      address?: string | null;
      isActive?: boolean;
    }
  ) {
    const existing = await prisma.gestaoOsBranch.findUnique({ where: { id } });
    if (!existing) throw createError('Filial não encontrada', 404);
    return prisma.gestaoOsBranch.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
  }

  // ─── Locais / Ativos ──────────────────────────────────────────────

  async getLocationTreeAdmin(companyId?: string | null) {
    const where: Prisma.GestaoOsBuildingWhereInput = {};
    if (companyId) where.companyId = companyId;
    const tree = await prisma.gestaoOsBuilding.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        company: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        sectors: {
          orderBy: { name: 'asc' },
          include: {
            places: {
              orderBy: { name: 'asc' },
              include: {
                assets: { orderBy: { name: 'asc' } }
              }
            }
          }
        }
      }
    });
    return attachWarrantyToLocationTree(tree).then(async (withWarranty) => {
      const ids: string[] = [];
      const buildingIds: string[] = [];
      for (const b of withWarranty as Array<{
        id: string;
        sectors?: Array<{ places?: Array<{ assets?: Array<{ id: string }> }> }>;
      }>) {
        buildingIds.push(b.id);
        for (const s of b.sectors ?? []) {
          for (const p of s.places ?? []) {
            for (const a of p.assets ?? []) ids.push(a.id);
          }
        }
      }
      const [serials, buildings] = await Promise.all([
        loadAssetSerialMap(ids),
        loadBuildingEditalMap(buildingIds)
      ]);
      return (withWarranty as Array<Record<string, unknown> & { id: string; sectors?: unknown }>).map(
        (building) => ({
          ...building,
          ...(buildings.get(building.id) || {}),
          sectors: ((building.sectors as Array<{ places?: Array<{ assets?: Array<{ id: string }> }> }>) ?? []).map(
            (sector) => ({
              ...sector,
              places: (sector.places ?? []).map((place) => ({
                ...place,
                assets: (place.assets ?? []).map((asset) => ({
                  ...asset,
                  serialNumber: serials.get(asset.id) ?? null
                }))
              }))
            })
          )
        })
      );
    });
  }

  async createBuilding(input: {
    name?: string;
    code?: string | null;
    companyId?: string | null;
    branchId?: string | null;
    address?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    responsibleUserId?: string | null;
    prepostoUserId?: string | null;
    managerUserId?: string | null;
    fiscalUserId?: string | null;
    responsibleName?: string | null;
    phone?: string | null;
    email?: string | null;
    costCenterId?: string | null;
    propertyType?: string | null;
    areaM2?: number | string | null;
    postalCode?: string | null;
    street?: string | null;
    streetNumber?: string | null;
    complement?: string | null;
    district?: string | null;
    city?: string | null;
    state?: string | null;
  }, actor?: BuildingActor) {
    const name = String(input.name ?? '').trim();
    if (!name) throw createError('Informe o nome do prédio', 400);
    const created = await prisma.gestaoOsBuilding.create({
      data: {
        name,
        code: input.code?.trim() || null,
        companyId: input.companyId?.trim() || null,
        branchId: input.branchId?.trim() || null,
        costCenterId: input.costCenterId?.trim() || null,
        ...buildingCharacterization(input as Record<string, unknown>)
      }
    });
    await persistBuildingEdital(created.id, {
      address: input.address?.trim() || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      responsibleUserId: input.responsibleUserId?.trim() || null,
      prepostoUserId: input.prepostoUserId?.trim() || null,
      managerUserId: input.managerUserId?.trim() || null,
      fiscalUserId: input.fiscalUserId?.trim() || null,
      responsibleName: input.responsibleName?.trim() || null,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
      qrToken: newQrToken()
    });
    const afterCreate = await snapshotBuilding(created.id);
    if (afterCreate) await recordBuildingChange(null, afterCreate, actor);
    return created;
  }

  async updateBuilding(
    id: string,
    input: {
      name?: string;
      code?: string | null;
      companyId?: string | null;
      branchId?: string | null;
      isActive?: boolean;
      address?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      responsibleUserId?: string | null;
      prepostoUserId?: string | null;
      managerUserId?: string | null;
      fiscalUserId?: string | null;
      responsibleName?: string | null;
      phone?: string | null;
      email?: string | null;
      regenerateQr?: boolean;
      costCenterId?: string | null;
      propertyType?: string | null;
      areaM2?: number | string | null;
      postalCode?: string | null;
      street?: string | null;
      streetNumber?: string | null;
      complement?: string | null;
      district?: string | null;
      city?: string | null;
      state?: string | null;
    },
    actor?: BuildingActor
  ) {
    const existing = await prisma.gestaoOsBuilding.findUnique({ where: { id } });
    if (!existing) throw createError('Prédio não encontrado', 404);
    const before = await snapshotBuilding(id);
    const updated = await prisma.gestaoOsBuilding.update({
      where: { id },
      data: {
        ...buildingCharacterization(input as Record<string, unknown>),
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.companyId !== undefined ? { companyId: input.companyId?.trim() || null } : {}),
        ...(input.branchId !== undefined ? { branchId: input.branchId?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
        ...(input.costCenterId !== undefined
          ? { costCenterId: input.costCenterId?.trim() || null }
          : {})
      }
    });
    await persistBuildingEdital(id, {
      ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      ...(input.responsibleUserId !== undefined
        ? { responsibleUserId: input.responsibleUserId?.trim() || null }
        : {}),
      ...(input.prepostoUserId !== undefined
        ? { prepostoUserId: input.prepostoUserId?.trim() || null }
        : {}),
      ...(input.managerUserId !== undefined
        ? { managerUserId: input.managerUserId?.trim() || null }
        : {}),
      ...(input.fiscalUserId !== undefined
        ? { fiscalUserId: input.fiscalUserId?.trim() || null }
        : {}),
      ...(input.responsibleName !== undefined
        ? { responsibleName: input.responsibleName?.trim() || null }
        : {}),
      ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
      ...(input.email !== undefined ? { email: input.email?.trim() || null } : {}),
      ...(input.regenerateQr ? { qrToken: newQrToken() } : {})
    });
    // Histórico do cadastro (req 08): quem mudou, quando, e o que era antes e depois.
    const afterUpdate = await snapshotBuilding(id);
    if (afterUpdate) await recordBuildingChange(before, afterUpdate, actor);
    return updated;
  }

  async createSector(input: { buildingId?: string; name?: string; code?: string | null }) {
    const buildingId = String(input.buildingId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!buildingId) throw createError('Informe o prédio', 400);
    if (!name) throw createError('Informe o nome do andar/setor', 400);
    const building = await prisma.gestaoOsBuilding.findUnique({ where: { id: buildingId } });
    if (!building) throw createError('Prédio não encontrado', 404);
    return prisma.gestaoOsSector.create({
      data: { buildingId, name, code: input.code?.trim() || null }
    });
  }

  async updateSector(
    id: string,
    input: { name?: string; code?: string | null; isActive?: boolean }
  ) {
    const existing = await prisma.gestaoOsSector.findUnique({ where: { id } });
    if (!existing) throw createError('Andar/setor não encontrado', 404);
    return prisma.gestaoOsSector.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
  }

  async createPlace(input: { sectorId?: string; name?: string; code?: string | null }) {
    const sectorId = String(input.sectorId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!sectorId) throw createError('Informe o andar/setor', 400);
    if (!name) throw createError('Informe o nome da sala/local', 400);
    const sector = await prisma.gestaoOsSector.findUnique({ where: { id: sectorId } });
    if (!sector) throw createError('Andar/setor não encontrado', 404);
    return prisma.gestaoOsPlace.create({
      data: { sectorId, name, code: input.code?.trim() || null }
    });
  }

  async updatePlace(
    id: string,
    input: { name?: string; code?: string | null; isActive?: boolean }
  ) {
    const existing = await prisma.gestaoOsPlace.findUnique({ where: { id } });
    if (!existing) throw createError('Sala/local não encontrado', 404);
    return prisma.gestaoOsPlace.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
  }

  async createAsset(input: {
    placeId?: string;
    name?: string;
    code?: string | null;
    category?: string | null;
    warrantyEndsAt?: unknown;
    serialNumber?: string | null;
  }) {
    const placeId = String(input.placeId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!placeId) throw createError('Informe a sala/local do ativo', 400);
    if (!name) throw createError('Informe o nome do ativo', 400);
    const place = await prisma.gestaoOsPlace.findUnique({ where: { id: placeId } });
    if (!place) throw createError('Sala/local não encontrado', 404);
    const created = await prisma.gestaoOsAsset.create({
      data: {
        placeId,
        name,
        code: input.code?.trim() || null,
        category: input.category?.trim() || null,
        qrToken: newQrToken()
      }
    });
    const warrantyEndsAt = parseOptionalDate(input.warrantyEndsAt);
    await persistAssetWarranty(created.id, warrantyEndsAt);
    await persistAssetSerial(created.id, input.serialNumber?.trim() || null);
    return {
      ...created,
      warrantyEndsAt: warrantyEndsAt ? warrantyEndsAt.toISOString() : null,
      serialNumber: input.serialNumber?.trim() || null
    };
  }

  async updateAsset(
    id: string,
    input: {
      name?: string;
      code?: string | null;
      category?: string | null;
      isActive?: boolean;
      regenerateQr?: boolean;
      warrantyEndsAt?: unknown;
      serialNumber?: string | null;
    }
  ) {
    const existing = await prisma.gestaoOsAsset.findUnique({ where: { id } });
    if (!existing) throw createError('Ativo não encontrado', 404);
    const updated = await prisma.gestaoOsAsset.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.category !== undefined ? { category: input.category?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
        ...(input.regenerateQr ? { qrToken: newQrToken() } : {})
      }
    });
    const warrantyEndsAt = parseOptionalDate(input.warrantyEndsAt);
    await persistAssetWarranty(id, warrantyEndsAt);
    if (input.serialNumber !== undefined) {
      await persistAssetSerial(id, input.serialNumber?.trim() || null);
    }
    const map = warrantyEndsAt === undefined ? await loadAssetWarrantyMap([id]) : null;
    return {
      ...updated,
      warrantyEndsAt:
        warrantyEndsAt === undefined
          ? map?.get(id)?.toISOString() ?? null
          : warrantyEndsAt
            ? warrantyEndsAt.toISOString()
            : null
    };
  }

  async deleteBuilding(id: string) {
    const existing = await prisma.gestaoOsBuilding.findUnique({ where: { id } });
    if (!existing) throw createError('Prédio não encontrado', 404);
    await prisma.gestaoOsBuilding.delete({ where: { id } });
    return { id };
  }

  async deleteSector(id: string) {
    const existing = await prisma.gestaoOsSector.findUnique({ where: { id } });
    if (!existing) throw createError('Andar/setor não encontrado', 404);
    await prisma.gestaoOsSector.delete({ where: { id } });
    return { id };
  }

  async deletePlace(id: string) {
    const existing = await prisma.gestaoOsPlace.findUnique({ where: { id } });
    if (!existing) throw createError('Sala/local não encontrado', 404);
    await prisma.gestaoOsPlace.delete({ where: { id } });
    return { id };
  }

  async deleteAsset(id: string) {
    const existing = await prisma.gestaoOsAsset.findUnique({ where: { id } });
    if (!existing) throw createError('Ativo não encontrado', 404);
    await prisma.gestaoOsAsset.delete({ where: { id } });
    return { id };
  }

  // ─── Catálogo de equipamentos (grupo › subgrupo › equipamento) ───

  async getEquipmentCatalog() {
    return prisma.gestaoOsEquipmentGroup.findMany({
      orderBy: { name: 'asc' },
      include: {
        subgroups: {
          orderBy: { name: 'asc' },
          include: {
            equipments: { orderBy: { name: 'asc' } }
          }
        }
      }
    });
  }

  async createEquipmentGroup(input: { name?: string }) {
    const name = String(input.name ?? '').trim();
    if (!name) throw createError('Informe o nome do grupo', 400);
    return prisma.gestaoOsEquipmentGroup.create({ data: { name } });
  }

  async updateEquipmentGroup(id: string, input: { name?: string; isActive?: boolean }) {
    const existing = await prisma.gestaoOsEquipmentGroup.findUnique({ where: { id } });
    if (!existing) throw createError('Grupo não encontrado', 404);
    return prisma.gestaoOsEquipmentGroup.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
  }

  async deleteEquipmentGroup(id: string) {
    const existing = await prisma.gestaoOsEquipmentGroup.findUnique({ where: { id } });
    if (!existing) throw createError('Grupo não encontrado', 404);
    await prisma.gestaoOsEquipmentGroup.delete({ where: { id } });
    return { id };
  }

  async createEquipmentSubgroup(input: { groupId?: string; name?: string }) {
    const groupId = String(input.groupId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!groupId) throw createError('Selecione o grupo', 400);
    if (!name) throw createError('Informe o nome do subgrupo', 400);
    const group = await prisma.gestaoOsEquipmentGroup.findUnique({ where: { id: groupId } });
    if (!group) throw createError('Grupo não encontrado', 404);
    return prisma.gestaoOsEquipmentSubgroup.create({ data: { groupId, name } });
  }

  async updateEquipmentSubgroup(id: string, input: { name?: string; isActive?: boolean }) {
    const existing = await prisma.gestaoOsEquipmentSubgroup.findUnique({ where: { id } });
    if (!existing) throw createError('Subgrupo não encontrado', 404);
    return prisma.gestaoOsEquipmentSubgroup.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
  }

  async deleteEquipmentSubgroup(id: string) {
    const existing = await prisma.gestaoOsEquipmentSubgroup.findUnique({ where: { id } });
    if (!existing) throw createError('Subgrupo não encontrado', 404);
    await prisma.gestaoOsEquipmentSubgroup.delete({ where: { id } });
    return { id };
  }

  async createEquipment(input: {
    subgroupId?: string;
    name?: string;
    manufacturer?: string | null;
    model?: string | null;
    defaultSlaHours?: number | string | null;
    expectedLifeYears?: number | string | null;
    notes?: string | null;
    attachments?: unknown;
  }) {
    const subgroupId = String(input.subgroupId ?? '').trim();
    const name = String(input.name ?? '').trim();
    if (!subgroupId) throw createError('Selecione o subgrupo', 400);
    if (!name) throw createError('Informe o nome do equipamento', 400);
    const subgroup = await prisma.gestaoOsEquipmentSubgroup.findUnique({
      where: { id: subgroupId }
    });
    if (!subgroup) throw createError('Subgrupo não encontrado', 404);
    const attachments = parseEquipmentAttachments(input.attachments);
    return prisma.gestaoOsEquipment.create({
      data: {
        subgroupId,
        name,
        manufacturer: input.manufacturer?.trim() || null,
        model: input.model?.trim() || null,
        defaultSlaHours: parseOptionalNonNegativeInt(input.defaultSlaHours),
        expectedLifeYears: parseOptionalNonNegativeInt(input.expectedLifeYears),
        notes: input.notes?.trim() || null,
        ...(attachments !== undefined ? { attachments } : {})
      }
    });
  }

  async updateEquipment(
    id: string,
    input: {
      name?: string;
      manufacturer?: string | null;
      model?: string | null;
      isActive?: boolean;
      defaultSlaHours?: number | string | null;
      expectedLifeYears?: number | string | null;
      notes?: string | null;
      attachments?: unknown;
    }
  ) {
    const existing = await prisma.gestaoOsEquipment.findUnique({ where: { id } });
    if (!existing) throw createError('Equipamento não encontrado', 404);
    const attachments = parseEquipmentAttachments(input.attachments);
    return prisma.gestaoOsEquipment.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.manufacturer !== undefined
          ? { manufacturer: input.manufacturer?.trim() || null }
          : {}),
        ...(input.model !== undefined ? { model: input.model?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
        ...(input.defaultSlaHours !== undefined
          ? { defaultSlaHours: parseOptionalNonNegativeInt(input.defaultSlaHours) }
          : {}),
        ...(input.expectedLifeYears !== undefined
          ? { expectedLifeYears: parseOptionalNonNegativeInt(input.expectedLifeYears) }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        ...(attachments !== undefined ? { attachments } : {})
      }
    });
  }

  async deleteEquipment(id: string) {
    const existing = await prisma.gestaoOsEquipment.findUnique({ where: { id } });
    if (!existing) throw createError('Equipamento não encontrado', 404);
    await prisma.gestaoOsEquipment.delete({ where: { id } });
    return { id };
  }

  async getAssetByQrToken(qrToken: string) {
    const token = String(qrToken ?? '').trim().replace(/^gennesis-os-close:/, '');
    if (!token) throw createError('Token do QR inválido', 400);
    const asset = await prisma.gestaoOsAsset.findUnique({
      where: { qrToken: token },
      include: {
        place: {
          include: {
            sector: {
              include: {
                building: {
                  include: {
                    company: { select: { id: true, name: true } },
                    branch: { select: { id: true, name: true } }
                  }
                }
              }
            }
          }
        }
      }
    });
    if (asset?.isActive) {
      const building = asset.place.sector.building;
      const sector = asset.place.sector;
      return {
        kind: 'asset' as const,
        ...asset,
        locationLabel: [building.name, sector.name, asset.place.name, asset.name].join(' › '),
        buildingId: building.id,
        sectorId: sector.id,
        placeId: asset.placeId,
        companyId: building.companyId
      };
    }
    const buildings = await prisma.$queryRawUnsafe<
      Array<{ id: string; name: string; qrToken: string | null }>
    >(
      `SELECT "id", "name", "qrToken" FROM "gestao_os_buildings" WHERE "qrToken" = '${token.replace(
        /'/g,
        "''"
      )}' AND "isActive" = true LIMIT 1`
    );
    const building = buildings[0];
    if (!building) throw createError('QR não encontrado', 404);
    return {
      kind: 'building-close' as const,
      buildingId: building.id,
      name: building.name,
      qrToken: building.qrToken,
      closeToken: token
    };
  }

  async getBuildingCloseQr(buildingId: string) {
    const map = await loadBuildingEditalMap([buildingId]);
    const meta = map.get(buildingId);
    const building = await prisma.gestaoOsBuilding.findUnique({ where: { id: buildingId } });
    if (!building) throw createError('Prédio não encontrado', 404);
    let token = meta?.qrToken;
    if (!token) {
      token = newQrToken();
      await persistBuildingEdital(buildingId, { qrToken: token });
    }
    const payload = buildingCloseQrPayload(token);
    const dataUrl = await qrCodeToDataUrl(payload, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 480
    });
    return {
      buildingId,
      name: building.name,
      qrToken: token,
      payload,
      dataUrl
    };
  }

  private async ensureAssetQrToken(assetId: string, current?: string | null): Promise<string> {
    if (current?.trim()) return current.trim();
    const updated = await prisma.gestaoOsAsset.update({
      where: { id: assetId },
      data: { qrToken: newQrToken() }
    });
    return updated.qrToken;
  }

  private async toAssetQrDto(asset: {
    id: string;
    name: string;
    code: string | null;
    category: string | null;
    qrToken: string | null;
    place: {
      name: string;
      sector: { name: string; building: { name: string } };
    };
  }) {
    const qrToken = await this.ensureAssetQrToken(asset.id, asset.qrToken);
    const payloadUrl = assetQrPayloadUrl(qrToken);
    const dataUrl = await qrCodeToDataUrl(payloadUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 480
    });
    const buildingName = asset.place.sector.building.name;
    const sectorName = asset.place.sector.name;
    const placeName = asset.place.name;
    return {
      assetId: asset.id,
      name: asset.name,
      code: asset.code,
      category: asset.category,
      buildingName,
      sectorName,
      placeName,
      qrToken,
      payloadUrl,
      dataUrl,
      locationLabel: [buildingName, sectorName, placeName].join(' › ')
    };
  }

  async getAssetQrCode(assetId: string) {
    const asset = await prisma.gestaoOsAsset.findUnique({
      where: { id: assetId },
      include: {
        place: {
          include: {
            sector: { include: { building: { select: { name: true } } } }
          }
        }
      }
    });
    if (!asset) throw createError('Ativo não encontrado', 404);
    return this.toAssetQrDto(asset);
  }

  async getAssetQrCodes(assetIds: string[]) {
    const ids = [...new Set(assetIds.map((id) => String(id ?? '').trim()).filter(Boolean))].slice(
      0,
      120
    );
    if (!ids.length) return [];
    const assets = await prisma.gestaoOsAsset.findMany({
      where: { id: { in: ids } },
      include: {
        place: {
          include: {
            sector: { include: { building: { select: { name: true } } } }
          }
        }
      }
    });
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const result = [];
    for (const id of ids) {
      const asset = byId.get(id);
      if (!asset) continue;
      result.push(await this.toAssetQrDto(asset));
    }
    return result;
  }

  // ─── Prestadores ──────────────────────────────────────────────────

  async listProviders(
    companyId?: string | null,
    opts: { status?: string; available?: boolean; search?: string } = {}
  ) {
    const and: Prisma.GestaoOsProviderWhereInput[] = [];
    if (companyId) and.push({ OR: [{ companyId }, { companyId: null }] });
    if (opts.available) and.push({ status: 'ACTIVE' });
    else if (opts.status && PROVIDER_STATUSES.includes(opts.status as ProviderStatus)) {
      and.push({ status: opts.status });
    }
    const search = opts.search?.trim();
    if (search) {
      const digits = search.replace(/\D/g, '');
      and.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { tradeName: { contains: search, mode: 'insensitive' } },
          { city: { contains: search, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ document: { contains: digits } }] : [])
        ]
      });
    }
    const rows = await prisma.gestaoOsProvider.findMany({
      where: and.length ? { AND: and } : {},
      orderBy: { name: 'asc' },
      include: {
        company: { select: { id: true, name: true } },
        _count: { select: { workOrders: true } }
      }
    });
    const ids = [...new Set(rows.flatMap((r) => parseIdList(r.specialtyIds)))];
    const categories = ids.length
      ? await prisma.gestaoOsServiceCategory.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true }
        })
      : [];
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    return rows.map((row) => ({
      ...row,
      statusLabel: PROVIDER_STATUS_LABEL[row.status as ProviderStatus] ?? row.status,
      workOrderCount: row._count.workOrders,
      specialties: parseIdList(row.specialtyIds)
        .filter((id) => catName.has(id))
        .map((id) => ({ id, name: catName.get(id) as string }))
    }));
  }

  /** Confere e normaliza os dados da credenciada; vale para incluir e alterar. */
  private async providerPayload(
    input: Record<string, unknown>,
    existing: Record<string, unknown> | null,
    id: string | null
  ) {
    const text = (key: string, max = 200) => {
      if (input[key] === undefined) return existing ? (existing[key] as string | null) ?? null : null;
      const value = String(input[key] ?? '').trim();
      return value ? value.slice(0, max) : null;
    };
    const name = text('name');
    if (!name) throw createError('Informe a razão social', 400);
    const rawDoc = input.document !== undefined ? String(input.document ?? '') : String(existing?.document ?? '');
    const document = rawDoc.replace(/\D/g, '');
    if (!isValidCnpj(document)) throw createError('CNPJ inválido. Confira os 14 dígitos', 400);
    const duplicate = await prisma.gestaoOsProvider.findFirst({
      where: { document, ...(id ? { NOT: { id } } : {}) },
      select: { name: true }
    });
    if (duplicate) throw createError(`Já existe credenciada com este CNPJ (${duplicate.name})`, 400);
    const street = text('street');
    const city = text('city');
    const state = text('state', 2)?.toUpperCase() ?? null;
    if (!street || !city || !state) throw createError('Informe o endereço: rua, cidade e UF', 400);
    const responsibleName = text('responsibleName');
    if (!responsibleName) throw createError('Informe o responsável pela empresa', 400);
    const phone = text('phone', 40);
    const email = text('email');
    if (!phone && !email) throw createError('Informe ao menos um contato: telefone ou e-mail', 400);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw createError('E-mail inválido', 400);
    const specialtyInput =
      input.specialtyIds !== undefined ? parseIdList(input.specialtyIds) : parseIdList(existing?.specialtyIds);
    const valid = specialtyInput.length
      ? await prisma.gestaoOsServiceCategory.findMany({
          where: { id: { in: specialtyInput } },
          select: { id: true, name: true }
        })
      : [];
    if (!valid.length) throw createError('Escolha ao menos uma especialidade', 400);
    const zip = text('zipCode', 12)?.replace(/\D/g, '') || null;
    return {
      name,
      tradeName: text('tradeName'),
      document,
      street,
      streetNumber: text('streetNumber', 20),
      district: text('district'),
      city,
      state,
      zipCode: zip,
      responsibleName,
      contactName: text('contactName'),
      phone,
      email,
      notes: text('notes', 2000),
      specialtyIds: valid.map((c) => c.id) as Prisma.InputJsonValue,
      specialty: valid.map((c) => c.name).join(', ').slice(0, 250)
    };
  }

  async createProvider(input: Record<string, unknown>) {
    const data = await this.providerPayload(input, null, null);
    const companyId = typeof input.companyId === 'string' && input.companyId.trim() ? input.companyId.trim() : null;
    return prisma.gestaoOsProvider.create({
      data: { ...data, companyId, status: 'ACTIVE', isActive: true }
    });
  }

  async updateProvider(id: string, input: Record<string, unknown>) {
    const existing = await prisma.gestaoOsProvider.findUnique({ where: { id } });
    if (!existing) throw createError('Credenciada não encontrada', 404);
    // A situação só muda pela ação própria, com motivo.
    const data = await this.providerPayload(input, existing as unknown as Record<string, unknown>, id);
    return prisma.gestaoOsProvider.update({ where: { id }, data });
  }

  /** Ativa, suspende, inativa ou descredencia; guarda quem, quando e o motivo. Nada é apagado. */
  async changeProviderStatus(id: string, actorId: string, input: { status?: unknown; reason?: unknown }) {
    const status = String(input.status ?? '').toUpperCase() as ProviderStatus;
    if (!PROVIDER_STATUSES.includes(status)) throw createError('Situação inválida', 400);
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 5) throw createError('Informe o motivo da mudança de situação', 400);
    if (reason.length > 500) throw createError('Motivo muito longo (máx. 500 caracteres)', 400);
    const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "gestao_os_providers" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.gestaoOsProvider.findUnique({ where: { id }, select: { status: true, statusLog: true } });
      if (!row) throw createError('Credenciada não encontrada', 404);
      if (row.status === status) throw createError('A credenciada já está nessa situação', 400);
      const log = Array.isArray(row.statusLog) ? (row.statusLog as unknown[]) : [];
      return tx.gestaoOsProvider.update({
        where: { id },
        data: {
          status,
          isActive: status === 'ACTIVE',
          statusLog: [
            ...log,
            {
              at: new Date().toISOString(),
              byId: actorId,
              byName: actor?.name,
              from: row.status,
              to: status,
              reason
            }
          ] as Prisma.InputJsonValue
        }
      });
    });
  }

  // ─── Categorias de serviço ────────────────────────────────────────

  async ensureDefaultCategories(companyId?: string | null) {
    const where: Prisma.GestaoOsServiceCategoryWhereInput = companyId
      ? { companyId }
      : { companyId: null };
    const count = await prisma.gestaoOsServiceCategory.count({ where });
    if (count > 0) return;
    await prisma.gestaoOsServiceCategory.createMany({
      data: DEFAULT_CATEGORIES.map((c) => ({
        companyId: companyId || null,
        name: c.name,
        code: c.code
      })),
      skipDuplicates: true
    });
  }

  async listCategories(companyId?: string | null) {
    await this.ensureDefaultCategories(companyId || null);
    const where: Prisma.GestaoOsServiceCategoryWhereInput = {};
    if (companyId) where.OR = [{ companyId }, { companyId: null }];
    const rows = await prisma.gestaoOsServiceCategory.findMany({
      where,
      orderBy: { name: 'asc' }
    });
    const withChecklists = await Promise.all(
      rows.map(async (row) => {
        const checklistId = await loadCategoryChecklistId(row.id);
        let checklistItems: Array<{ id: string; label: string }> = [];
        if (checklistId) {
          const template = await prisma.gestaoOsChecklistTemplate.findUnique({
            where: { id: checklistId },
            select: { items: true }
          });
          if (Array.isArray(template?.items)) {
            checklistItems = (template!.items as Array<{ id?: string; label?: string }>)
              .map((item, idx) => ({
                id: item.id || `item-${idx + 1}`,
                label: String(item.label ?? '').trim()
              }))
              .filter((item) => item.label);
          }
        }
        return { ...row, checklistId, checklistItems };
      })
    );
    return withChecklists;
  }

  async createCategory(input: {
    companyId?: string | null;
    name?: string;
    code?: string | null;
    description?: string | null;
    checklistItems?: unknown;
  }) {
    const name = String(input.name ?? '').trim();
    if (!name) throw createError('Informe o nome da categoria', 400);
    const created = await prisma.gestaoOsServiceCategory.create({
      data: {
        companyId: input.companyId?.trim() || null,
        name,
        code: input.code?.trim() || null,
        description: input.description?.trim() || null
      }
    });
    const labels = parseChecklistLabels(input.checklistItems);
    let checklistId: string | null = null;
    if (labels.length) {
      checklistId = await upsertChecklistTemplate({
        companyId: created.companyId,
        name: `Tipo: ${created.name}`,
        planType: 'PREVENTIVE',
        category: created.name,
        labels
      });
      await persistCategoryChecklistId(created.id, checklistId);
    }
    return { ...created, checklistId, checklistItems: labels.map((label, idx) => ({ id: `item-${idx + 1}`, label })) };
  }

  async updateCategory(
    id: string,
    input: {
      name?: string;
      code?: string | null;
      description?: string | null;
      isActive?: boolean;
      checklistItems?: unknown;
    }
  ) {
    const existing = await prisma.gestaoOsServiceCategory.findUnique({ where: { id } });
    if (!existing) throw createError('Categoria não encontrada', 404);
    const updated = await prisma.gestaoOsServiceCategory.update({
      where: { id },
      data: {
        ...(input.name != null ? { name: String(input.name).trim() || existing.name } : {}),
        ...(input.code !== undefined ? { code: input.code?.trim() || null } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      }
    });
    if (input.checklistItems === undefined) {
      const checklistId = await loadCategoryChecklistId(id);
      return { ...updated, checklistId };
    }
    const labels = parseChecklistLabels(input.checklistItems);
    const existingChecklistId = await loadCategoryChecklistId(id);
    if (!labels.length) {
      await persistCategoryChecklistId(id, null);
      return { ...updated, checklistId: null, checklistItems: [] };
    }
    const checklistId = await upsertChecklistTemplate({
      companyId: updated.companyId,
      name: `Tipo: ${updated.name}`,
      planType: 'PREVENTIVE',
      category: updated.name,
      labels,
      existingId: existingChecklistId
    });
    await persistCategoryChecklistId(id, checklistId);
    return {
      ...updated,
      checklistId,
      checklistItems: labels.map((label, idx) => ({ id: `item-${idx + 1}`, label }))
    };
  }

  async deleteCategory(id: string) {
    const existing = await prisma.gestaoOsServiceCategory.findUnique({ where: { id } });
    if (!existing) throw createError('Categoria não encontrada', 404);
    await prisma.gestaoOsServiceCategory.delete({ where: { id } });
    return { id };
  }

  // ─── Configurações (numeração) ────────────────────────────────────

  async getSettings() {
    await prisma.$executeRawUnsafe(`
      INSERT INTO "gestao_os_settings" ("id", "nextOsNumber", "updatedAt")
      VALUES ('default', 1, CURRENT_TIMESTAMP)
      ON CONFLICT ("id") DO NOTHING;
    `);
    const rows = await prisma.$queryRaw<{ nextOsNumber: number }[]>`
      SELECT "nextOsNumber" FROM "gestao_os_settings" WHERE "id" = 'default' LIMIT 1
    `;
    const nextOsNumber = Number(rows[0]?.nextOsNumber ?? 1);
    const osAgg = await prisma.$queryRaw<{ max: number | null }[]>`
      SELECT MAX("osNumber")::int AS max FROM "gestao_os_work_orders"
    `;
    const maxExisting = Number(osAgg[0]?.max ?? 0);
    return {
      id: 'default',
      nextOsNumber,
      maxExistingDisplayNumber: maxExisting,
      suggestedNext: Math.max(maxExisting + 1, nextOsNumber)
    };
  }

  async updateSettings(input: { nextOsNumber?: unknown }) {
    const raw = Number(input.nextOsNumber);
    if (!Number.isFinite(raw) || raw < 1 || !Number.isInteger(raw)) {
      throw createError('Informe um número de OS válido (inteiro ≥ 1)', 400);
    }
    const osAgg = await prisma.$queryRaw<{ max: number | null }[]>`
      SELECT MAX("osNumber")::int AS max FROM "gestao_os_work_orders"
    `;
    const maxExisting = Number(osAgg[0]?.max ?? 0);
    if (raw <= maxExisting) {
      throw createError(
        `O próximo número deve ser maior que a última OS existente (#${maxExisting})`,
        400
      );
    }
    await prisma.$executeRaw`
      INSERT INTO "gestao_os_settings" ("id", "nextOsNumber", "updatedAt")
      VALUES ('default', ${raw}, CURRENT_TIMESTAMP)
      ON CONFLICT ("id") DO UPDATE
      SET "nextOsNumber" = EXCLUDED."nextOsNumber",
          "updatedAt" = CURRENT_TIMESTAMP
    `;
    return {
      id: 'default',
      nextOsNumber: raw,
      maxExistingDisplayNumber: maxExisting,
      suggestedNext: Math.max(maxExisting + 1, raw)
    };
  }

  // ─── Usuários / perfis ────────────────────────────────────────────

  async listMemberships(companyId?: string | null) {
    const where: Prisma.GestaoOsMembershipWhereInput = {};
    if (companyId) where.companyId = companyId;
    return prisma.gestaoOsMembership.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true, role: true, isActive: true } },
        company: { select: { id: true, name: true } }
      }
    });
  }

  async upsertMembership(input: {
    companyId?: string;
    userId?: string;
    profile?: unknown;
    isActive?: boolean;
  }) {
    const companyId = String(input.companyId ?? '').trim();
    const userId = String(input.userId ?? '').trim();
    if (!companyId) throw createError('Informe a empresa', 400);
    if (!userId) throw createError('Informe o usuário', 400);
    const profile = parseProfile(input.profile);
    const [company, user] = await Promise.all([
      prisma.gestaoOsCompany.findUnique({ where: { id: companyId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
    ]);
    if (!company) throw createError('Empresa não encontrada', 404);
    if (!user) throw createError('Usuário não encontrado', 404);
    return prisma.gestaoOsMembership.upsert({
      where: { companyId_userId: { companyId, userId } },
      create: {
        companyId,
        userId,
        profile,
        isActive: input.isActive !== undefined ? Boolean(input.isActive) : true
      },
      update: {
        profile,
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        company: { select: { id: true, name: true } }
      }
    });
  }

  async updateMembership(
    id: string,
    input: { profile?: unknown; isActive?: boolean }
  ) {
    const existing = await prisma.gestaoOsMembership.findUnique({ where: { id } });
    if (!existing) throw createError('Vínculo não encontrado', 404);
    return prisma.gestaoOsMembership.update({
      where: { id },
      data: {
        ...(input.profile !== undefined ? { profile: parseProfile(input.profile) } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {})
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        company: { select: { id: true, name: true } }
      }
    });
  }

  async listUsersForMembership() {
    return prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
      take: 500
    });
  }

  async listMyUnitBuildings(userId: string) {
    const ids = await loadUnitBuildingIds(userId);
    if (!ids.length) return [];
    const map = await loadBuildingEditalMap(ids);
    const rows = await prisma.gestaoOsBuilding.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, code: true }
    });
    return rows.map((row) => ({
      ...row,
      ...(map.get(row.id) || {})
    }));
  }

  async listFieldBuildings(_userId: string) {
    const places = await prisma.gestaoOsPlace.findMany({
      where: {
        isActive: true,
        sector: { isActive: true, building: { isActive: true } },
      },
      select: {
        id: true,
        name: true,
        sector: {
          select: {
            id: true,
            name: true,
            building: {
              select: { id: true, name: true, address: true },
            },
          },
        },
      },
      orderBy: [{ name: 'asc' }],
      take: 500,
    });
    return places.map((place) => ({
      id: place.id,
      name: place.name,
      placeId: place.id,
      sectorId: place.sector.id,
      sectorName: place.sector.name,
      buildingId: place.sector.building.id,
      buildingName: place.sector.building.name,
      address: place.sector.building.address ?? null,
    }));
  }
}

export const gestaoOsCadastrosService = new GestaoOsCadastrosService();
