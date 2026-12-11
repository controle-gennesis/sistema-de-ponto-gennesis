import { prisma } from '../lib/prisma';
import { fasesFluigDasOcs, type FluigOcFase } from '../lib/fluigOcFase';
import {
  descreverQuantidade,
  espelharCorrecaoNaFd,
  nomeDoUsuario,
  registrarCorrecaoRm,
  rotuloDoMaterial,
  marcarItensAguardandoAprovacao,
  desmarcarItensAguardandoAprovacao,
  itensAguardandoAprovacao,
  type FdCorrecaoAlteracao,
  type RmLinhaCorrigida,
} from '../lib/rmCorrecaoFd';
import { type EngineeringMaterial, Prisma, PurchaseOrderStatus } from '@prisma/client';
import { remapExactUnbCostCenterIdToConsorcio } from '../lib/migrarRmUnbParaConsorcio';
import { isUnbCostCenterRecord, unbCostCenterLabelPrismaWhere } from '../lib/unbCostCenterScope';
import { resolveRmServiceOrderFields } from '../utils/materialRequestServiceOrder';
import { fixMulterOriginalName } from '../lib/fixUploadFileName';
import {
  assertUserCanApproveMaterialRequestForCostCenter,
} from '../lib/rmApprovalAccess';
import {
  isOcStatusCoveringRmItems,
  OC_STATUSES_COVERING_RM_ITEMS,
} from '../lib/rmProcurementCoverage';
import {
  getRmApprovalNotifyUserIds,
  notifyNewPendingApprovalWhatsApp,
  shortSeqNumber,
  notifyRequesterApprovedWhatsApp,
} from '../lib/approvalWhatsAppNotify';

/** OCs já aprovadas (ou etapas posteriores) — entram na média paga das últimas compras. */
const EFFECTIVE_PURCHASE_ORDER_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.APPROVED,
  PurchaseOrderStatus.PENDING_PROOF_VALIDATION,
  PurchaseOrderStatus.PENDING_PROOF_CORRECTION,
  PurchaseOrderStatus.PENDING_NF_ATTACHMENT,
  PurchaseOrderStatus.SENT,
  PurchaseOrderStatus.FINALIZED,
  PurchaseOrderStatus.PARTIALLY_RECEIVED,
  PurchaseOrderStatus.RECEIVED
];

const AVG_PAID_LAST_PURCHASES = 10;

/** Lock de sessão Postgres para serializar geração de requestNumber (mesmo padrão de DpRequest). */
const MATERIAL_REQUEST_NUMBER_ADVISORY_LOCK = 91827365;

/**
 * Transação com advisory lock + generateRequestNumber + create.
 * Prisma default: maxWait 2s, timeout 5s — insuficiente com latência Railway
 * e fila serializada no lock sob concorrência (mesmo padrão de OC).
 */
const MATERIAL_REQUEST_CREATE_TX_OPTIONS = {
  maxWait: Number(process.env.MATERIAL_REQUEST_CREATE_TX_MAX_WAIT_MS) || 30_000,
  timeout: Number(process.env.MATERIAL_REQUEST_CREATE_TX_TIMEOUT_MS) || 90_000,
};

export type DemandSheetAttachment = { url: string; name: string };

function parseDemandSheetAttachments(raw: unknown): DemandSheetAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: DemandSheetAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const url = String((item as { url?: unknown }).url || '').trim();
    if (!url) continue;
    const name =
      fixMulterOriginalName(String((item as { name?: unknown }).name || '').trim()) ||
      'Arquivo anexado';
    out.push({ url, name });
  }
  return out;
}

export function normalizeDemandSheetAttachments(data: {
  demandSheetAttachments?: unknown;
  demandSheetAttachmentUrl?: string | null;
  demandSheetAttachmentName?: string | null;
}): DemandSheetAttachment[] {
  const fromList = parseDemandSheetAttachments(data.demandSheetAttachments);
  if (fromList.length > 0) return fromList;
  const url = (data.demandSheetAttachmentUrl || '').trim();
  if (!url) return [];
  return [
    {
      url,
      name:
        fixMulterOriginalName((data.demandSheetAttachmentName || '').trim()) ||
        'Arquivo anexado',
    },
  ];
}

function demandSheetAttachmentFields(files: DemandSheetAttachment[]) {
  // Client Prisma local ainda pode não ter `demandSheetAttachments` (Json) gerado —
  // só setamos Url/Name aqui; o JSON é persistido em `persistDemandSheetAttachmentsJson`.
  return {
    demandSheetAttachmentUrl: files[0]?.url ?? null,
    demandSheetAttachmentName: files[0]?.name ?? null,
  };
}

type PrismaExecutor = {
  $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown>;
};

/** Persiste a lista JSON mesmo se o Prisma Client estiver desatualizado. */
async function persistDemandSheetAttachmentsJson(
  client: PrismaExecutor,
  id: string,
  files: DemandSheetAttachment[]
) {
  await client.$executeRawUnsafe(
    `UPDATE "material_requests" SET "demandSheetAttachments" = $1::jsonb WHERE "id" = $2`,
    JSON.stringify(files),
    id
  );
}

type NestedPurchaseOrderWithCondition = {
  paymentCondition: string | null;
  totvsIdMov?: number | null;
};

/**
 * Mesma lógica da listagem de OC: parcelCount vem da condição de pagamento.
 * OC enviada ao TOTVS ganha a fase atual no Fluig (G3/G4), lida do espelho.
 */
async function enrichNestedPurchaseOrdersParcelCount<T extends NestedPurchaseOrderWithCondition>(
  orders: T[]
): Promise<Array<T & { paymentParcelCount: number; fluigFase: FluigOcFase | null }>> {
  if (orders.length === 0) return [];
  const codes = [...new Set(orders.map((o) => o.paymentCondition).filter(Boolean))] as string[];
  const countByCode = new Map<string, number>();
  const [conds, fases] = await Promise.all([
    codes.length > 0
      ? prisma.paymentCondition.findMany({
          where: { code: { in: codes } },
          select: { code: true, parcelCount: true }
        })
      : Promise.resolve([]),
    fasesFluigDasOcs(orders.map((o) => o.totvsIdMov)).catch((err) => {
      console.error('[MaterialRequest] fase Fluig das OCs', err);
      return new Map<number, FluigOcFase>();
    })
  ]);
  for (const c of conds) {
    countByCode.set(c.code, c.parcelCount && c.parcelCount >= 1 ? c.parcelCount : 1);
  }
  return orders.map((o) => ({
    ...o,
    paymentParcelCount: o.paymentCondition
      ? countByCode.get(o.paymentCondition) ?? 1
      : 1,
    fluigFase: o.totvsIdMov ? fases.get(o.totvsIdMov) ?? null : null
  }));
}

async function withEnrichedMaterialRequestPurchaseOrders<
  T extends { purchaseOrders?: NestedPurchaseOrderWithCondition[] | null }
>(request: T | null): Promise<T | null> {
  if (!request?.purchaseOrders?.length) return request;
  const purchaseOrders = await enrichNestedPurchaseOrdersParcelCount(request.purchaseOrders);
  return { ...request, purchaseOrders };
}

async function withEnrichedMaterialRequestsPurchaseOrders<
  T extends { purchaseOrders?: NestedPurchaseOrderWithCondition[] | null }
>(requests: T[]): Promise<T[]> {
  const allOrders = requests.flatMap((r) => r.purchaseOrders ?? []);
  if (allOrders.length === 0) return requests;
  const enrichedAll = await enrichNestedPurchaseOrdersParcelCount(allOrders);
  let cursor = 0;
  return requests.map((r) => {
    const n = r.purchaseOrders?.length ?? 0;
    if (n === 0) return r;
    const purchaseOrders = enrichedAll.slice(cursor, cursor + n);
    cursor += n;
    return { ...r, purchaseOrders };
  });
}

export type RmItemProductKind = 'Materiais' | 'Serviços';

function constructionMaterialIdFromSinapi(code?: string | null): string | null {
  const s = (code || '').trim();
  if (!s.startsWith('CM-')) return null;
  const id = s.slice(3).trim();
  return id || null;
}

function mapProductTypeToRmKind(productType?: string | null): RmItemProductKind | null {
  const v = (productType || '').trim().toLowerCase();
  if (!v) return null;
  if (v === 'produto' || v === 'product' || v === 'material' || v === 'materiais') {
    return 'Materiais';
  }
  if (
    v === 'serviço' ||
    v === 'servico' ||
    v === 'service' ||
    v === 'serviços' ||
    v === 'servicos'
  ) {
    return 'Serviços';
  }
  return null;
}

/** Fallback para materiais SINAPI legados (sem espelho CM-*). */
function mapEngineeringCategoryToRmKind(category?: {
  code?: string | null;
  name?: string | null;
} | null): RmItemProductKind | null {
  const code = (category?.code || '').trim().toUpperCase();
  const name = (category?.name || '').trim().toLowerCase();
  if (code === 'MO' || name.includes('mão de obra') || name.includes('mao de obra')) {
    return 'Serviços';
  }
  if (code === 'MAT' || name === 'materiais' || name.includes('material')) {
    return 'Materiais';
  }
  // Equipamentos / outros físicos → Materiais na visão da RM
  if (code === 'EQP' || name.includes('equipamento')) {
    return 'Materiais';
  }
  if (name.includes('serviço') || name.includes('servico')) {
    return 'Serviços';
  }
  return null;
}

type RmItemForProductKind = {
  material?: {
    sinapiCode?: string | null;
    name?: string | null;
    description?: string | null;
    category?: { code?: string | null; name?: string | null } | null;
  } | null;
};

/**
 * Tipo (Materiais/Serviços) por nome de material, guardado por 30 min — o catálogo só é atualizado
 * duas vezes por dia. Guarda também "não achei" (null) para não repetir a busca por prefixo.
 */
const RM_KIND_POR_NOME_TTL_MS = 30 * 60 * 1000;
const rmKindPorNomeCache = new Map<string, { kind: RmItemProductKind | null; em: number }>();

function rmKindPorNomeEmCache(chave: string): { kind: RmItemProductKind | null } | undefined {
  const hit = rmKindPorNomeCache.get(chave);
  if (!hit) return undefined;
  if (Date.now() - hit.em > RM_KIND_POR_NOME_TTL_MS) {
    rmKindPorNomeCache.delete(chave);
    return undefined;
  }
  return hit;
}

function guardarRmKindPorNome(chave: string, kind: RmItemProductKind | null): void {
  if (rmKindPorNomeCache.size > 20_000) rmKindPorNomeCache.clear();
  rmKindPorNomeCache.set(chave, { kind, em: Date.now() });
}

/** Deriva se a RM tem itens de Materiais e/ou Serviços. */
async function withRmItemProductKinds<T extends { items?: RmItemForProductKind[] | null }>(
  requests: T[]
): Promise<Array<T & { itemProductKinds: RmItemProductKind[] }>> {
  const cmIds = new Set<string>();

  for (const r of requests) {
    for (const item of r.items ?? []) {
      const cmId = constructionMaterialIdFromSinapi(item.material?.sinapiCode);
      if (cmId) cmIds.add(cmId);
    }
  }

  const typeByCmId = new Map<string, string | null>();
  const codeByCmId = new Map<string, string | null>();
  if (cmIds.size > 0) {
    const rows = await prisma.constructionMaterial.findMany({
      where: { id: { in: Array.from(cmIds) } },
      select: { id: true, code: true, productType: true, category: true }
    });
    for (const row of rows) {
      typeByCmId.set(row.id, row.productType || row.category);
      const catalogCode = (row.code || '').trim();
      codeByCmId.set(row.id, catalogCode || null);
    }
  }

  // Busca por nome só para itens que o código do catálogo (CM-*) não resolveu.
  const namesForFallback = new Map<string, string>(); // chave minúscula → nome original
  for (const r of requests) {
    for (const item of r.items ?? []) {
      const mat = item.material;
      const cmId = constructionMaterialIdFromSinapi(mat?.sinapiCode);
      if (cmId && mapProductTypeToRmKind(typeByCmId.get(cmId) ?? null)) continue;
      const label = (mat?.name || mat?.description || '').trim();
      if (label) namesForFallback.set(label.toLowerCase(), label);
    }
  }

  const typeByName = new Map<string, RmItemProductKind>();
  const pendentes: string[] = [];
  for (const [chave, nome] of namesForFallback) {
    const hit = rmKindPorNomeEmCache(chave);
    if (hit) {
      if (hit.kind) typeByName.set(chave, hit.kind);
    } else {
      pendentes.push(nome);
    }
  }

  if (pendentes.length > 0) {
    const exactRows = await prisma.constructionMaterial.findMany({
      where: {
        OR: pendentes.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } }))
      },
      select: { name: true, productType: true, category: true }
    });
    for (const row of exactRows) {
      const key = (row.name || '').trim().toLowerCase();
      const kind = mapProductTypeToRmKind(row.productType || row.category);
      if (key && kind) {
        typeByName.set(key, kind);
        guardarRmKindPorNome(key, kind);
      }
    }

    // Prefixo: se todos os candidatos batem o mesmo tipo (ex.: "CIMENTO" → vários Produto).
    // Até 4 buscas ao mesmo tempo (antes era uma por vez).
    const unresolvedNames = pendentes.filter((n) => !typeByName.has(n.trim().toLowerCase()));
    const buscarPrefixo = async (name: string) => {
      const prefix = name.trim();
      const chave = prefix.toLowerCase();
      if (prefix.length < 3) {
        guardarRmKindPorNome(chave, null);
        return;
      }
      const candidates = await prisma.constructionMaterial.findMany({
        where: { name: { startsWith: prefix, mode: 'insensitive' } },
        select: { productType: true, category: true },
        take: 30
      });
      const candidateKinds = new Set<RmItemProductKind>();
      for (const row of candidates) {
        const kind = mapProductTypeToRmKind(row.productType || row.category);
        if (kind) candidateKinds.add(kind);
      }
      const kind = candidateKinds.size === 1 ? Array.from(candidateKinds)[0]! : null;
      if (kind) typeByName.set(chave, kind);
      guardarRmKindPorNome(chave, kind);
    };
    for (let i = 0; i < unresolvedNames.length; i += 4) {
      await Promise.all(unresolvedNames.slice(i, i + 4).map(buscarPrefixo));
    }
  }

  return requests.map((r) => {
    const kinds = new Set<RmItemProductKind>();
    const itemsWithKind = (r.items ?? []).map((item) => {
      const mat = item.material;
      let kind: RmItemProductKind | null = null;
      const cmId = constructionMaterialIdFromSinapi(mat?.sinapiCode);
      const hadCmLink = Boolean(cmId);

      if (cmId && typeByCmId.has(cmId)) {
        kind = mapProductTypeToRmKind(typeByCmId.get(cmId) ?? null);
      }

      if (!kind) {
        const label = (mat?.name || mat?.description || '').trim().toLowerCase();
        if (label && typeByName.has(label)) {
          kind = typeByName.get(label) ?? null;
        }
      }

      if (!kind) {
        kind = mapEngineeringCategoryToRmKind(mat?.category ?? null);
      }

      // Espelho CM-* órfão (cadastro apagado): veio do catálogo de construção → Materiais.
      if (!kind && hadCmLink) {
        kind = 'Materiais';
      }

      if (kind) kinds.add(kind);
      const catalogCode = cmId ? codeByCmId.get(cmId) : null;
      const material =
        mat && catalogCode
          ? { ...mat, code: catalogCode }
          : mat;
      return { ...item, material, productKind: kind };
    });
    const itemProductKinds = (['Materiais', 'Serviços'] as RmItemProductKind[]).filter((k) =>
      kinds.has(k)
    );
    return { ...r, items: itemsWithKind, itemProductKinds };
  });
}

export interface RmDropdownMaterial {
  id: string;
  code: string;
  sinapiCode?: string;
  name: string;
  description: string;
  unit: string;
  /** Produto ou Serviço (cadastro em materiais de construção). */
  productType?: string | null;
  medianPrice: number | null;
  /** Média ponderada das últimas 10 compras efetivas (OCs aprovadas+). */
  avgPaidUnitPrice: number | null;
}

export interface CreateMaterialRequestData {
  requestedBy: string;
  costCenterId: string;
  projectId?: string;
  serviceOrderId?: string;
  serviceOrder?: string;
  obra?: string;
  description?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  demandSheet?: string;
  demandSheetAttachmentUrl?: string;
  demandSheetAttachmentName?: string;
  demandSheetAttachments?: DemandSheetAttachment[];
  items: {
    materialId: string;
    quantity: number;
    /** Valor unitário informado na RM (editável; padrão = média paga). */
    unitPrice?: number | null;
    notes?: string;
    /** Dados bancários (exibido/obrigatório quando o item é Serviço). */
    bankDetails?: string | null;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
  }[];
}

export interface UpdateMaterialRequestStatusData {
  status: 'PENDING' | 'IN_REVIEW' | 'APPROVED' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'REJECTED' | 'CANCELLED';
  approvedBy?: string;
  rejectedBy?: string;
  rejectionReason?: string;
  /** Observação do compras ao enviar para Correção RM (o que deve ser alterado). */
  correctionNote?: string;
}

export interface UpdateMaterialRequestCorrectionData {
  costCenterId: string;
  projectId?: string;
  serviceOrderId?: string;
  serviceOrder?: string;
  obra?: string;
  description?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  items: {
    materialId: string;
    quantity: number;
    unitPrice?: number | null;
    notes?: string;
    bankDetails?: string | null;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
  }[];
  demandSheet?: string;
  demandSheetAttachmentUrl?: string;
  demandSheetAttachmentName?: string;
  demandSheetAttachments?: DemandSheetAttachment[];
  /** Se true, volta para PENDING após salvar (reenvio para aprovação). */
  submitForApproval?: boolean;
  /** Mesma ordem de `items`: material da linha antes da correção e rótulo do material atual. */
  correcaoLinhas?: { originalMaterialId?: string; materialLabel?: string }[];
}

/** Busca de materiais: letras com acento → sem acento (o mesmo par usado no SQL com translate). */
const ACENTOS_BUSCA = 'áàâãäéèêëíìîïóòôõöúùûüçñ';
const SEM_ACENTOS_BUSCA = 'aaaaaeeeeiiiiooooouuuucn';
const PALAVRAS_IGNORADAS_BUSCA = new Set([
  'de', 'da', 'do', 'das', 'dos', 'em', 'com', 'para', 'por', 'p', 'e', 'a', 'o', 'as', 'os', 'ou', 'x', 'c',
  'inclusive', 'tipo', 'comum', 'ref', 'sob', 'sobre',
]);

function normalizarBuscaMaterial(v: string): string {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Palavras da busca (sem acento, sem palavras vazias); números curtos ("12", "3/4") contam. */
function tokensBuscaMaterial(texto: string, tamanhoMin: number): string[] {
  const out: string[] = [];
  for (const t of normalizarBuscaMaterial(texto).split(/[^a-z0-9.,/-]+/)) {
    const tok = t.replace(/^[.,/-]+|[.,/-]+$/g, '');
    if (!tok || PALAVRAS_IGNORADAS_BUSCA.has(tok)) continue;
    const ehNumero = /\d/.test(tok);
    if (!ehNumero && tok.length < tamanhoMin) continue;
    if (!out.includes(tok)) out.push(tok);
  }
  return out;
}

/**
 * RM com OC gerada não pode ser cancelada (vale para todos, inclusive o administrador).
 * Conta toda OC da RM que não esteja cancelada nem reprovada, ligada pela RM ou pelos itens.
 */
async function assertRmSemOcAtiva(materialRequestId: string): Promise<void> {
  const ocs = await prisma.purchaseOrder.findMany({
    where: {
      status: { notIn: ['CANCELLED', 'REJECTED'] },
      OR: [
        { materialRequestId },
        { items: { some: { materialRequestItem: { materialRequestId } } } },
      ],
    },
    select: { orderNumber: true },
  });
  if (ocs.length === 0) return;
  const numeros = ocs.map((o) => o.orderNumber).filter(Boolean).join(', ');
  throw new Error(
    `Esta RM já tem OC gerada${numeros ? ` (${numeros})` : ''}. Cancele ou reprove a OC antes de cancelar a RM.`
  );
}

export class MaterialRequestService {
  /** FD obrigatória exceto quando o centro de custo é UNB. */
  private async assertCreateMaterialRequestFields(data: CreateMaterialRequestData) {
    const costCenter = data.costCenterId
      ? await prisma.costCenter.findUnique({
          where: { id: data.costCenterId },
          select: { name: true, code: true },
        })
      : null;
    if (isUnbCostCenterRecord(costCenter)) return;

    if (!(data.demandSheet || '').trim()) {
      throw new Error('Ficha de demanda é obrigatória');
    }
    if (normalizeDemandSheetAttachments(data).length === 0) {
      throw new Error('Anexo da ficha de demanda é obrigatório');
    }
  }

  private weightedAvgFromPurchaseLines(
    lines: Array<{ quantity: unknown; unitPrice: unknown }>
  ): number | null {
    let sumQty = 0;
    let sumAmount = 0;
    for (const it of lines) {
      const qty = Number(it.quantity);
      const unitPrice = Number(it.unitPrice);
      if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice)) continue;
      sumQty += qty;
      sumAmount += qty * unitPrice;
    }
    if (sumQty <= 0) return null;
    return Math.round((sumAmount / sumQty) * 100) / 100;
  }

  /** Média ponderada das últimas N compras efetivas por EngineeringMaterial.id. */
  private async avgPaidByEngineeringMaterialIds(
    engIds: string[]
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    const unique = [...new Set(engIds.filter(Boolean))];
    if (unique.length === 0) return result;

    const items = await prisma.purchaseOrderItem.findMany({
      where: {
        materialId: { in: unique },
        purchaseOrder: { status: { in: EFFECTIVE_PURCHASE_ORDER_STATUSES } }
      },
      select: {
        materialId: true,
        quantity: true,
        unitPrice: true,
        createdAt: true,
        purchaseOrder: { select: { orderDate: true } }
      },
      orderBy: [{ purchaseOrder: { orderDate: 'desc' } }, { createdAt: 'desc' }]
    });

    const byEng = new Map<string, Array<{ quantity: unknown; unitPrice: unknown }>>();
    for (const it of items) {
      const list = byEng.get(it.materialId) || [];
      if (list.length >= AVG_PAID_LAST_PURCHASES) continue;
      list.push({ quantity: it.quantity, unitPrice: it.unitPrice });
      byEng.set(it.materialId, list);
    }

    for (const [engId, lines] of byEng) {
      const avg = this.weightedAvgFromPurchaseLines(lines);
      if (avg != null) result.set(engId, avg);
    }
    return result;
  }

  /**
   * Prioridade: unitPrice do cliente (editável na RM) → média paga → mediana SINAPI → 0.
   */
  private resolveItemUnitPrice(
    clientUnitPrice: number | null | undefined,
    avgPaid: number | null | undefined,
    medianPrice: unknown
  ): number {
    if (clientUnitPrice != null && clientUnitPrice !== undefined) {
      const n = Number(clientUnitPrice);
      if (Number.isFinite(n) && n >= 0) return Math.round(n * 100) / 100;
    }
    if (avgPaid != null && Number.isFinite(avgPaid) && avgPaid >= 0) {
      return Math.round(avgPaid * 100) / 100;
    }
    const rawMedian = medianPrice != null ? Number(medianPrice) : 0;
    return Number.isFinite(rawMedian) ? Math.round(rawMedian * 100) / 100 : 0;
  }

  /**
   * Materiais do combo da RM: só cadastro de Construção, com espelho em EngineeringMaterial (sinapiCode CM-*).
   * Uma consulta em lote aos eng. existentes e criação apenas dos faltantes.
   */
  async listConstructionMaterialsForRmDropdown(): Promise<RmDropdownMaterial[]> {
    const constructionMaterials = await prisma.constructionMaterial.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' }
    });

    return this.mapConstructionMaterialsToRmDropdown(constructionMaterials);
  }

  /** Busca paginada para dropdown da RM (sem carregar o catálogo inteiro). */
  async searchConstructionMaterialsForRmDropdown(
    search: string,
    limit = 50,
    opts?: { sugestao?: boolean; comIdPrd?: boolean }
  ): Promise<RmDropdownMaterial[]> {
    const term = search.trim();
    if (term.length < 2) return [];
    const take = Math.min(Math.max(limit, 1), 100);
    const sugestao = opts?.sugestao === true;

    // Palavras soltas, sem acento e em qualquer ordem ("jan bas alu" acha "JANELA BASCULANTE EM ALUMINIO").
    // Sugestão (descrição do item da FD): basta bater parte das palavras; o ranking põe as melhores no topo.
    const termoNorm = normalizarBuscaMaterial(term);
    let tokens = tokensBuscaMaterial(term, sugestao ? 3 : 1);
    if (sugestao) tokens = tokens.slice(0, 8);
    if (tokens.length === 0) tokens = [termoNorm];

    const campo = `translate(lower(coalesce("code", '') || ' ' || coalesce("name", '') || ' ' || coalesce("description", '')), $1, $2)`;
    const conds = tokens.map((_, i) => `${campo} LIKE $${i + 3}`);
    const linhas = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT "id" FROM "construction_materials" WHERE "isActive" = true${opts?.comIdPrd ? ' AND "totvsIdPrd" IS NOT NULL' : ''} AND (${conds.join(sugestao ? ' OR ' : ' AND ')}) LIMIT 600`,
      ACENTOS_BUSCA,
      SEM_ACENTOS_BUSCA,
      ...tokens.map((t) => `%${t}%`)
    );
    if (linhas.length === 0) return [];

    const candidatos = await prisma.constructionMaterial.findMany({
      where: { id: { in: linhas.map((l) => l.id) } },
    });

    // Relevância: código exato > código começando > nome começando > todas as palavras no nome >
    // palavras no início das palavras do nome > só na descrição; nome mais curto desempata.
    const pontuar = (cm: { code: string | null; name: string; description: string | null }) => {
      const code = normalizarBuscaMaterial(cm.code || '');
      const name = normalizarBuscaMaterial(cm.name || '');
      const desc = normalizarBuscaMaterial(cm.description || '');
      let p = 0;
      if (code && code === termoNorm) p += 10000;
      else if (code && code.startsWith(termoNorm)) p += 3000;
      if (name.startsWith(termoNorm)) p += 1500;
      const palavrasNome = name.split(/[^a-z0-9]+/).filter(Boolean);
      let noNome = 0;
      let inicioPalavra = 0;
      for (const t of tokens) {
        if (name.includes(t)) noNome += 1;
        else if (!desc.includes(t) && !code.includes(t)) continue;
        if (palavrasNome.some((w) => w.startsWith(t))) inicioPalavra += 1;
      }
      p += noNome * (sugestao ? 120 : 60);
      if (noNome === tokens.length) p += 400;
      p += inicioPalavra * 40;
      if (palavrasNome[0] && tokens[0] && palavrasNome[0].startsWith(tokens[0])) p += 200;
      p -= Math.min(name.length, 200) / 10;
      return p;
    };
    const ordenados = candidatos
      .map((cm) => ({ cm, p: pontuar(cm) }))
      .sort((a, b) => b.p - a.p || a.cm.name.localeCompare(b.cm.name, 'pt-BR'))
      .slice(0, take)
      .map((x) => x.cm);

    return this.mapConstructionMaterialsToRmDropdown(ordenados);
  }

  private async mapConstructionMaterialsToRmDropdown(
    constructionMaterials: Array<{
      id: string;
      name: string;
      description: string | null;
      unit: string;
      isActive: boolean;
      code?: string | null;
      productType?: string | null;
      category?: string | null;
      totvsAvgPaidUnitPrice?: unknown;
    }>
  ): Promise<RmDropdownMaterial[]> {
    if (constructionMaterials.length === 0) {
      return [];
    }

    const sinapiCodes = constructionMaterials.map((cm) => `CM-${cm.id}`);
    const existingEng = await prisma.engineeringMaterial.findMany({
      where: { sinapiCode: { in: sinapiCodes } }
    });
    const engByCode = new Map<string, EngineeringMaterial>(
      existingEng.map((e) => [e.sinapiCode, e])
    );

    for (const cm of constructionMaterials) {
      const sinapiCode = `CM-${cm.id}`;
      if (engByCode.has(sinapiCode)) continue;
      const eng = await prisma.engineeringMaterial.create({
        data: {
          sinapiCode,
          name: cm.name,
          description: cm.description || cm.name,
          unit: cm.unit,
          isActive: cm.isActive
        }
      });
      engByCode.set(sinapiCode, eng);
    }

    const mapped: RmDropdownMaterial[] = constructionMaterials.map((cm) => {
      const sinapiCode = `CM-${cm.id}`;
      const eng = engByCode.get(sinapiCode)!;
      return {
        id: eng.id,
        code: (cm.code || '').trim() || cm.name,
        sinapiCode: eng.sinapiCode,
        name: cm.name,
        description: cm.description || eng.description || '',
        unit: eng.unit,
        productType: cm.productType || cm.category || null,
        medianPrice: eng.medianPrice ? Number(eng.medianPrice) : null,
        avgPaidUnitPrice: null
      };
    });

    const avgByEng = await this.avgPaidByEngineeringMaterialIds(mapped.map((m) => m.id));
    const totvsAvgByEngId = new Map<string, number>();
    for (const cm of constructionMaterials) {
      const n = cm.totvsAvgPaidUnitPrice != null ? Number(cm.totvsAvgPaidUnitPrice) : NaN;
      if (!Number.isFinite(n) || n <= 0) continue;
      const eng = engByCode.get(`CM-${cm.id}`);
      if (eng) totvsAvgByEngId.set(eng.id, n);
    }
    for (const m of mapped) {
      m.avgPaidUnitPrice = avgByEng.get(m.id) ?? totvsAvgByEngId.get(m.id) ?? null;
    }

    mapped.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return mapped;
  }

  /**
   * Gera número único para requisição (formato: REQ-YYYY-NNN).
   * Deve ser chamado dentro de uma transação que já obteve o advisory lock.
   */
  private async generateRequestNumber(tx: Prisma.TransactionClient): Promise<string> {
    const year = new Date().getFullYear();
    const lastRequest = await tx.materialRequest.findFirst({
      where: {
        requestNumber: {
          startsWith: `REQ-${year}-`
        }
      },
      orderBy: {
        requestNumber: 'desc'
      }
    });

    let sequence = 1;
    if (lastRequest) {
      const lastSequence = parseInt(lastRequest.requestNumber.split('-')[2], 10);
      sequence = (Number.isFinite(lastSequence) ? lastSequence : 0) + 1;
    }

    return `REQ-${year}-${sequence.toString().padStart(3, '0')}`;
  }

  /**
   * Cria uma nova requisição de material
   */
  async createMaterialRequest(data: CreateMaterialRequestData) {
    data.costCenterId = await remapExactUnbCostCenterIdToConsorcio(data.costCenterId);

    // Validar centro de custo
    const costCenter = await prisma.costCenter.findUnique({
      where: { id: data.costCenterId }
    });

    if (!costCenter || !costCenter.isActive) {
      throw new Error('Centro de custo não encontrado ou inativo');
    }

    // Validar projeto se informado (apenas se for um ID válido de projeto - CUID)
    if (data.projectId) {
      const isProjectId = data.projectId.length === 25 && data.projectId.startsWith('c');

      if (isProjectId) {
        const project = await prisma.project.findUnique({
          where: { id: data.projectId }
        });

        if (project && project.isActive) {
          // Verificar se o projeto pertence ao centro de custo
          if (project.costCenterId !== data.costCenterId) {
            throw new Error('O projeto não pertence ao centro de custo informado');
          }
        }
      }
    }

    // Validar materiais
    if (!data.items || data.items.length === 0) {
      throw new Error('É necessário informar pelo menos um item');
    }

    // Validar quantidades (usar Number.isFinite — evita strings inválidas passarem na checagem antiga)
    for (const item of data.items) {
      if (!item.materialId) {
        throw new Error('ID do material é obrigatório para todos os itens');
      }
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('Quantidade deve ser maior que zero para todos os itens');
      }
    }

    // Buscar preços dos materiais
    const materials = await prisma.engineeringMaterial.findMany({
      where: {
        id: {
          in: data.items.map(item => item.materialId)
        },
        isActive: true
      }
    });

    if (materials.length !== data.items.length) {
      throw new Error('Um ou mais materiais não foram encontrados ou estão inativos');
    }

    const materialMap = new Map(materials.map(m => [m.id, m]));

    // projectId só pode ser usado se for ID válido de projeto (CUID) - senão viola FK
    const projectId =
      data.projectId && data.projectId.length === 25 && data.projectId.startsWith('c')
        ? data.projectId
        : undefined;

    const { serviceOrderId, serviceOrder } = await resolveRmServiceOrderFields({
      costCenterId: data.costCenterId,
      serviceOrderId: data.serviceOrderId,
      serviceOrder: data.serviceOrder,
      projectId: data.projectId
    });

    if (!serviceOrderId) {
      throw new Error('Ordem de serviço é obrigatória. Selecione uma OS cadastrada no centro de custo.');
    }

    await this.assertCreateMaterialRequestFields(data);

    const obra = (data.obra || '').trim() || null;
    const demandSheet = (data.demandSheet || '').trim() || null;
    const demandSheetFiles = normalizeDemandSheetAttachments(data);

    const avgPaidByMaterial = await this.avgPaidByEngineeringMaterialIds(
      data.items.map((i) => i.materialId)
    );

    // Serializa geração de requestNumber + create (evita race em UNIQUE)
    const request = await prisma.$transaction(
      async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(${MATERIAL_REQUEST_NUMBER_ADVISORY_LOCK})`,
      );
      const requestNumber = await this.generateRequestNumber(tx);

      return tx.materialRequest.create({
        data: {
          requestNumber,
          requestedBy: data.requestedBy,
          costCenterId: data.costCenterId,
          projectId,
          serviceOrderId,
          serviceOrder,
          obra,
          description: data.description?.trim() || null,
          demandSheet,
          ...demandSheetAttachmentFields(demandSheetFiles),
          priority: data.priority || 'MEDIUM',
          status: 'PENDING',
          items: {
            create: data.items.map(item => {
              const material = materialMap.get(item.materialId);
              const qty = Number(item.quantity);
              const safeUnit = this.resolveItemUnitPrice(
                item.unitPrice,
                avgPaidByMaterial.get(item.materialId),
                material?.medianPrice
              );
              const totalPrice = safeUnit * qty;
              const safeTotal = Number.isFinite(totalPrice) ? Math.round(totalPrice * 100) / 100 : 0;

              return {
                materialId: item.materialId,
                quantity: qty,
                unit: material?.unit || 'UN',
                unitPrice: safeUnit,
                totalPrice: safeTotal,
                notes: (item.notes || '').trim(),
                bankDetails: (item.bankDetails || '').trim() || null,
                attachmentUrl: item.attachmentUrl ?? null,
                attachmentName: item.attachmentName ?? null,
                status: 'PENDING'
              };
            })
          }
        },
        include: {
          requester: {
            select: {
              id: true,
              name: true,
              email: true
            }
          },
          costCenter: true,
          project: true,
          items: {
            include: {
              material: true
            }
          }
        }
      }).then(async (created) => {
        await persistDemandSheetAttachmentsJson(tx, created.id, demandSheetFiles);
        return created;
      });
    },
      MATERIAL_REQUEST_CREATE_TX_OPTIONS,
    );

    const approverIds = await getRmApprovalNotifyUserIds(request.costCenterId);
    void notifyNewPendingApprovalWhatsApp(
      approverIds,
      `Requisição de materiais ${shortSeqNumber(request.requestNumber)} · Solicitante: ${request.requester?.name ?? 'Colaborador'} · Contrato: ${request.costCenter?.name?.trim() || request.costCenter?.code || '—'}`
    );

    return request;
  }

  /**
   * Lista requisições com filtros
   */
  async listMaterialRequests(filters: {
    status?: string;
    approvedBy?: string;
    costCenterId?: string;
    costCenterIds?: string[];
    /** Inclui CCs com rótulo UNB além dos ids do escopo (gestor UNB no deploy). */
    alsoMatchUnbLabeledCostCenters?: boolean;
    projectId?: string;
    requestedBy?: string;
    priority?: string;
    page?: number;
    limit?: number;
    /** false = listagem leve sem linhas de item (detalhe via getById). */
    includeItems?: boolean;
  }) {
    const page = Math.max(1, filters.page || 1);
    const rawLimit = filters.limit ?? 20;
    const limit = Math.min(Math.max(rawLimit, 1), 500);
    const skip = (page - 1) * limit;
    const includeItems = filters.includeItems !== false;

    const where: any = {};

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.approvedBy) {
      where.approvedBy = filters.approvedBy;
    }

    if (filters.costCenterId) {
      where.costCenterId = filters.costCenterId;
    } else if (filters.alsoMatchUnbLabeledCostCenters) {
      const unbMatch = { costCenter: unbCostCenterLabelPrismaWhere };
      if (filters.costCenterIds?.length) {
        where.OR = [{ costCenterId: { in: filters.costCenterIds } }, unbMatch];
      } else {
        Object.assign(where, unbMatch);
      }
    } else if (filters.costCenterIds?.length) {
      where.costCenterId = { in: filters.costCenterIds };
    }

    if (filters.projectId) {
      where.projectId = filters.projectId;
    }

    if (filters.requestedBy) {
      where.requestedBy = filters.requestedBy;
    }

    if (filters.priority) {
      where.priority = filters.priority;
    }

    const baseInclude = {
      requester: {
        select: {
          id: true,
          name: true,
          email: true
        }
      },
      approver: {
        select: {
          id: true,
          name: true,
          email: true
        }
      },
      rejecter: {
        select: {
          id: true,
          name: true
        }
      },
      costCenter: {
        select: { id: true, code: true, name: true, state: true, polo: true }
      },
      project: {
        select: { id: true, name: true, code: true }
      },
      service_orders: {
        select: {
          id: true,
          numero: true,
          ano: true,
          pleitos: {
            where: { updatedContractId: { not: null } },
            orderBy: { updatedAt: 'desc' },
            take: 3,
            select: {
              divSe: true,
              folderNumber: true,
              reportsBilling: true,
              updatedContract: {
                select: { id: true, name: true, number: true }
              }
            }
          }
        }
      },
      purchaseOrders: {
        select: {
          id: true,
          status: true,
          orderNumber: true,
          updatedAt: true,
          createdAt: true,
          paymentType: true,
          paymentCondition: true,
          paymentBoletoUrl: true,
          boletoAttachmentUrl: true,
          paymentBoletoInstallments: true,
          paymentBoletoPhaseReleased: true,
          totvsIdMov: true,
          totvsFluxoDireto: true,
          items: { select: { materialRequestItemId: true } }
        },
        orderBy: { createdAt: 'asc' as const }
      }
    } as const;

    const [requests, total] = await Promise.all([
      prisma.materialRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: {
          requestedAt: 'desc'
        },
        include: includeItems
          ? {
              ...baseInclude,
              items: {
                select: {
                  id: true,
                  quantity: true,
                  unit: true,
                  unitPrice: true,
                  totalPrice: true,
                  notes: true,
                  attachmentUrl: true,
                  attachmentName: true,
                  status: true,
                  materialId: true,
                  material: {
                    select: {
                      id: true,
                      name: true,
                      description: true,
                      unit: true,
                      sinapiCode: true,
                      category: { select: { code: true, name: true } }
                    }
                  }
                }
              }
            }
          : {
              ...baseInclude,
              items: {
                select: {
                  id: true,
                  status: true,
                  material: {
                    select: {
                      sinapiCode: true,
                      name: true,
                      description: true,
                      category: { select: { code: true, name: true } }
                    }
                  }
                }
              },
              _count: { select: { items: true } }
            }
      }),
      prisma.materialRequest.count({ where })
    ]);

    const withPos = await withEnrichedMaterialRequestsPurchaseOrders(requests);
    const enrichedRequests = await withRmItemProductKinds(withPos);

    return {
      requests: enrichedRequests,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * Obtém uma requisição por ID
   */
  async getMaterialRequestById(id: string) {
    const request = await prisma.materialRequest.findUnique({
      where: { id },
      include: {
        requester: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        approver: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        rejecter: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        costCenter: true,
        project: true,
        items: {
          include: {
            material: {
              include: {
                category: true
              }
            }
          }
        },
        purchaseOrders: {
          select: {
            id: true,
            status: true,
            orderNumber: true,
            updatedAt: true,
            createdAt: true,
            paymentType: true,
            paymentCondition: true,
            paymentBoletoUrl: true,
            boletoAttachmentUrl: true,
            paymentBoletoInstallments: true,
            paymentBoletoPhaseReleased: true,
            totvsIdMov: true,
            totvsFluxoDireto: true,
            items: { select: { materialRequestItemId: true } }
          },
          orderBy: { createdAt: 'asc' }
        }
      }
    });
    const enriched = await withEnrichedMaterialRequestPurchaseOrders(request);
    if (!enriched) return enriched;

    // Client Prisma desatualizado pode omitir a coluna JSON — carrega via SQL.
    const currentList = (enriched as { demandSheetAttachments?: unknown }).demandSheetAttachments;
    if (!Array.isArray(currentList) || currentList.length === 0) {
      try {
        const rows = await prisma.$queryRawUnsafe<Array<{ demandSheetAttachments: unknown }>>(
          `SELECT "demandSheetAttachments" FROM "material_requests" WHERE "id" = $1 LIMIT 1`,
          id
        );
        const files = parseDemandSheetAttachments(rows[0]?.demandSheetAttachments);
        if (files.length > 0) {
          const [withKinds] = await withRmItemProductKinds([
            {
              ...enriched,
              demandSheetAttachments: files,
              demandSheetAttachmentUrl:
                (enriched as { demandSheetAttachmentUrl?: string | null }).demandSheetAttachmentUrl ??
                files[0].url,
              demandSheetAttachmentName:
                (enriched as { demandSheetAttachmentName?: string | null }).demandSheetAttachmentName ??
                files[0].name,
            },
          ]);
          return this.comObservacaoSolicitante(id, await this.attachAvgPaidToMaterialRequestItems(withKinds));
        }
      } catch {
        // ignora se a coluna ainda não existir
      }
    }

    const [withKinds] = await withRmItemProductKinds([enriched]);
    return this.comObservacaoSolicitante(id, await this.attachAvgPaidToMaterialRequestItems(withKinds));
  }

  /** Observação da engenharia no pedido da FD (coluna lida por SQL: o client Prisma pode estar desatualizado). */
  private async comObservacaoSolicitante<T>(id: string, request: T): Promise<T> {
    if (!request) return request;
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ observacaoSolicitante: string | null }>>(
        `SELECT "observacaoSolicitante" FROM "material_requests" WHERE "id" = $1 LIMIT 1`,
        id
      );
      return { ...request, observacaoSolicitante: rows[0]?.observacaoSolicitante ?? null };
    } catch {
      return request; // coluna ainda não criada
    }
  }

  /** Anexa média paga (últimas 10 OCs) em cada item — só referência (mapa/modais), não afeta OC. */
  private async attachAvgPaidToMaterialRequestItems<T extends { items?: Array<{ materialId?: string; material?: { id?: string } | null }> | null }>(
    request: T | null
  ): Promise<T | null> {
    if (!request?.items?.length) return request;

    const engIds = request.items
      .map((it) => it.materialId || it.material?.id || '')
      .filter(Boolean);
    const avgByEng = await this.avgPaidByEngineeringMaterialIds(engIds);

    const items = request.items.map((it) => {
      const materialId = it.materialId || it.material?.id || '';
      const avgPaidUnitPrice = materialId ? avgByEng.get(materialId) ?? null : null;
      return {
        ...it,
        avgPaidUnitPrice,
        material: it.material
          ? { ...it.material, avgPaidUnitPrice }
          : it.material,
      };
    });

    return { ...request, items };
  }

  /**
   * Atualiza status da requisição
   */
  async updateMaterialRequestStatus(
    id: string,
    data: UpdateMaterialRequestStatusData,
    userId: string,
    isAdmin = false
  ) {
    const existing = await prisma.materialRequest.findUnique({ where: { id } });
    if (!existing) {
      throw new Error('Requisição não encontrada');
    }

    // Fase "REJECTED" foi removida do fluxo: tratar como CANCELLED por compatibilidade.
    const nextStatus = (data.status === 'REJECTED' ? 'CANCELLED' : data.status) as UpdateMaterialRequestStatusData['status'];

    const correctionNote = String(data.correctionNote ?? '').trim();

    if (data.status === 'IN_REVIEW') {
      if (existing.status !== 'PENDING' && existing.status !== 'APPROVED') {
        throw new Error(
          'Apenas requisições pendentes ou aprovadas (sem OC) podem ser enviadas para correção'
        );
      }
      if (!correctionNote) {
        throw new Error('Informe o que precisa ser alterado na correção');
      }
      if (correctionNote.length > 4000) {
        throw new Error('Observação muito longa (máx. 4000 caracteres)');
      }
      if (existing.status === 'APPROVED') {
        const ocCount = await prisma.purchaseOrder.count({
          where: {
            materialRequestId: id,
            status: { in: [...OC_STATUSES_COVERING_RM_ITEMS] },
          },
        });
        if (ocCount > 0) {
          return this.sendOpenItemsToQuantityCorrection(id, correctionNote, userId);
        }
      }
    }

    if (data.status === 'PENDING' && existing.status === 'IN_REVIEW') {
      if (existing.requestedBy !== userId && !isAdmin) {
        throw new Error('Apenas o solicitante ou o administrador pode reenviar a requisição após correção');
      }
    }

    if (nextStatus === 'APPROVED') {
      if (existing.status !== 'PENDING') {
        throw new Error('Aprove apenas requisições pendentes');
      }
    }

    if (nextStatus === 'CANCELLED') {
      if (existing.status !== 'CANCELLED') await assertRmSemOcAtiva(existing.id);
      const canCancelAsOwnerOrAdmin = existing.requestedBy === userId || isAdmin;
      if (canCancelAsOwnerOrAdmin) {
        if (existing.status === 'CANCELLED') {
          throw new Error('A requisição já está cancelada');
        }
        // Administrador cancela em qualquer fase (inclusive atendida); o solicitante, não.
        if (existing.status === 'FULFILLED' && !isAdmin) {
          throw new Error('Não é possível cancelar uma requisição já atendida ou cancelada');
        }
      } else if (existing.status !== 'PENDING' && existing.status !== 'IN_REVIEW') {
        throw new Error('Apenas requisições pendentes ou em correção podem ser canceladas pelo compras');
      }
    }

    const updateData: any = {
      status: nextStatus,
      updatedAt: new Date()
    };

    if (nextStatus === 'IN_REVIEW') {
      updateData.approvedBy = null;
      updateData.approvedAt = null;
      // Reutiliza rejectionReason como “motivo da correção” enquanto status = IN_REVIEW.
      updateData.rejectionReason = correctionNote;
    }

    if (nextStatus === 'PENDING' && existing.status === 'IN_REVIEW') {
      updateData.rejectionReason = null;
    }

    if (nextStatus === 'APPROVED' && data.approvedBy) {
      updateData.approvedBy = data.approvedBy;
      updateData.approvedAt = new Date();
      updateData.rejectionReason = null;
    }

    if (nextStatus === 'CANCELLED' && data.rejectedBy) {
      updateData.rejectedBy = data.rejectedBy;
      updateData.rejectedAt = new Date();
      updateData.rejectionReason =
        data.rejectionReason !== undefined ? data.rejectionReason : null;
    }

    // Se todos os itens foram atendidos, marcar como FULFILLED
    if (nextStatus === 'FULFILLED') {
      updateData.completedAt = new Date();
    }

    const updated = await prisma.materialRequest.update({
      // Compare-and-swap: só grava se o status continuar o mesmo lido/validado acima
      // (`existing.status`) — evita que duplo clique/decisão concorrente sobrescreva uma
      // mudança de status que já aconteceu nesse meio-tempo.
      where: { id, status: existing.status },
      data: updateData,
      include: {
        requester: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        costCenter: true,
        project: true,
        items: {
          include: {
            material: true
          }
        }
      }
    });

    if (nextStatus === 'IN_REVIEW' && correctionNote) {
      await prisma.materialRequestComment.create({
        data: {
          materialRequestId: id,
          userId,
          content: `Observação para correção: ${correctionNote}`,
        },
      });
    }

    if (nextStatus === 'APPROVED') {
      void notifyRequesterApprovedWhatsApp({
        requesterUserId: existing.requestedBy,
        approverUserId: userId,
        subjectLine: `Requisição de materiais ${updated.requestNumber}`,
      });
    }

    return updated;
  }

  /**
   * RM aprovada com OC em andamento: só os itens que voltaram ao mapa
   * vão para correção de quantidade. A RM e a OC não mudam de status.
   */
  async sendOpenItemsToQuantityCorrection(id: string, correctionNote: string, userId: string) {
    const covered = await prisma.purchaseOrderItem.findMany({
      where: {
        materialRequestItemId: { not: null },
        purchaseOrder: {
          materialRequestId: id,
          status: { in: [...OC_STATUSES_COVERING_RM_ITEMS] },
        },
      },
      select: { materialRequestItemId: true },
    });
    const coveredIds = covered
      .map((row) => row.materialRequestItemId)
      .filter((itemId): itemId is string => Boolean(itemId));

    const openItems = await prisma.materialRequestItem.findMany({
      where: {
        materialRequestId: id,
        status: { notIn: ['CANCELLED', 'IN_REVIEW'] },
        ...(coveredIds.length ? { id: { notIn: coveredIds } } : {}),
      },
      select: { id: true },
    });
    if (openItems.length === 0) {
      throw new Error(
        'Não é possível enviar para correção: os itens desta RM ainda estão em ordem de compra'
      );
    }

    await prisma.materialRequestItem.updateMany({
      where: { id: { in: openItems.map((item) => item.id) } },
      data: { status: 'IN_REVIEW' },
    });

    await prisma.materialRequestComment.create({
      data: {
        materialRequestId: id,
        userId,
        content: `Correção de quantidade só dos itens fora da OC: ${correctionNote}`,
      },
    });

    return this.getMaterialRequestById(id);
  }

  /**
   * Solicitante ajusta a quantidade de um item em correção e devolve ao mapa.
   */
  async correctOpenItemQuantity(
    requestId: string,
    itemId: string,
    quantity: number,
    userId: string,
    isAdmin = false,
    opts?: { materialId?: string; materialLabel?: string }
  ) {
    const existing = await prisma.materialRequest.findUnique({
      where: { id: requestId },
      select: { id: true, requestedBy: true, status: true, requestNumber: true },
    });
    if (!existing) throw new Error('Requisição não encontrada');
    if (existing.requestedBy !== userId && !isAdmin) {
      throw new Error('Apenas o solicitante ou o administrador pode corrigir a quantidade');
    }

    const item = await prisma.materialRequestItem.findFirst({
      where: { id: itemId, materialRequestId: requestId },
    });
    if (!item) throw new Error('Item não encontrado');
    if (item.status !== 'IN_REVIEW') {
      throw new Error('Este item não está em correção de quantidade');
    }
    const jaEnviado = (await itensAguardandoAprovacao([requestId])).some((r) => r.materialRequestItemId === itemId);
    if (jaEnviado) {
      throw new Error('Não é possível corrigir: a correção deste item já está aguardando aprovação');
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Quantidade deve ser maior que zero');
    }

    // Troca de material (opcional) na correção do item.
    const novoMaterialId = String(opts?.materialId || '').trim();
    const trocaMaterial = !!novoMaterialId && novoMaterialId !== item.materialId;
    let novoMaterial: { id: string; unit: string; medianPrice: unknown } | null = null;
    if (trocaMaterial) {
      novoMaterial = await prisma.engineeringMaterial.findFirst({
        where: { id: novoMaterialId, isActive: true },
        select: { id: true, unit: true, medianPrice: true },
      });
      if (!novoMaterial) throw new Error('Material não encontrado ou inativo');
      const repetido = await prisma.materialRequestItem.count({
        where: { materialRequestId: requestId, materialId: novoMaterialId, id: { not: itemId }, status: { not: 'CANCELLED' } },
      });
      if (repetido > 0) throw new Error('Não é possível trocar: este material já está em outro item da RM');
    }

    let unitPrice = Number(item.unitPrice ?? 0);
    if (novoMaterial) {
      const avg = await this.avgPaidByEngineeringMaterialIds([novoMaterial.id]);
      unitPrice = this.resolveItemUnitPrice(null, avg.get(novoMaterial.id), novoMaterial.medianPrice);
    }
    const totalPrice = Number.isFinite(unitPrice) ? Math.round(unitPrice * qty * 100) / 100 : 0;
    const unidade = novoMaterial ? novoMaterial.unit || item.unit : item.unit;

    await prisma.materialRequestItem.update({
      where: { id: itemId },
      data: {
        ...(novoMaterial ? { materialId: novoMaterial.id, unit: unidade, unitPrice } : {}),
        quantity: qty,
        totalPrice,
        // Continua em correção (fora do mapa) até o aprovador aprovar a correção.
      },
    });
    await marcarItensAguardandoAprovacao(requestId, [itemId], userId);

    // Histórico da correção (quem, quando, o que mudou) e espelho nos itens pedidos da FD.
    const rotuloAntigo = await rotuloDoMaterial(item.materialId);
    const rotuloNovo = novoMaterial ? opts?.materialLabel?.trim() || (await rotuloDoMaterial(novoMaterial.id)) : '';
    const qtdAnterior = Number(item.quantity);
    const alteracoes: FdCorrecaoAlteracao[] = [];
    if (novoMaterial) alteracoes.push({ campo: 'material', de: rotuloAntigo, para: rotuloNovo });
    if (Math.abs(qtdAnterior - qty) > 1e-9 || unidade !== item.unit) {
      alteracoes.push({
        campo: 'quantidade',
        de: descreverQuantidade(qtdAnterior, item.unit),
        para: descreverQuantidade(qty, unidade),
      });
    }
    if (alteracoes.length > 0) {
      const autor = await nomeDoUsuario(userId);
      await registrarCorrecaoRm({
        materialRequestId: requestId,
        materialId: novoMaterial ? novoMaterial.id : item.materialId,
        previousMaterialId: item.materialId,
        userId,
        userName: autor,
        changes: alteracoes,
      });
      await espelharCorrecaoNaFd({
        materialRequestId: requestId,
        requestNumber: existing.requestNumber,
        por: autor,
        linhas: [
          {
            previousMaterialId: item.materialId,
            materialId: novoMaterial ? novoMaterial.id : item.materialId,
            ...(novoMaterial ? { materialLabel: rotuloNovo, unit: unidade } : {}),
            quantity: qty,
            previousQuantity: qtdAnterior,
            alteracoes,
          },
        ],
      });
    }

    await prisma.materialRequestComment.create({
      data: {
        materialRequestId: requestId,
        userId,
        content: novoMaterial
          ? `Material trocado de ${rotuloAntigo || 'material anterior'} para ${rotuloNovo || 'novo material'} (${qty} ${unidade}). Correção enviada para aprovação.`
          : `Quantidade corrigida para ${qty} ${item.unit}. Correção enviada para aprovação.`,
      },
    });

    return this.getMaterialRequestById(requestId);
  }

  /**
   * Solicitante ou administrador edita a RM em Correção RM (IN_REVIEW).
   * Opcionalmente reenvia para análise (PENDING).
   */
  async updateMaterialRequestInCorrection(
    id: string,
    userId: string,
    data: UpdateMaterialRequestCorrectionData,
    isAdmin = false
  ) {
    const existing = await prisma.materialRequest.findUnique({
      where: { id },
      include: { items: true }
    });

    if (!existing) {
      throw new Error('Requisição não encontrada');
    }
    if (existing.requestedBy !== userId && !isAdmin) {
      throw new Error('Apenas o solicitante ou o administrador pode editar esta requisição');
    }
    if (existing.status !== 'IN_REVIEW') {
      throw new Error('Só é possível editar requisições em Correção RM');
    }

    data.costCenterId = await remapExactUnbCostCenterIdToConsorcio(data.costCenterId);

    const costCenter = await prisma.costCenter.findUnique({
      where: { id: data.costCenterId }
    });
    if (!costCenter || !costCenter.isActive) {
      throw new Error('Centro de custo não encontrado ou inativo');
    }

    if (!data.items || data.items.length === 0) {
      throw new Error('É necessário informar pelo menos um item');
    }
    for (const item of data.items) {
      if (!item.materialId) {
        throw new Error('ID do material é obrigatório para todos os itens');
      }
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('Quantidade deve ser maior que zero para todos os itens');
      }
    }

    if (data.projectId) {
      const isProjectId = data.projectId.length === 25 && data.projectId.startsWith('c');
      if (isProjectId) {
        const project = await prisma.project.findUnique({
          where: { id: data.projectId }
        });
        if (project && project.isActive && project.costCenterId !== data.costCenterId) {
          throw new Error('O projeto não pertence ao centro de custo informado');
        }
      }
    }

    const materials = await prisma.engineeringMaterial.findMany({
      where: {
        id: { in: data.items.map((i) => i.materialId) },
        isActive: true
      }
    });
    if (materials.length !== data.items.length) {
      throw new Error('Um ou mais materiais não foram encontrados ou estão inativos');
    }
    const materialMap = new Map(materials.map((m) => [m.id, m]));

    const projectId =
      data.projectId && data.projectId.length === 25 && data.projectId.startsWith('c')
        ? data.projectId
        : null;

    const { serviceOrderId, serviceOrder } = await resolveRmServiceOrderFields({
      costCenterId: data.costCenterId,
      serviceOrderId: data.serviceOrderId,
      serviceOrder: data.serviceOrder,
      projectId: data.projectId
    });

    if (!serviceOrderId) {
      throw new Error('Ordem de serviço é obrigatória. Selecione uma OS cadastrada no centro de custo.');
    }

    const obra = (data.obra || '').trim() || null;
    const demandSheetFiles = normalizeDemandSheetAttachments(data);

    const avgPaidByMaterial = await this.avgPaidByEngineeringMaterialIds(
      data.items.map((i) => i.materialId)
    );

    const itemCreates = data.items.map((item) => {
      const material = materialMap.get(item.materialId)!;
      const qty = Number(item.quantity);
      const safeUnit = this.resolveItemUnitPrice(
        item.unitPrice,
        avgPaidByMaterial.get(item.materialId),
        material.medianPrice
      );
      const totalPrice = safeUnit * qty;
      const safeTotal = Number.isFinite(totalPrice) ? Math.round(totalPrice * 100) / 100 : 0;
      return {
        materialId: item.materialId,
        quantity: qty,
        unit: material.unit || 'UN',
        unitPrice: safeUnit,
        totalPrice: safeTotal,
        notes: item.notes || null,
        bankDetails: (item.bankDetails || '').trim() || null,
        attachmentUrl: item.attachmentUrl ?? null,
        attachmentName: item.attachmentName ?? null,
        status: 'PENDING' as const
      };
    });

    const attachmentFiles =
      data.demandSheetAttachments !== undefined || data.demandSheetAttachmentUrl !== undefined
        ? demandSheetFiles
        : normalizeDemandSheetAttachments(existing);

    await prisma.materialRequest.update({
      where: { id },
      data: {
        costCenterId: data.costCenterId,
        projectId,
        serviceOrderId,
        serviceOrder,
        obra,
        description: data.description ?? null,
        demandSheet: data.demandSheet !== undefined ? (data.demandSheet || '').trim() || null : existing.demandSheet,
        ...demandSheetAttachmentFields(attachmentFiles),
        priority: data.priority || existing.priority,
        ...(data.submitForApproval
          ? { status: 'PENDING' as const, rejectionReason: null }
          : {}),
        updatedAt: new Date(),
        items: {
          deleteMany: {},
          create: itemCreates
        }
      }
    });

    await persistDemandSheetAttachmentsJson(prisma, id, attachmentFiles);

    await this.registrarCorrecaoDaRmInteira(existing, itemCreates, data.correcaoLinhas ?? [], userId);

    return await this.getMaterialRequestById(id);
  }

  /**
   * Correção da RM inteira (os itens são recriados): compara cada linha com o material original,
   * grava o histórico e espelha nos itens pedidos da FD. Linha nova (sem original) não pertence à FD.
   */
  private async registrarCorrecaoDaRmInteira(
    existing: {
      id: string;
      requestNumber: string;
      items: Array<{ materialId: string; quantity: unknown; unit: string; status: string }>;
    },
    novos: Array<{ materialId: string; quantity: number; unit: string }>,
    linhas: { originalMaterialId?: string; materialLabel?: string }[],
    userId: string
  ): Promise<void> {
    try {
      const antigos = existing.items.filter((i) => i.status !== 'CANCELLED');
      const usados = new Set<string>();
      const corrigidas: RmLinhaCorrigida[] = [];
      for (let i = 0; i < novos.length; i++) {
        const orig = String(linhas[i]?.originalMaterialId || '').trim();
        if (!orig) continue;
        const antigo = antigos.find((a) => a.materialId === orig);
        if (!antigo) continue;
        usados.add(orig);
        const novo = novos[i];
        const alteracoes: FdCorrecaoAlteracao[] = [];
        const trocou = novo.materialId !== orig;
        let rotuloNovo = '';
        if (trocou) {
          rotuloNovo = linhas[i]?.materialLabel?.trim() || (await rotuloDoMaterial(novo.materialId));
          alteracoes.push({ campo: 'material', de: await rotuloDoMaterial(orig), para: rotuloNovo });
        }
        const qtdAntiga = Number(antigo.quantity);
        if (Math.abs(qtdAntiga - novo.quantity) > 1e-9 || antigo.unit !== novo.unit) {
          alteracoes.push({
            campo: 'quantidade',
            de: descreverQuantidade(qtdAntiga, antigo.unit),
            para: descreverQuantidade(novo.quantity, novo.unit),
          });
        }
        if (alteracoes.length === 0) continue;
        corrigidas.push({
          previousMaterialId: orig,
          materialId: novo.materialId,
          ...(trocou ? { materialLabel: rotuloNovo, unit: novo.unit } : {}),
          quantity: novo.quantity,
          previousQuantity: qtdAntiga,
          alteracoes,
        });
      }
      // Linha removida na correção: o material sai do item da FD.
      for (const antigo of antigos) {
        if (usados.has(antigo.materialId)) continue;
        if (novos.some((n) => n.materialId === antigo.materialId)) continue;
        const rotulo = await rotuloDoMaterial(antigo.materialId);
        corrigidas.push({
          previousMaterialId: antigo.materialId,
          materialId: null,
          alteracoes: [
            { campo: 'cancelado', de: `${rotulo} · ${descreverQuantidade(Number(antigo.quantity), antigo.unit)}` },
          ],
        });
      }
      if (corrigidas.length === 0) return;
      const autor = await nomeDoUsuario(userId);
      for (const c of corrigidas) {
        await registrarCorrecaoRm({
          materialRequestId: existing.id,
          materialId: c.materialId ?? c.previousMaterialId,
          previousMaterialId: c.previousMaterialId,
          userId,
          userName: autor,
          changes: c.alteracoes,
        });
      }
      await espelharCorrecaoNaFd({
        materialRequestId: existing.id,
        requestNumber: existing.requestNumber,
        por: autor,
        linhas: corrigidas,
      });
    } catch (err) {
      console.warn('[RM correção] Falha ao registrar a correção da RM:', err);
    }
  }

  /**
   * Cancela uma requisição (solicitante ou administrador).
   */
  async cancelMaterialRequest(id: string, userId: string, isAdmin = false) {
    const request = await prisma.materialRequest.findUnique({
      where: { id }
    });

    if (!request) {
      throw new Error('Requisição não encontrada');
    }

    if (request.requestedBy !== userId && !isAdmin) {
      throw new Error('Apenas o solicitante ou o administrador pode cancelar a requisição');
    }

    if (request.status === 'CANCELLED') {
      throw new Error('A requisição já está cancelada');
    }
    // Só antes da aprovação do gestor (Pendente) ou em correção — vale para todos, inclusive o administrador.
    if (request.status !== 'PENDING' && request.status !== 'IN_REVIEW') {
      throw new Error('Só é possível cancelar a RM antes da aprovação do gestor ou em correção.');
    }
    await assertRmSemOcAtiva(request.id);

    return await prisma.materialRequest.update({
      where: { id, status: request.status },
      data: {
        status: 'CANCELLED',
        updatedAt: new Date()
      },
      include: {
        requester: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        costCenter: true,
        project: true,
        items: {
          include: {
            material: true
          }
        }
      }
    });
  }

  /**
   * Atualiza status de um item da requisição
   */
  async updateItemStatus(
    itemId: string,
    status: 'PENDING' | 'APPROVED' | 'PURCHASED' | 'DELIVERED' | 'CANCELLED',
    fulfilledQuantity?: number
  ) {
    const updateData: any = {
      status,
      updatedAt: new Date()
    };

    if (fulfilledQuantity !== undefined) {
      updateData.fulfilledQuantity = fulfilledQuantity;
    }

    const item = await prisma.materialRequestItem.update({
      where: { id: itemId },
      data: updateData,
      include: {
        materialRequest: true,
        material: true
      }
    });

    // Verificar se todos os itens foram atendidos
    const request = await prisma.materialRequest.findUnique({
      where: { id: item.materialRequestId },
      include: {
        items: true
      }
    });

    if (request) {
      const allFulfilled = request.items.every(i => 
        i.status === 'DELIVERED' || i.status === 'CANCELLED'
      );
      const someFulfilled = request.items.some(i => 
        i.status === 'DELIVERED' || i.status === 'PURCHASED'
      );

      if (allFulfilled && request.status !== 'FULFILLED') {
        await prisma.materialRequest.update({
          where: { id: request.id },
          data: {
            status: 'FULFILLED',
            completedAt: new Date()
          }
        });
      } else if (someFulfilled && request.status === 'APPROVED') {
        await prisma.materialRequest.update({
          where: { id: request.id },
          data: {
            status: 'PARTIALLY_FULFILLED'
          }
        });
      }
    }

    return item;
  }

  /**
   * Cancela um item da RM que ainda não está em OC ativa.
   * Solicitante, administrador ou aprovador de RM do contrato.
   */
  async cancelMaterialRequestItem(
    requestId: string,
    itemId: string,
    userId: string,
    isAdmin = false
  ) {
    const item = await prisma.materialRequestItem.findFirst({
      where: { id: itemId, materialRequestId: requestId },
      include: {
        materialRequest: true,
        material: { select: { name: true, description: true, sinapiCode: true } },
      },
    });

    if (!item) {
      throw new Error('Item não encontrado');
    }

    const rm = item.materialRequest;
    if (rm.status === 'FULFILLED' || rm.status === 'CANCELLED') {
      throw new Error('Não é possível cancelar itens de uma requisição já atendida ou cancelada');
    }

    if (item.status === 'CANCELLED') {
      throw new Error('Este item já está cancelado');
    }

    if (item.status === 'DELIVERED' || item.status === 'PURCHASED') {
      throw new Error('Não é possível cancelar um item já comprado ou entregue');
    }

    const activeOcRows = await prisma.purchaseOrderItem.findMany({
      where: {
        materialRequestItemId: itemId,
        purchaseOrder: {
          materialRequestId: requestId,
        },
      },
      select: {
        purchaseOrder: { select: { status: true } },
      },
    });
    const inActiveOc = activeOcRows.some((row) =>
      isOcStatusCoveringRmItems(row.purchaseOrder.status)
    );
    if (inActiveOc) {
      throw new Error('Não é possível cancelar um item que já está em ordem de compra ativa');
    }

    const isRequester = rm.requestedBy === userId;
    if (!isAdmin && !isRequester) {
      await assertUserCanApproveMaterialRequestForCostCenter(
        userId,
        isAdmin,
        rm.costCenterId
      );
    }

    await this.updateItemStatus(itemId, 'CANCELLED');
    await prisma.materialRequestItem.update({
      where: { id: itemId },
      data: {
        procurementNote: {
          kind: 'CANCELLED',
          ocNumber: null,
          byId: userId,
          byName: (await nomeDoUsuario(userId)) || null,
          at: new Date().toISOString(),
          reason: null,
        },
      },
    });

    const materialLabel =
      item.material.description?.trim() ||
      item.material.name?.trim() ||
      item.material.sinapiCode?.trim() ||
      'Material';

    // Histórico e FD: o material sai do item da FD (item sem material volta a ficar livre).
    {
      const autor = await nomeDoUsuario(userId);
      const rotulo = (await rotuloDoMaterial(item.materialId)) || materialLabel;
      const alteracoes: FdCorrecaoAlteracao[] = [
        { campo: 'cancelado', de: `${rotulo} · ${descreverQuantidade(Number(item.quantity), item.unit)}` },
      ];
      await registrarCorrecaoRm({
        materialRequestId: requestId,
        materialId: item.materialId,
        previousMaterialId: item.materialId,
        userId,
        userName: autor,
        changes: alteracoes,
      });
      await espelharCorrecaoNaFd({
        materialRequestId: requestId,
        requestNumber: rm.requestNumber,
        por: autor,
        linhas: [{ previousMaterialId: item.materialId, materialId: null, alteracoes }],
      });
    }

    await prisma.materialRequestComment.create({
      data: {
        materialRequestId: requestId,
        userId,
        content: `Item cancelado: ${materialLabel}`,
      },
    });

    return this.getMaterialRequestById(requestId);
  }

  /** ADM ou solicitante: substitui a lista de anexos da ficha de demanda da RM. */
  async adminReplaceDemandSheetAttachments(
    id: string,
    attachments: DemandSheetAttachment[]
  ) {
    const existing = await prisma.materialRequest.findUnique({ where: { id } });
    if (!existing) throw new Error('Requisição não encontrada');

    const files = attachments
      .map((file) => ({
        url: String(file?.url || '').trim(),
        name: String(file?.name || '').trim() || 'Arquivo anexado',
      }))
      .filter((file) => file.url.length > 0);

    await prisma.materialRequest.update({
      where: { id },
      data: {
        ...demandSheetAttachmentFields(files),
        updatedAt: new Date(),
      },
    });

    await persistDemandSheetAttachmentsJson(prisma, id, files);

    const updated = await this.getMaterialRequestById(id);
    if (!updated) return updated;
    return {
      ...updated,
      ...demandSheetAttachmentFields(files),
      demandSheetAttachments: files,
    };
  }

  /** Administrador: troca ou remove o anexo de um item da RM. */
  async adminReplaceItemAttachment(
    requestId: string,
    itemId: string,
    attachment: { url: string | null; name: string | null }
  ) {
    const item = await prisma.materialRequestItem.findFirst({
      where: { id: itemId, materialRequestId: requestId },
    });
    if (!item) throw new Error('Item da requisição não encontrado');

    const url = attachment.url ? String(attachment.url).trim().slice(0, 2000) : null;
    const name = url
      ? String(attachment.name || '').trim().slice(0, 500) || 'Arquivo anexado'
      : null;

    await prisma.materialRequestItem.update({
      where: { id: itemId },
      data: {
        attachmentUrl: url,
        attachmentName: name,
        updatedAt: new Date(),
      },
    });

    return await this.getMaterialRequestById(requestId);
  }

  async listComments(materialRequestId: string) {
    const db = prisma as typeof prisma & {
      auditLog?: {
        findMany: (args: unknown) => Promise<any[]>;
      };
    };

    const existing = await prisma.materialRequest.findUnique({
      where: { id: materialRequestId },
      select: {
        id: true,
        requestNumber: true,
        createdAt: true,
        requestedAt: true,
        status: true,
        approvedAt: true,
        rejectedAt: true,
        rejectionReason: true,
        requester: { select: { id: true, name: true, profilePhotoUrl: true } },
        approver: { select: { id: true, name: true, profilePhotoUrl: true } },
        rejecter: { select: { id: true, name: true, profilePhotoUrl: true } },
        purchaseOrders: {
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            creator: { select: { id: true, name: true, profilePhotoUrl: true } },
            comprasApprovedAt: true,
            comprasApprover: { select: { id: true, name: true, profilePhotoUrl: true } },
            gestorApprovedAt: true,
            gestorApprover: { select: { id: true, name: true, profilePhotoUrl: true } },
            approvedAt: true,
            approver: { select: { id: true, name: true, profilePhotoUrl: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!existing) throw new Error('Requisição não encontrada');

    type Author = { id: string; name: string; profilePhotoUrl?: string | null };
    type FeedItem = {
      id: string;
      kind: 'comment' | 'system';
      content: string;
      createdAt: string;
      author: Author | null;
    };

    const feed: FeedItem[] = [];

    const pushSystem = (
      id: string,
      at: Date | string | null | undefined,
      text: string,
      author?: Author | null
    ) => {
      if (!at || !text.trim()) return;
      const createdAt = typeof at === 'string' ? at : at.toISOString();
      feed.push({
        id,
        kind: 'system',
        content: text.trim(),
        createdAt,
        author: author ?? null,
      });
    };

    const shortOcNumber = (orderNumber?: string | null) => {
      const trimmed = String(orderNumber ?? '').trim();
      if (!trimmed) return '';
      const match = trimmed.match(/(\d+)$/);
      if (match) return String(parseInt(match[1], 10));
      return trimmed;
    };

    if (existing.requester) {
      pushSystem(
        `sys-created-${existing.id}`,
        existing.requestedAt || existing.createdAt,
        `${existing.requester.name} criou a requisição de material`,
        existing.requester
      );
    }

    if (existing.approvedAt && existing.approver) {
      pushSystem(
        `sys-approved-${existing.id}`,
        existing.approvedAt,
        `${existing.approver.name} aprovou a requisição de material`,
        existing.approver
      );
    }

    if (existing.rejectedAt && existing.rejecter) {
      const reason = existing.rejectionReason?.trim();
      pushSystem(
        `sys-rejected-${existing.id}`,
        existing.rejectedAt,
        reason
          ? `${existing.rejecter.name} cancelou a requisição de material: ${reason}`
          : `${existing.rejecter.name} cancelou a requisição de material`,
        existing.rejecter
      );
    }

    for (const oc of existing.purchaseOrders || []) {
      const ocLabel = shortOcNumber(oc.orderNumber) || oc.id.slice(0, 8);
      if (oc.creator) {
        pushSystem(
          `sys-oc-created-${oc.id}`,
          oc.createdAt,
          `${oc.creator.name} criou a OC ${ocLabel}`,
          oc.creator
        );
      }
      if (oc.comprasApprovedAt && oc.comprasApprover) {
        pushSystem(
          `sys-oc-compras-${oc.id}`,
          oc.comprasApprovedAt,
          `${oc.comprasApprover.name} aprovou no compras a OC ${ocLabel}`,
          oc.comprasApprover
        );
      }
      if (oc.gestorApprovedAt && oc.gestorApprover) {
        pushSystem(
          `sys-oc-gestor-${oc.id}`,
          oc.gestorApprovedAt,
          `${oc.gestorApprover.name} aprovou como gestor a OC ${ocLabel}`,
          oc.gestorApprover
        );
      }
      if (oc.approvedAt && oc.approver) {
        pushSystem(
          `sys-oc-diretoria-${oc.id}`,
          oc.approvedAt,
          `${oc.approver.name} aprovou como diretoria a OC ${ocLabel}`,
          oc.approver
        );
      }
    }

    if (db.auditLog?.findMany) {
      try {
        const audits = await db.auditLog.findMany({
          where: {
            entity: 'MaterialRequest',
            entityId: materialRequestId,
            action: { in: ['REJECT', 'DELETE'] },
          },
          orderBy: { createdAt: 'asc' },
          take: 50,
        });
        const userIds = Array.from(
          new Set(audits.map((a: any) => a.userId).filter(Boolean))
        ) as string[];
        const users =
          userIds.length > 0
            ? await prisma.user.findMany({
                where: { id: { in: userIds } },
                select: { id: true, name: true, profilePhotoUrl: true },
              })
            : [];
        const userById = new Map(users.map((u) => [u.id, u]));
        for (const a of audits) {
          // Já cobrimos cancelamento via rejectedAt/rejecter
          if (a.action === 'REJECT' && existing.rejectedAt && existing.rejecter) continue;
          const summary = String(a.summary || '').trim();
          if (!summary) continue;
          const author = a.userId ? userById.get(a.userId) || null : null;
          const who = author?.name ? `${author.name} ` : '';
          const rest = summary.charAt(0).toLowerCase() + summary.slice(1);
          pushSystem(
            `sys-audit-${a.id}`,
            a.createdAt,
            `${who}${rest}`.replace(/\s+/g, ' ').trim(),
            author
          );
        }
      } catch (err) {
        console.warn('[MaterialRequest] falha ao carregar auditoria no feed:', err);
      }
    }

    const rows = await prisma.materialRequestComment.findMany({
      where: { materialRequestId },
      orderBy: { createdAt: 'asc' },
      include: {
        author: { select: { id: true, name: true, profilePhotoUrl: true } },
      },
    });
    for (const c of rows) {
      feed.push({
        id: c.id,
        kind: 'comment',
        content: c.content,
        createdAt: c.createdAt.toISOString(),
        author: {
          id: c.author.id,
          name: c.author.name,
          profilePhotoUrl: c.author.profilePhotoUrl,
        },
      });
    }

    feed.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return feed;
  }

  async createComment(materialRequestId: string, userId: string, content: string) {
    const text = content.trim();
    if (!text) throw new Error('Escreva um comentário');
    if (text.length > 4000) throw new Error('Comentário muito longo (máx. 4000 caracteres)');

    const existing = await prisma.materialRequest.findUnique({
      where: { id: materialRequestId },
      select: { id: true },
    });
    if (!existing) throw new Error('Requisição não encontrada');

    const comment = await prisma.materialRequestComment.create({
      data: {
        materialRequestId,
        userId,
        content: text,
      },
      include: {
        author: { select: { id: true, name: true, profilePhotoUrl: true } },
      },
    });

    return {
      id: comment.id,
      kind: 'comment' as const,
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
      author: {
        id: comment.author.id,
        name: comment.author.name,
        profilePhotoUrl: comment.author.profilePhotoUrl,
      },
    };
  }

  async deleteComment(commentId: string, userId: string, isAdmin: boolean) {
    const comment = await prisma.materialRequestComment.findUnique({
      where: { id: commentId },
      select: { id: true, userId: true },
    });
    if (!comment) throw new Error('Comentário não encontrado');
    if (!isAdmin && comment.userId !== userId) {
      throw new Error('Sem permissão para excluir este comentário');
    }
    await prisma.materialRequestComment.delete({ where: { id: commentId } });
  }
}
