import { cotacaoEmpreitaPreenchida as cotacaoEmpreitaPreenchida_ } from '../lib/cotacaoEmpreita';
import { Response } from 'express';
import { z } from 'zod';
import {
  DemandSheetApprovalStatus,
  DemandSheetPurchaseStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { idMovsValidadosComprasG4 } from '../lib/fluigG4Validacao';
import { fasesFluigDasOcs, type FluigOcFase } from '../lib/fluigOcFase';
import { createError } from '../middleware/errorHandler';
import { isConcurrentUpdateConflict, CONCURRENT_UPDATE_CONFLICT_MESSAGE } from '../lib/prismaConflict';
import { AuthRequest } from '../middleware/auth';
import {
  assertUserCanApproveFd,
  getFdManagerApprovalVisibilityWhere,
} from '../lib/fdApprovalAccess';
import {
  assertLiberadoContractAccess,
  getLiberadoContractAccessForUser,
} from '../lib/contractAccess';
import { pathToModuleKey, PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import {
  importDemandSheets,
  type FdImportRow,
} from '../services/demandSheetImport';
import { savePersistentUpload } from '../lib/persistentUpload';
import { fixMulterOriginalName } from '../lib/fixUploadFileName';
import { OrcamentoService } from '../services/OrcamentoService';
import { MaterialRequestService } from '../services/MaterialRequestService';
import { itensAguardandoAprovacao, type FdCorrecaoRegistro } from '../lib/rmCorrecaoFd';
import {
  getFdApprovalNotifyUserIds,
  notifyApprovalDecisionWhatsApp,
  notifyFdWaitingSupplies,
  notifyNewPendingApprovalWhatsApp,
  notifyRequesterApprovedWhatsApp,
  notifyRequesterCancelledWhatsApp,
  resolveActorName,
} from '../lib/approvalWhatsAppNotify';
import {
  orcamentoPodeTrancar,
  orcamentoTrancado,
  statusDaSessao,
  STATUS_ORCAMENTO_TRANCADO,
} from '../lib/orcamentoTrava';

const fdModuleKey = pathToModuleKey('/ponto/aprovacao-fds');
const fdsAprovadasModuleKey = pathToModuleKey('/ponto/fds-aprovadas');
const orcamentoService = new OrcamentoService();

const ORCAMENTO_REF_KIND = 'orcamento-ref';
const ORCAMENTO_REF_NAME = '__orcamento_ref__';

function isOrcamentoRefAnexo(a: unknown): boolean {
  if (!a || typeof a !== 'object') return false;
  const row = a as { kind?: unknown; name?: unknown };
  return row.kind === ORCAMENTO_REF_KIND || row.name === ORCAMENTO_REF_NAME;
}

/** Normaliza código de OS/pasta para comparar ("48/2026 " ≡ "48/2026"). */
function normCodigoOs(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * OS (ordem de serviço) do orçamento que gerou a FD. Só OSs do contrato da FD entram na busca pelo código:
 * o mesmo código em outro contrato é outra OS.
 * - OS temporária: a OS temporária criada para o próprio orçamento (vínculo com ele ou com outra revisão).
 * - OS definitiva: a OS definitiva do contrato com o mesmo código (Div SE) e nº da pasta; senão, a OS
 *   vinculada ao orçamento (ou a outra revisão dele, ou com ele como aditivo/parcela).
 * Sem correspondência → undefined (a RM sai sem OS em vez de receber a OS errada).
 */
async function osDoOrcamentoDaFd(
  anexos: unknown,
  costCenterId: string | null | undefined,
  contratoId: string | null | undefined
): Promise<string | undefined> {
  const ref = extractOrcamentoRefFromAnexos(anexos);
  if (!ref || !costCenterId) return undefined;
  let idsFamilia = new Set<string>([ref.orcamentoId]);
  let osCodigo = '';
  let numeroPasta = '';
  let osTemporaria = false;
  try {
    const index = await orcamentoService.getIndex(ref.centroCustoId);
    const atual = index.orcamentos.find((o) => o.id === ref.orcamentoId);
    if (atual) {
      const familia = String(atual.familiaId || atual.id);
      idsFamilia = new Set(
        index.orcamentos.filter((o) => String(o.familiaId || o.id) === familia).map((o) => o.id).concat(ref.orcamentoId, familia)
      );
      osCodigo = normCodigoOs(atual.osCodigo);
      numeroPasta = normCodigoOs(atual.numeroPasta);
      osTemporaria = atual.osTemporaria === true;
    }
  } catch {
    /* sem índice: tenta só pelo vínculo com o próprio orçamento */
  }
  const pleitos = await prisma.pleito.findMany({
    where: { service_orders: { costCenterId } },
    orderBy: { createdAt: 'desc' },
    select: {
      serviceOrderId: true,
      linkedOrcamentoId: true,
      budgetAdditives: true,
      divSe: true,
      folderNumber: true,
      updatedContractId: true,
      osTemporaria: true,
    },
  });
  // Vínculo direto com o orçamento: o id do orçamento é único, então não mistura contratos.
  const vinculados = pleitos.filter((p) => {
    if (p.linkedOrcamentoId && idsFamilia.has(p.linkedOrcamentoId.trim())) return true;
    const aditivos = Array.isArray(p.budgetAdditives) ? (p.budgetAdditives as Array<{ orcamentoId?: unknown }>) : [];
    return aditivos.some((a) => idsFamilia.has(String(a?.orcamentoId ?? '').trim()));
  });
  if (osTemporaria) {
    const temp = vinculados.find((p) => p.osTemporaria) ?? vinculados[0];
    return temp?.serviceOrderId;
  }
  // Busca pelo código: só OSs definitivas do contrato da FD.
  const doContrato = contratoId
    ? pleitos.filter((p) => p.updatedContractId === contratoId && !p.osTemporaria)
    : [];
  const mesmoCodigo = osCodigo ? doContrato.filter((p) => normCodigoOs(p.divSe) === osCodigo) : [];
  const comPasta = numeroPasta ? mesmoCodigo.find((p) => normCodigoOs(p.folderNumber) === numeroPasta) : undefined;
  if (comPasta) return comPasta.serviceOrderId;
  const vinculado = vinculados.find((p) => !p.osTemporaria) ?? vinculados[0];
  if (vinculado) return vinculado.serviceOrderId;
  // Código sem pasta no orçamento: só aceita se houver uma única OS com esse código no contrato.
  const unicas = [...new Set(mesmoCodigo.map((p) => p.serviceOrderId))];
  return !numeroPasta && unicas.length === 1 ? unicas[0] : undefined;
}

/**
 * Cancelar a FD: qualquer pessoa com acesso à página (a rota de status já exige o módulo "FDs aprovadas").
 * Antes era só administrador ou gestor do contrato.
 */
async function podeCancelarFd(_userId: string, _isAdmin: boolean, _contratoId: string): Promise<boolean> {
  return true;
}

/**
 * Próximo código da FD de uma OS: FD-<OS e pasta>-NN, contado no mesmo contrato para a mesma OS e pasta
 * (a mesma OS em outro contrato começa no 01). FD antiga com o código sem número conta como a 01.
 */
async function proximoCodigoFd(contratoId: string, base: string): Promise<string> {
  const limpo = String(base || '').replace(/\s+/g, '').trim();
  const prefixo = `FD-${limpo}`;
  const rows = await prisma.demandSheetApproval.findMany({
    where: {
      contratoId,
      OR: [
        { codFichaDemanda: { equals: prefixo, mode: 'insensitive' } },
        { codFichaDemanda: { startsWith: `${prefixo}-`, mode: 'insensitive' } },
      ],
    },
    select: { codFichaDemanda: true },
  });
  const escapado = prefixo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escapado}-(\\d+)$`, 'i');
  let maior = 0;
  for (const r of rows) {
    const cod = String(r.codFichaDemanda || '').replace(/\s+/g, '').trim();
    if (cod.toLowerCase() === prefixo.toLowerCase()) {
      maior = Math.max(maior, 1);
      continue;
    }
    const m = cod.match(re);
    if (m) maior = Math.max(maior, Number(m[1]) || 0);
  }
  return `${prefixo}-${String(maior + 1).padStart(2, '0')}`;
}

function clampFichaDemandaPct(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Planilha da ficha de demanda anexada à FD (a gerada no lançamento pelo orçamento ou a anexada à mão).
 * Com mais de uma, a mais recente (última da lista). Mesma regra de `inferFdAnexoKind` no front.
 */
function arquivoDaFichaDemanda(anexos: unknown): { name: string; url: string } | null {
  const lista = Array.isArray(anexos) ? (anexos as Array<Record<string, unknown>>) : [];
  const ehFd = (a: Record<string, unknown>) => {
    const kind = String(a?.kind || '');
    if (kind === 'fd') return true;
    if (kind) return false;
    const n = String(a?.name || '').toUpperCase();
    if (/ORDEM\s*DE\s*COMPRA|ANEXO[_-]?OC|(?:^|[_-])OC(?:[_-]|\d)/.test(n)) return false;
    return /(?:^|[^A-Z])FD(?:[^A-Z]|$)|FICHA\s*DE\s*DEMANDA|ANEXO[_-]?FD/.test(n);
  };
  const achado = [...lista].reverse().find((a) => ehFd(a) && String(a?.url || '').trim());
  if (!achado) return null;
  return { name: String(achado.name || 'Ficha de demanda.xlsx'), url: String(achado.url).trim() };
}

function extractOrcamentoRefFromAnexos(
  anexos: unknown
): { centroCustoId: string; orcamentoId: string; fichaDemandaPct: number | null } | null {
  if (!Array.isArray(anexos)) return null;
  for (const a of anexos) {
    if (!isOrcamentoRefAnexo(a)) continue;
    const row = a as { centroCustoId?: unknown; orcamentoId?: unknown; fichaDemandaPct?: unknown };
    const centroCustoId = String(row.centroCustoId || '').trim();
    const orcamentoId = String(row.orcamentoId || '').trim();
    if (centroCustoId && orcamentoId) {
      return {
        centroCustoId,
        orcamentoId,
        fichaDemandaPct: clampFichaDemandaPct(row.fichaDemandaPct),
      };
    }
  }
  return null;
}

function anexosComFichaDemandaPct(anexos: unknown, pct: number): Prisma.InputJsonValue {
  const list = Array.isArray(anexos) ? anexos : [];
  let found = false;
  const next = list.map((a) => {
    if (!isOrcamentoRefAnexo(a) || !a || typeof a !== 'object') return a;
    found = true;
    return { ...(a as Record<string, unknown>), fichaDemandaPct: pct };
  });
  if (!found) return list as Prisma.InputJsonValue;
  return next as Prisma.InputJsonValue;
}

/** Grava no anexo-ref do orçamento o custo real calculado na aba Ficha de demanda (espelho para a lista). */
function anexosComCustoReal(anexos: unknown, custoReal: number): Prisma.InputJsonValue {
  const list = Array.isArray(anexos) ? anexos : [];
  return list.map((a) =>
    isOrcamentoRefAnexo(a) && a && typeof a === 'object'
      ? { ...(a as Record<string, unknown>), custoReal }
      : a
  ) as Prisma.InputJsonValue;
}

/** Custo real espelhado da aba Ficha de demanda (null quando a FD nunca foi aberta com custo). */
function custoRealEspelhado(anexos: unknown): number | null {
  if (!Array.isArray(anexos)) return null;
  for (const a of anexos) {
    if (!isOrcamentoRefAnexo(a)) continue;
    const n = Number((a as { custoReal?: unknown }).custoReal);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Custo estimado (40%) por insumo da FD (chave do insumo → valor), espelhado da aba Ficha de demanda. */
function custoEstimado40PorItemEspelhado(anexos: unknown): Record<string, number> | null {
  if (!Array.isArray(anexos)) return null;
  for (const a of anexos) {
    if (!isOrcamentoRefAnexo(a)) continue;
    const raw = (a as { custoEstimado40PorItem?: unknown }).custoEstimado40PorItem;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = n;
    }
    return out;
  }
  return null;
}

function anexosComCustoEstimado40PorItem(anexos: unknown, itens: Record<string, number>): Prisma.InputJsonValue {
  const list = Array.isArray(anexos) ? anexos : [];
  return list.map((a) =>
    isOrcamentoRefAnexo(a) && a && typeof a === 'object'
      ? { ...(a as Record<string, unknown>), custoEstimado40PorItem: itens }
      : a
  ) as Prisma.InputJsonValue;
}

function publicAnexos(anexos: unknown): unknown[] {
  if (!Array.isArray(anexos)) return [];
  return anexos.filter((a) => !isOrcamentoRefAnexo(a));
}

type FdItemPedido = {
  fdItemKey: string;
  fdItem: string;
  descricao: string;
  requestNumber: string;
  materialRequestId: string;
  requestedAt: string;
  requestedBy: string;
  /** Soma das quantidades dos materiais pedidos para o item nesta RM. */
  quantidade: number;
  /** Quantidade do item no orçamento/FD no momento do pedido. */
  quantidadeFd: number | null;
  /** Unidade do item na FD. */
  unidadeFd: string;
  /** Soma só dos materiais pedidos na unidade da FD (base do saldo). */
  quantidadeNaUnidadeFd: number;
  /** Materiais associados ao item neste pedido (1 item → N materiais), com o detalhamento do solicitante. */
  materiais: { materialId: string; materialLabel: string; quantity: number; unit: string; detalhamento?: string }[];
  /** Motivos de atenção para o gestor: '1:N' (vários materiais) e/ou 'unidade' (unidade diferente da FD). */
  alertas: string[];
  /** "Custo estimado (40%)" do item na FD no momento do pedido (coluna da aba Ficha de demanda). */
  custoEstimado40?: number | null;
  /** Histórico das correções feitas na RM para este item (quem, quando e o que mudou). */
  correcoes?: FdCorrecaoRegistro[];
  /**
   * Item reaberto pelo administrador/gestor do contrato (urgência: material não foi suficiente).
   * Este pedido deixa de travar o item; o engenheiro complementa em uma nova RM.
   */
  reaberto?: FdItemReabertura;
  /** Pedido feito depois de o item ser reaberto (complemento de um pedido anterior). */
  complemento?: FdItemReabertura;
};

type FdItemReabertura = { por: string; porNome: string; em: string; motivo: string };

function parseReabertura(raw: unknown): FdItemReabertura | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const motivo = String(o.motivo || '').trim();
  const em = String(o.em || '').trim();
  if (!motivo && !em) return undefined;
  return { por: String(o.por || ''), porNome: String(o.porNome || ''), em, motivo };
}


function parseItensPedidos(raw: unknown): FdItemPedido[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) => ({
      ...(r.custoEstimado40 != null && Number.isFinite(Number(r.custoEstimado40))
        ? { custoEstimado40: Number(r.custoEstimado40) }
        : {}),
      fdItemKey: String(r.fdItemKey || ''),
      fdItem: String(r.fdItem || ''),
      descricao: String(r.descricao || ''),
      requestNumber: String(r.requestNumber || ''),
      materialRequestId: String(r.materialRequestId || ''),
      requestedAt: String(r.requestedAt || ''),
      requestedBy: String(r.requestedBy || ''),
      quantidade: Number.isFinite(Number(r.quantidade)) ? Number(r.quantidade) : 0,
      quantidadeFd: Number.isFinite(Number(r.quantidadeFd)) && r.quantidadeFd != null ? Number(r.quantidadeFd) : null,
      unidadeFd: String(r.unidadeFd || ''),
      // Registros antigos não tinham este campo: a quantidade era na unidade da FD.
      quantidadeNaUnidadeFd: Number.isFinite(Number(r.quantidadeNaUnidadeFd))
        ? Number(r.quantidadeNaUnidadeFd)
        : Number.isFinite(Number(r.quantidade)) ? Number(r.quantidade) : 0,
      materiais: Array.isArray(r.materiais)
        ? (r.materiais as Record<string, unknown>[]).map((m) => ({
            materialId: String(m?.materialId || ''),
            materialLabel: String(m?.materialLabel || ''),
            quantity: Number(m?.quantity) || 0,
            unit: String(m?.unit || ''),
            ...(typeof m?.detalhamento === 'string' && m.detalhamento.trim()
              ? { detalhamento: m.detalhamento.trim() }
              : {}),
          }))
        : [],
      alertas: Array.isArray(r.alertas) ? (r.alertas as unknown[]).map(String) : [],
      ...(Array.isArray(r.correcoes) && r.correcoes.length > 0
        ? { correcoes: r.correcoes as FdCorrecaoRegistro[] }
        : {}),
      ...(parseReabertura(r.reaberto) ? { reaberto: parseReabertura(r.reaberto) } : {}),
      ...(parseReabertura(r.complemento) ? { complemento: parseReabertura(r.complemento) } : {}),
    }))
    .filter((r) => r.fdItemKey);
}

/** Reabrir um item travado da FD: administrador ou gestor do contrato (mesma regra de reabrir pedidos). */
async function podeReabrirItemFd(userId: string, isAdmin: boolean, contratoId: string): Promise<boolean> {
  if (isAdmin) return true;
  const acesso = await prisma.userContractPermission.findFirst({
    where: { userId, contractId: contratoId, accessLiberado: true },
    select: { id: true },
  });
  return !!acesso;
}

/**
 * IDs de RMs que batem com a busca da lista de FDs: número da RM, número da OC ou IdMov/Nº movimento
 * TOTVS da OC. Aceita "RM 10", "OC 10", "IdMov 65964" ou só o número. Limitado para não pesar a busca.
 */
async function materialRequestIdsForFdSearch(search: string): Promise<{ ids: string[]; fdCodes: string[] }> {
  const termo = search.replace(/^\s*(rm|req|oc|id\s*mov|idmov)\s*[-:#nº°]*\s*/i, '').trim();
  if (!termo) return { ids: [], fdCodes: [] };
  const numero = /^\d+$/.test(termo) ? Number(termo) : null;

  const [rms, ocs] = await Promise.all([
    prisma.materialRequest.findMany({
      where: { requestNumber: { contains: termo, mode: 'insensitive' } },
      select: { id: true },
      take: 200,
    }),
    prisma.purchaseOrder.findMany({
      where: {
        OR: [
          { orderNumber: { contains: termo, mode: 'insensitive' } },
          { totvsNumMovimento: { contains: termo, mode: 'insensitive' } },
          ...(numero !== null && numero <= 2147483647 ? [{ totvsIdMov: numero }] : []),
        ],
      },
      select: {
        materialRequestId: true,
        items: { select: { materialRequestItem: { select: { materialRequestId: true } } } },
      },
      take: 200,
    }),
  ]);

  const ids = new Set<string>(rms.map((r) => r.id));
  for (const oc of ocs) {
    if (oc.materialRequestId) ids.add(oc.materialRequestId);
    for (const it of oc.items) {
      if (it.materialRequestItem?.materialRequestId) ids.add(it.materialRequestItem.materialRequestId);
    }
  }
  const idsFinal = [...ids].slice(0, 300);
  // Também guarda o código da FD escrito na própria RM: encontra a FD mesmo quando o pedido não ficou
  // registrado dentro dela.
  const comFd = idsFinal.length
    ? await prisma.materialRequest.findMany({
        where: { id: { in: idsFinal }, demandSheet: { not: null } },
        select: { demandSheet: true },
      })
    : [];
  const fdCodes = [...new Set(comFd.map((r) => (r.demandSheet || '').trim()).filter(Boolean))].slice(0, 100);
  return { ids: idsFinal, fdCodes };
}

type FdMaterialCustoReal = {
  materialId: string;
  materialLabel: string;
  unit: string;
  quantidade: number;
  valorUnitario: number;
  total: number;
  ocs: { orderNumber: string; totvsIdMov: number }[];
};

/**
 * Custo real dos itens da FD a partir das OCs validadas pelo compras no G4 (IdMov em Anexar Nota Fiscal
 * ou Finalizada no espelho do Fluig; não canceladas/reprovadas).
 * Material juntado em uma linha da RM para vários itens da FD é rateado pela quantidade pedida. Só leitura.
 */
type ItemOcDaRm = {
  poItemId: string;
  quantidade: number;
  total: number;
  oc: {
    id: string;
    orderNumber: string;
    status: string;
    totvsIdMov: number | null;
    totvsNumMovimento: string | null;
    /** Total da OC (itens + frete). */
    amountToPay: number;
  };
};

/**
 * Itens de OC por (RM, material). Liga de dois jeitos: pelo item da RM (materialRequestItemId) e,
 * quando a OC não guardou esse vínculo (ex.: gerada pelo mapa de cotação), pela RM do cabeçalho
 * da OC + mesmo material. Só leitura.
 */
async function itensOcPorRmMaterial(rmIds: string[]): Promise<Map<string, ItemOcDaRm[]>> {
  const mapa = new Map<string, ItemOcDaRm[]>();
  if (!rmIds.length) return mapa;
  const ocSelect = {
    id: true,
    orderNumber: true,
    status: true,
    totvsIdMov: true,
    totvsNumMovimento: true,
    materialRequestId: true,
    amountToPay: true,
    freightAmount: true,
  } as const;
  const [porItemRm, porCabecalho] = await Promise.all([
    prisma.purchaseOrderItem.findMany({
      where: { materialRequestItem: { materialRequestId: { in: rmIds } } },
      select: {
        id: true,
        materialId: true,
        quantity: true,
        totalPrice: true,
        materialRequestItem: { select: { materialRequestId: true } },
        purchaseOrder: { select: ocSelect },
      },
    }),
    prisma.purchaseOrderItem.findMany({
      where: { materialRequestItemId: null, purchaseOrder: { materialRequestId: { in: rmIds } } },
      select: { id: true, materialId: true, quantity: true, totalPrice: true, purchaseOrder: { select: ocSelect } },
    }),
  ]);
  const adicionar = (rmId: string | null | undefined, poi: {
    id: string;
    materialId: string;
    quantity: unknown;
    totalPrice: unknown;
    purchaseOrder: {
      id: string;
      orderNumber: string;
      status: string;
      totvsIdMov: number | null;
      totvsNumMovimento: string | null;
      amountToPay: unknown;
      freightAmount?: unknown;
    };
  }) => {
    if (!rmId) return;
    const k = `${rmId}|${poi.materialId}`;
    const lista = mapa.get(k) ?? [];
    if (lista.some((x) => x.poItemId === poi.id)) return;
    const { id, orderNumber, status, totvsIdMov, totvsNumMovimento, amountToPay } = poi.purchaseOrder;
    lista.push({
      poItemId: poi.id,
      quantidade: Number(poi.quantity) || 0,
      total: Number(poi.totalPrice) || 0,
      oc: {
        id,
        orderNumber,
        status: String(status),
        totvsIdMov,
        totvsNumMovimento,
        amountToPay: Number(amountToPay) || 0,
      },
    });
    mapa.set(k, lista);
  };
  for (const poi of porItemRm) adicionar(poi.materialRequestItem?.materialRequestId, poi);
  for (const poi of porCabecalho) adicionar(poi.purchaseOrder.materialRequestId, poi);

  // Frete da OC entra no custo dos itens: rateado pelo valor de cada item no total de itens da OC.
  const fretePorOc = new Map<string, number>();
  for (const poi of [...porItemRm, ...porCabecalho]) {
    const frete = Number(poi.purchaseOrder.freightAmount) || 0;
    if (frete > 0) fretePorOc.set(poi.purchaseOrder.id, frete);
  }
  if (fretePorOc.size > 0) {
    const somas = await prisma.purchaseOrderItem.groupBy({
      by: ['purchaseOrderId'],
      where: { purchaseOrderId: { in: [...fretePorOc.keys()] } },
      _sum: { totalPrice: true },
    });
    const fatorPorOc = new Map<string, number>();
    for (const sItens of somas) {
      const itensTotal = Number(sItens._sum.totalPrice) || 0;
      const frete = fretePorOc.get(sItens.purchaseOrderId) || 0;
      if (itensTotal > 0 && frete > 0) fatorPorOc.set(sItens.purchaseOrderId, 1 + frete / itensTotal);
    }
    for (const lista of mapa.values()) {
      for (const x of lista) {
        const f = fatorPorOc.get(x.oc.id);
        if (f) x.total = x.total * f;
      }
    }
  }
  return mapa;
}

async function calcularCustosReaisFd(
  itensPedidosRaw: unknown
): Promise<Record<string, { materiais: FdMaterialCustoReal[]; total: number }>> {
  const pedidos = parseItensPedidos(itensPedidosRaw).filter((p) => p.materiais.length > 0);
  const rmIds = [...new Set(pedidos.map((p) => p.materialRequestId).filter(Boolean))];
  const itensOc = await itensOcPorRmMaterial(rmIds);
  // Só entram OCs já validadas pelo compras no G4 (Anexar Nota Fiscal ou Finalizada), pelo IdMov.
  const validadasG4 = await idMovsValidadosComprasG4();

  // O que foi comprado por (RM, material), só de OCs validadas no G4.
  type Compra = { quantidade: number; total: number; ocs: { orderNumber: string; totvsIdMov: number }[] };
  const compraPorRmMaterial = new Map<string, Compra>();
  for (const [k, lista] of itensOc) {
    const compra: Compra = { quantidade: 0, total: 0, ocs: [] };
    for (const it of lista) {
      const po = it.oc;
      if (po.totvsIdMov == null || po.status === 'CANCELLED' || po.status === 'REJECTED') continue;
      if (!validadasG4.has(po.totvsIdMov)) continue;
      compra.quantidade += it.quantidade;
      compra.total += it.total;
      if (!compra.ocs.some((o) => o.orderNumber === po.orderNumber)) {
        compra.ocs.push({ orderNumber: po.orderNumber, totvsIdMov: po.totvsIdMov });
      }
    }
    if (compra.quantidade > 0) compraPorRmMaterial.set(k, compra);
  }

  // Quanto cada item da FD pediu de cada material na mesma RM (base do rateio).
  const pedidoPorRmMaterial = new Map<string, number>();
  for (const p of pedidos) {
    for (const m of p.materiais) {
      const k = `${p.materialRequestId}|${m.materialId}`;
      pedidoPorRmMaterial.set(k, (pedidoPorRmMaterial.get(k) || 0) + m.quantity);
    }
  }

  const itens: Record<string, { materiais: FdMaterialCustoReal[]; total: number }> = {};
  for (const p of pedidos) {
    for (const m of p.materiais) {
      const k = `${p.materialRequestId}|${m.materialId}`;
      const compra = compraPorRmMaterial.get(k);
      if (!compra) continue;
      const pedidoTotal = pedidoPorRmMaterial.get(k) || m.quantity;
      const fator = pedidoTotal > 0 ? m.quantity / pedidoTotal : 1;
      const quantidade = compra.quantidade * fator;
      const total = compra.total * fator;
      const item = (itens[p.fdItemKey] ??= { materiais: [], total: 0 });
      item.materiais.push({
        materialId: m.materialId,
        materialLabel: m.materialLabel,
        unit: m.unit,
        quantidade,
        valorUnitario: quantidade > 0 ? total / quantidade : 0,
        total,
        ocs: compra.ocs,
      });
      item.total += total;
    }
  }
  return itens;
}

/**
 * Itens da FD cujo pedido está em correção: a RM inteira em correção, ou todos os materiais
 * do item na RM em correção (RM aprovada com OC: só os itens que voltaram ao mapa).
 * Esses itens ficam livres para um novo pedido pela FD; a RM em correção continua como está.
 * Retorna os índices (em `itens`) dos pedidos em correção.
 */
async function indicesPedidosEmCorrecao(itens: FdItemPedido[]): Promise<Set<number>> {
  const out = new Set<number>();
  const rmIds = [...new Set(itens.map((i) => i.materialRequestId).filter(Boolean))];
  if (rmIds.length === 0) return out;
  const rms = await prisma.materialRequest.findMany({
    where: { id: { in: rmIds }, OR: [{ status: 'IN_REVIEW' }, { items: { some: { status: 'IN_REVIEW' } } }] },
    select: { id: true, status: true, items: { select: { id: true, materialId: true, status: true } } },
  });
  if (rms.length === 0) return out;
  // Correção já enviada ao aprovador: o item volta a contar como pedido (não fica livre na FD).
  const enviados = new Set((await itensAguardandoAprovacao(rms.map((r) => r.id))).map((m) => m.materialRequestItemId));
  const porId = new Map(rms.map((r) => [r.id, r]));
  itens.forEach((it, idx) => {
    const rm = porId.get(it.materialRequestId);
    if (!rm) return;
    if (rm.status === 'IN_REVIEW') {
      out.add(idx);
      return;
    }
    const mats = it.materiais.map((m) => m.materialId).filter(Boolean);
    if (mats.length === 0) return;
    const todosEmCorrecao = mats.every((mid) => {
      const doMaterial = rm.items.filter((ri) => ri.materialId === mid);
      return doMaterial.length > 0 && doMaterial.every((ri) => ri.status === 'IN_REVIEW' && !enviados.has(ri.id));
    });
    if (todosEmCorrecao) out.add(idx);
  });
  return out;
}

/** `itensPedidos` com `emCorrecao: true` nos pedidos cuja RM foi enviada para correção (para a tela). */
async function itensPedidosComCorrecao(raw: unknown): Promise<unknown> {
  if (!Array.isArray(raw) || raw.length === 0) return raw;
  const parsed = parseItensPedidos(raw);
  let emCorrecao: Set<number>;
  try {
    emCorrecao = await indicesPedidosEmCorrecao(parsed);
  } catch {
    return raw;
  }
  if (emCorrecao.size === 0) return raw;
  return parsed.map((p, idx) => (emCorrecao.has(idx) ? { ...p, emCorrecao: true } : p));
}

/** RM preenchida à mão no formulário da FD (import usa "-" como vazio). */
/**
 * RM cancelada (ou reprovada, que vira cancelada) libera os itens da FD: tira da FD os itens pedidos
 * nessa RM e o número dela do "Nº Mov.", gravando a limpeza. Não mexe na RM nem no TOTVS.
 * Retorna os campos novos, ou null se não havia nada a liberar.
 */
async function liberarItensDeRmsCanceladas(fd: {
  id: string;
  itensPedidos: unknown;
  numMovRm: string | null;
}): Promise<{ itensPedidos: Prisma.JsonValue; numMovRm: string } | null> {
  if (!Array.isArray(fd.itensPedidos) || fd.itensPedidos.length === 0) return null;
  const brutos = fd.itensPedidos as unknown[];
  const idRm = (r: unknown) =>
    r && typeof r === 'object' ? String((r as { materialRequestId?: unknown }).materialRequestId ?? '').trim() : '';
  const ids = [...new Set(brutos.map(idRm).filter(Boolean))];
  if (ids.length === 0) return null;
  const canceladas = await prisma.materialRequest.findMany({
    where: { id: { in: ids }, status: 'CANCELLED' },
    select: { id: true, requestNumber: true },
  });
  if (canceladas.length === 0) return null;
  const idsCanceladas = new Set(canceladas.map((r) => r.id));
  const numerosCancelados = new Set(canceladas.map((r) => r.requestNumber.trim()));
  const restantes = brutos.filter((r) => !idsCanceladas.has(idRm(r)));
  const numMovRm = String(fd.numMovRm || '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x !== '-' && !numerosCancelados.has(x))
    .join(', ');
  await prisma.demandSheetApproval.update({
    where: { id: fd.id },
    data: { itensPedidos: restantes as Prisma.InputJsonValue, numMovRm },
  });
  return { itensPedidos: restantes as Prisma.JsonValue, numMovRm };
}

function hasManualRm(numMovRm: string | null | undefined): boolean {
  const v = String(numMovRm || '').trim();
  return v !== '' && v !== '-';
}

async function syncOrcamentoStatusFromFd(
  anexos: unknown,
  statusAprovacao: 'aprovado' | 'em_correcao',
  fichaDemandaApprovalId?: string
): Promise<void> {
  const ref = extractOrcamentoRefFromAnexos(anexos);
  if (!ref) return;
  try {
    await orcamentoService.updateStatusAprovacao(
      ref.centroCustoId,
      ref.orcamentoId,
      statusAprovacao,
      fichaDemandaApprovalId
    );
  } catch (err) {
    console.warn('[DemandSheetApproval] Falha ao sincronizar status do orçamento:', err);
  }
}

/** FD lançada pelo orçamento: o orçamento de origem está trancado? (null = FD sem orçamento). */
async function orcamentoDaFdTrancado(anexos: unknown): Promise<boolean | null> {
  const ref = extractOrcamentoRefFromAnexos(anexos);
  if (!ref) return null;
  const arquivo = await orcamentoService.readOrcamentoFile(ref.centroCustoId, ref.orcamentoId);
  return orcamentoTrancado(statusDaSessao(arquivo?.sessaoOrcamento));
}

const MSG_FD_TRANCADA =
  'Orçamento e FD trancados. Só quem tem autorização para destrancar pode liberar alterações.';

const PURCHASE_STATUS_VALUES = [
  'WAREHOUSE_DF',
  'WAREHOUSE_GO',
  'FULLY_FULFILLED_BY_STOCK',
  'PARTIALLY_FULFILLED_BY_STOCK',
  'PURCHASE_REQUEST',
  'QUOTATION',
  'SUPPLIES',
  'FINISHED',
  'CANCELLED',
] as const satisfies readonly DemandSheetPurchaseStatus[];

const anexoSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  url: z.string().optional(),
  kind: z.string().optional(),
  descricao: z.string().max(120).optional(),
  centroCustoId: z.string().optional(),
  orcamentoId: z.string().optional(),
});

const formSchema = z.object({
  numMovRm: z.string().default(''),
  idMovRm: z.string().default(''),
  codigoPedido: z.string().min(1),
  solicitanteId: z.string().optional(),
  contratoId: z.string().min(1),
  obra: z.string().min(1),
  codFichaDemanda: z.string().min(1),
  faturamentoEstimado: z.union([z.number(), z.string()]),
  custoEstimado: z.union([z.number(), z.string()]),
  observacao: z.string().min(1),
  dataHora: z.string().min(1),
  polo: z.enum(['DF', 'GO']),
  anexos: z.array(anexoSchema).optional().default([]),
  orcamentoCentroCustoId: z.string().optional(),
  orcamentoId: z.string().optional(),
});

const managerDecisionSchema = z.object({
  comment: z.string().optional(),
});

const purchaseStatusSchema = z.object({
  purchaseStatus: z.enum(PURCHASE_STATUS_VALUES),
  purchaseCancellationNote: z.string().optional().nullable(),
});

const purchaseRefsSchema = z.object({
  scNumero: z.string().optional().nullable(),
  scId: z.string().optional().nullable(),
  ocId: z.string().optional().nullable(),
});

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = String(value ?? '').trim();
  return trimmed || null;
}

const fichaDemandaPctSchema = z.object({
  fichaDemandaPct: z.number().finite(),
});

function parseMoney(value: string | number): Prisma.Decimal {
  if (typeof value === 'number') {
    return new Prisma.Decimal(value);
  }
  const s = String(value).replace(/[R$\s]/g, '').trim();
  if (!s) return new Prisma.Decimal(0);
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = parseFloat(normalized);
  return new Prisma.Decimal(Number.isFinite(n) ? n : 0);
}

function parseDataHora(value: string): Date {
  const d = new Date(value);
  if (!Number.isNaN(d.getTime())) return d;
  const br = value.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (br) {
    const [, dd, mm, yyyy, hh = '0', mi = '0', ss = '0'] = br;
    return new Date(
      Number(yyyy),
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(mi),
      Number(ss)
    );
  }
  throw createError('Data e hora inválidas', 400);
}

function serializeRow(row: {
  id: string;
  numMovRm: string;
  idMovRm: string;
  scNumero?: string | null;
  scId?: string | null;
  ocId?: string | null;
  codigoPedido: string;
  solicitanteId: string;
  solicitanteNome?: string | null;
  contratoId: string;
  obra: string;
  codFichaDemanda: string;
  faturamentoEstimado: Prisma.Decimal;
  custoEstimado: Prisma.Decimal;
  observacao: string;
  dataHora: Date;
  polo: string;
  anexos: unknown;
  status: DemandSheetApprovalStatus;
  createdBy: string;
  managerApprovedBy: string | null;
  managerApprovedAt: Date | null;
  managerApprovalComment: string | null;
  managerRejectionReason: string | null;
  managerRejectionComment: string | null;
  purchaseStatus: DemandSheetPurchaseStatus | null;
  purchaseStatusUpdatedBy: string | null;
  purchaseStatusUpdatedAt: Date | null;
  purchaseCancellationNote: string | null;
  pedidosEncerrados: boolean;
  pedidosEncerradosBy: string | null;
  pedidosEncerradosAt: Date | null;
  itensPedidos: unknown;
  createdAt: Date;
  updatedAt: Date;
  solicitante?: { id: string; name: string } | null;
  contrato?: {
    id: string;
    name: string;
    number: string;
    costCenterId?: string;
    costCenter?: { name: string | null } | null;
  } | null;
  creator?: { id: string; name: string } | null;
  managerApprover?: { id: string; name: string } | null;
  purchaseStatusUpdater?: { id: string; name: string } | null;
}) {
  const orcRef = extractOrcamentoRefFromAnexos(row.anexos);
  const parsedItens = parseItensPedidos(row.itensPedidos);
  const pedidosStatus: 'PENDENTE' | 'PARCIAL' | 'COMPLETO' = row.pedidosEncerrados
    ? 'COMPLETO'
    : parsedItens.length > 0
      ? 'PARCIAL'
      : 'PENDENTE';
  return {
    ...row,
    pedidosStatus,
    faturamentoEstimado: Number(row.faturamentoEstimado),
    custoEstimado: Number(row.custoEstimado),
    dataHora: row.dataHora.toLocaleString('pt-BR'),
    solicitanteNome: row.solicitanteNome?.trim() || row.solicitante?.name || '',
    contratoNome: row.contrato ? row.contrato.name : '',
    creatorNome: row.creator?.name ?? '',
    managerApproverNome: row.managerApprover?.name ?? '',
    purchaseStatusUpdaterNome: row.purchaseStatusUpdater?.name ?? '',
    purchaseStatusUpdatedAt: row.purchaseStatusUpdatedAt
      ? row.purchaseStatusUpdatedAt.toLocaleString('pt-BR')
      : null,
    anexos: publicAnexos(row.anexos),
    orcamentoId: orcRef?.orcamentoId ?? null,
    orcamentoCentroCustoId: orcRef?.centroCustoId ?? null,
    contratoCostCenterId: row.contrato?.costCenterId ?? null,
    /** Centro de custo da FD (o do contrato) — agrupamento da lista de FDs. */
    centroCustoNome: row.contrato?.costCenter?.name?.trim() || null,
    fichaDemandaPct: orcRef?.fichaDemandaPct ?? null,
  };
}

const includeDefault = {
  solicitante: { select: { id: true, name: true } },
  contrato: {
    select: { id: true, name: true, number: true, costCenterId: true, costCenter: { select: { name: true } } },
  },
  creator: { select: { id: true, name: true } },
  managerApprover: { select: { id: true, name: true } },
  purchaseStatusUpdater: { select: { id: true, name: true } },
} as const;

/** Anexo de ordem de compra já enviado (com arquivo). */
function hasOrdemCompraAnexo(anexos: unknown): boolean {
  if (!Array.isArray(anexos)) return false;
  return anexos.some((a) => {
    const item = (a ?? {}) as { url?: string; kind?: string; name?: string };
    if (!item.url) return false;
    if (item.kind === 'oc') return true;
    if (item.kind) return false;
    return /ORDEM\s*DE\s*COMPRA|ANEXO[_-]?OC|(?:^|[_-])OC(?:[_-]|\d)/i.test(String(item.name ?? ''));
  });
}

/**
 * Status de compras automático:
 * Pendente (sem status) + Nº e ID da SC preenchidos → Cotação (várias OCs).
 * Daí em diante é manual: Finalizada (e dela dá pra voltar pra Cotação).
 */
async function advancePurchaseStatusAutomatically<
  T extends {
    id: string;
    status: string;
    purchaseStatus: DemandSheetPurchaseStatus | null;
    scNumero: string | null;
    scId: string | null;
    ocId: string | null;
    anexos: unknown;
  },
>(row: T, userId: string): Promise<T> {
  if (row.status !== 'APPROVED') return row;
  let next: DemandSheetPurchaseStatus | null = row.purchaseStatus;
  if (!next && row.scNumero?.trim() && row.scId?.trim()) next = 'QUOTATION';
  if (next === row.purchaseStatus) return row;
  const updated = await prisma.demandSheetApproval.update({
    where: { id: row.id },
    data: {
      purchaseStatus: next,
      purchaseStatusUpdatedBy: userId,
      purchaseStatusUpdatedAt: new Date(),
      purchaseCancellationNote: null,
    },
    include: includeDefault,
  });
  return updated as unknown as T;
}

async function userCanAccessFdModule(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  const perm = await prisma.userPermission.findFirst({
    where: { userId, module: fdModuleKey, action: PERMISSION_ACCESS_ACTION, allowed: true },
  });
  return !!perm;
}

async function userCanAccessFdsAprovadasModule(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  const perm = await prisma.userPermission.findFirst({
    where: {
      userId,
      module: fdsAprovadasModuleKey,
      action: PERMISSION_ACCESS_ACTION,
      allowed: true,
    },
  });
  return !!perm;
}

/** Próximo número sequencial da lista de fichas (1, 2, 3…). */
export async function nextFdDisplayNumber(): Promise<number> {
  const agg = await prisma.demandSheetApproval.aggregate({ _max: { displayNumber: true } });
  return (agg._max.displayNumber ?? 0) + 1;
}

/** «Ficha de demanda #12» — o mesmo número da lista; sem ele, o código da ficha. */
function fdTitleLine(row: { displayNumber: number | null; codFichaDemanda: string }): string {
  return row.displayNumber != null
    ? `Ficha de demanda #${row.displayNumber}`
    : `Ficha de demanda ${row.codFichaDemanda}`;
}

/** Texto das notificações, no padrão do abastecimento: «Ficha de demanda #12 · Fulano · Contrato: X». */
function fdNotifySubject(row: {
  displayNumber: number | null;
  codFichaDemanda: string;
  solicitanteNome: string | null;
  solicitante?: { name: string | null } | null;
  contrato?: { name: string | null; number: string | null } | null;
}): string {
  const nome = row.solicitanteNome?.trim() || row.solicitante?.name?.trim() || '—';
  const contrato = row.contrato?.name?.trim() || row.contrato?.number?.trim() || '—';
  return `${fdTitleLine(row)} · Solicitante: ${nome} · Contrato: ${contrato}`;
}

/** Escopo da página Fichas de Demanda: próprias + contratos Liberados. Aprovar FD não lista aqui. */
export async function listWhereForUser(userId: string, isAdmin: boolean): Promise<Prisma.DemandSheetApprovalWhereInput> {
  if (isAdmin) return {};

  const or: Prisma.DemandSheetApprovalWhereInput[] = [{ createdBy: userId }];

  const hasModule = await userCanAccessFdModule(userId, isAdmin);
  if (hasModule) {
    const access = await getLiberadoContractAccessForUser(userId, false);
    if (access.filter === 'all') {
      return {};
    }
    if (access.filter === 'ids' && access.ids.length > 0) {
      or.push({ contratoId: { in: access.ids } });
    }
  }

  return { OR: or };
}

/**
 * OS e nº da pasta de cada FD (vindos da importação do orçamento de origem), no formato "OS - Nº123".
 * Lê o índice de orçamentos uma vez por centro de custo. Só leitura.
 */
async function osNumeroPastaPorFd(
  rows: Array<{ id: string; anexos: unknown }>
): Promise<{
  os: Map<string, string>;
  /** Chave do grupo de OS: definitiva = código + pasta; temporária = o próprio orçamento (nunca se junta). */
  grupo: Map<string, string>;
  osTemporaria: Map<string, boolean>;
  orcamentoExiste: Map<string, boolean>;
  gastoEmpreita: Map<string, number>;
}> {
  const refPorFd = new Map<string, { centroCustoId: string; orcamentoId: string }>();
  for (const r of rows) {
    const ref = extractOrcamentoRefFromAnexos(r.anexos);
    if (ref) refPorFd.set(r.id, { centroCustoId: ref.centroCustoId, orcamentoId: ref.orcamentoId });
  }
  const ccs = [...new Set([...refPorFd.values()].map((r) => r.centroCustoId))];
  const osPorOrcamento = new Map<string, string>();
  const grupoPorOrcamento = new Map<string, string>();
  const tempPorOrcamento = new Map<string, boolean>();
  const orcamentosExistentes = new Set<string>();
  const gastoPorOrcamento = new Map<string, number>();
  const ccsLidos = new Set<string>();
  await Promise.all(
    ccs.map(async (cc) => {
      try {
        const index = await orcamentoService.getIndex(cc);
        ccsLidos.add(cc);
        for (const o of index.orcamentos) {
          orcamentosExistentes.add(`${cc}|${o.id}`);
          if (typeof o.gastoEmpreita === 'number') gastoPorOrcamento.set(`${cc}|${o.id}`, o.gastoEmpreita);
          const os = String(o.osCodigo || '').trim();
          const pasta = String(o.numeroPasta || '').trim();
          const label = os && pasta ? `${os} - Nº${pasta}` : os || pasta;
          if (label) {
            const temp = o.osTemporaria === true;
            osPorOrcamento.set(`${cc}|${o.id}`, label);
            tempPorOrcamento.set(`${cc}|${o.id}`, temp);
            grupoPorOrcamento.set(
              `${cc}|${o.id}`,
              temp ? `temp:${cc}|${o.familiaId || o.id}` : `os:${normCodigoOs(os)}|${normCodigoOs(pasta)}`
            );
          }
        }
      } catch {
        /* índice indisponível: a FD fica em "Sem OS" */
      }
    })
  );
  const out = new Map<string, string>();
  const grupo = new Map<string, string>();
  const osTemporaria = new Map<string, boolean>();
  // Orçamento de origem excluído: a FD não entra nos resultados (índice lido e orçamento ausente).
  const orcamentoExiste = new Map<string, boolean>();
  const gastoEmpreita = new Map<string, number>();
  for (const [fdId, ref] of refPorFd) {
    const chave = `${ref.centroCustoId}|${ref.orcamentoId}`;
    const gasto = gastoPorOrcamento.get(chave);
    if (gasto != null) gastoEmpreita.set(fdId, gasto);
    const label = osPorOrcamento.get(chave);
    if (label) {
      out.set(fdId, label);
      grupo.set(fdId, grupoPorOrcamento.get(chave) ?? label);
      osTemporaria.set(fdId, tempPorOrcamento.get(chave) === true);
    }
    if (ccsLidos.has(ref.centroCustoId)) orcamentoExiste.set(fdId, orcamentosExistentes.has(chave));
  }
  return { os: out, grupo, osTemporaria, orcamentoExiste, gastoEmpreita };
}

/**
 * Total pago em OCs por FD: OCs das RMs da FD validadas pelo compras no G4 (Anexar Nota Fiscal ou
 * Finalizada), cada OC uma vez, pelo total da OC. Só leitura.
 */
async function totalPagoOcsPorFd(rows: Array<{ id: string; itensPedidos: unknown }>): Promise<Map<string, number>> {
  const rmsPorFd = new Map<string, Set<string>>();
  for (const r of rows) {
    const rms = new Set(parseItensPedidos(r.itensPedidos).map((p) => p.materialRequestId).filter(Boolean));
    if (rms.size) rmsPorFd.set(r.id, rms);
  }
  const out = new Map<string, number>();
  if (!rmsPorFd.size) return out;
  const todasRms = [...new Set([...rmsPorFd.values()].flatMap((s) => [...s]))];
  const [itensOc, validadasG4] = await Promise.all([itensOcPorRmMaterial(todasRms), idMovsValidadosComprasG4()]);
  // OCs pagas por RM (cada OC uma vez).
  const ocsPagasPorRm = new Map<string, Map<string, number>>();
  for (const [k, lista] of itensOc) {
    const rmId = k.split('|')[0];
    for (const { oc } of lista) {
      if (oc.totvsIdMov == null || oc.status === 'CANCELLED' || oc.status === 'REJECTED') continue;
      if (!validadasG4.has(oc.totvsIdMov)) continue;
      const m = ocsPagasPorRm.get(rmId) ?? new Map<string, number>();
      m.set(oc.id, oc.amountToPay);
      ocsPagasPorRm.set(rmId, m);
    }
  }
  for (const [fdId, rms] of rmsPorFd) {
    const ocs = new Map<string, number>();
    for (const rmId of rms) for (const [ocId, valor] of ocsPagasPorRm.get(rmId) ?? []) ocs.set(ocId, valor);
    out.set(fdId, Math.round([...ocs.values()].reduce((a, b) => a + b, 0) * 100) / 100);
  }
  return out;
}

export class DemandSheetApprovalController {
  async list(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const search = String(req.query.search ?? '').trim();
      const status = String(req.query.status ?? '').trim();
      const contratoId = String(req.query.contratoId ?? '').trim();

      const where: Prisma.DemandSheetApprovalWhereInput = {
        ...(await listWhereForUser(req.user.id, req.user.isAdmin)),
      };

      if (status && status !== 'ALL') {
        where.status = status as DemandSheetApprovalStatus;
      }
      if (contratoId) {
        where.contratoId = contratoId;
      }

      if (search) {
        // Também encontra a FD pela RM, OC ou IdMov TOTVS gerados a partir dela (só leitura em RM/OC).
        const { ids: rmIdsDaBusca, fdCodes: fdCodesDaBusca } = await materialRequestIdsForFdSearch(search);
        where.AND = [
          {
            OR: [
              { codFichaDemanda: { contains: search, mode: 'insensitive' } },
              { codigoPedido: { contains: search, mode: 'insensitive' } },
              { numMovRm: { contains: search, mode: 'insensitive' } },
              { idMovRm: { contains: search, mode: 'insensitive' } },
              { scNumero: { contains: search, mode: 'insensitive' } },
              { scId: { contains: search, mode: 'insensitive' } },
              { ocId: { contains: search, mode: 'insensitive' } },
              { obra: { contains: search, mode: 'insensitive' } },
              { solicitanteNome: { contains: search, mode: 'insensitive' } },
              ...rmIdsDaBusca.map((rmId) => ({
                itensPedidos: { array_contains: [{ materialRequestId: rmId }] },
              })),
              ...fdCodesDaBusca.map((cod) => ({
                codFichaDemanda: { equals: cod, mode: 'insensitive' as const },
              })),
            ],
          },
        ];
      }

      const rows = await prisma.demandSheetApproval.findMany({
        where,
        include: includeDefault,
        orderBy: { createdAt: 'desc' },
      });

      // Modo leve (app): só os dados da ficha. Pula o custo real, a OS/pasta e o total pago das OCs,
      // que o site usa na lista em níveis e que custam consultas extras por ficha.
      if (String(req.query.resumo ?? '') === '1') {
        return res.json({ success: true, data: rows.map(serializeRow) });
      }

      // Custo real: o espelho da aba Ficha de demanda (inclui valores digitados e os vindos das OCs);
      // sem espelho, soma as OCs enviadas ao TOTVS para os itens pedidos pela FD.
      const custoRealPorFd = new Map<string, number>();
      for (const r of rows) {
        const espelho = custoRealEspelhado(r.anexos);
        if (espelho != null) custoRealPorFd.set(r.id, espelho);
      }
      await Promise.all(
        rows
          .filter(
            (r) => !custoRealPorFd.has(r.id) && Array.isArray(r.itensPedidos) && r.itensPedidos.length > 0
          )
          .map(async (r) => {
            const itens = await calcularCustosReaisFd(r.itensPedidos);
            custoRealPorFd.set(r.id, Object.values(itens).reduce((acc, it) => acc + it.total, 0));
          })
      );

      // Resultado por FD para a lista em níveis (centro de custo → obra → OS → FD).
      const [osInfo, pagoPorFd] = await Promise.all([osNumeroPastaPorFd(rows), totalPagoOcsPorFd(rows)]);

      return res.json({
        success: true,
        data: rows.map((r) => ({
          ...serializeRow(r),
          custoReal: custoRealPorFd.get(r.id) ?? null,
          osNumeroPasta: osInfo.os.get(r.id) ?? null,
          osTemporaria: osInfo.osTemporaria.get(r.id) === true,
          osGrupoChave: osInfo.grupo.get(r.id) ?? null,
          /** false = o orçamento de origem foi excluído (FD sem dado real para o resultado). */
          orcamentoExiste: osInfo.orcamentoExiste.get(r.id) ?? null,
          totalPagoOcs: pagoPorFd.get(r.id) ?? 0,
          /** Empreitas cotadas: soma dos fornecedores escolhidos na aba Cotação Empreita do orçamento. */
          gastoEmpreita: osInfo.gastoEmpreita.get(r.id) ?? 0,
        })),
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao listar fichas de demanda' });
    }
  }

  async create(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canCreate =
        req.user.isAdmin || (await userCanAccessFdModule(req.user.id, req.user.isAdmin));
      if (!canCreate) {
        throw createError('Sem permissão para cadastrar fichas de demanda', 403);
      }

      const body = formSchema.parse(req.body);
      await assertLiberadoContractAccess(req, body.contratoId);

      const anexos: Array<Record<string, unknown>> = Array.isArray(body.anexos)
        ? body.anexos.map((a) => ({ ...a }))
        : [];
      const centroRef = String(body.orcamentoCentroCustoId || '').trim();
      const orcRef = String(body.orcamentoId || '').trim();
      // FD do orçamento não passa por aprovação: é lançada e tranca orçamento + FD.
      if (centroRef && orcRef) return this.trancarOrcamento(req, res);

      const row = await prisma.demandSheetApproval.create({
        data: {
          displayNumber: await nextFdDisplayNumber(),
          numMovRm: body.numMovRm.trim(),
          idMovRm: body.idMovRm.trim(),
          codigoPedido: body.codigoPedido.trim(),
          solicitanteId: req.user.id,
          contratoId: body.contratoId,
          obra: body.obra.trim(),
          codFichaDemanda: body.codFichaDemanda.trim(),
          faturamentoEstimado: parseMoney(body.faturamentoEstimado),
          custoEstimado: parseMoney(body.custoEstimado),
          observacao: body.observacao.trim(),
          dataHora: parseDataHora(body.dataHora),
          polo: body.polo,
          anexos: anexos as unknown as Prisma.InputJsonValue,
          status: 'WAITING_MANAGER',
          createdBy: req.user.id,
        },
        include: includeDefault,
      });

      const approverIds = await getFdApprovalNotifyUserIds(row.contratoId);
      void notifyNewPendingApprovalWhatsApp(
        approverIds,
        fdNotifySubject(row)
      );

      return res.status(201).json({ success: true, data: serializeRow(row) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: `Erro ao enviar a ficha de demanda: ${(e as Error)?.message || 'erro desconhecido'}` });
    }
  }

  /**
   * Lança a FD do orçamento sem aprovação do gestor e tranca orçamento + FD.
   * Depois de destrancado, lançar de novo atualiza a mesma FD (RMs e OCs já feitas continuam nela).
   */
  async trancarOrcamento(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canCreate =
        req.user.isAdmin || (await userCanAccessFdModule(req.user.id, req.user.isAdmin));
      if (!canCreate) {
        throw createError('Sem permissão para lançar fichas de demanda', 403);
      }

      const body = formSchema.parse(req.body);
      await assertLiberadoContractAccess(req, body.contratoId);

      const raw = req.body as Record<string, unknown>;
      const centroRef = String(raw.orcamentoCentroCustoId || '').trim();
      const orcRef = String(raw.orcamentoId || '').trim();
      const fdIdInformado = String(raw.fichaDemandaApprovalId || '').trim();
      if (!centroRef || !orcRef) throw createError('Orçamento da ficha de demanda não informado', 400);

      const arquivo = await orcamentoService.readOrcamentoFile(centroRef, orcRef);
      if (!arquivo) throw createError('Orçamento não encontrado', 404);
      const statusOrc = statusDaSessao(arquivo.sessaoOrcamento);
      // Passo anterior: o orçamento finalizado. Lançar a FD tranca orçamento + FD (libera o pedido de material).
      if (orcamentoTrancado(statusOrc)) throw createError('Este orçamento já está trancado.', 400);
      if (!orcamentoPodeTrancar(statusOrc)) {
        throw createError('Finalize o orçamento antes de lançar a ficha de demanda.', 400);
      }

      // FD que já existe: a da revisão anterior (informada pela tela) ou a já ligada a este orçamento.
      let existing = fdIdInformado
        ? await prisma.demandSheetApproval.findUnique({ where: { id: fdIdInformado } })
        : null;
      if (
        existing &&
        (existing.status === 'CANCELLED' ||
          extractOrcamentoRefFromAnexos(existing.anexos)?.centroCustoId !== centroRef)
      ) {
        existing = null;
      }
      if (!existing) {
        const candidatas = await prisma.demandSheetApproval.findMany({
          where: { status: { not: 'CANCELLED' } },
          select: { id: true, anexos: true },
          orderBy: { createdAt: 'desc' },
        });
        const achada = candidatas.find((fd) => {
          const ref = extractOrcamentoRefFromAnexos(fd.anexos);
          return ref?.centroCustoId === centroRef && ref.orcamentoId === orcRef;
        });
        if (achada) existing = await prisma.demandSheetApproval.findUnique({ where: { id: achada.id } });
      }

      const refAnterior = existing ? extractOrcamentoRefFromAnexos(existing.anexos) : null;
      const novosAnexos: Array<Record<string, unknown>> = (Array.isArray(body.anexos) ? body.anexos : [])
        .filter((a: unknown) => !isOrcamentoRefAnexo(a))
        .map((a: Record<string, unknown>) => ({ ...a }));
      // Trancar de novo: a planilha do orçamento/FD é trocada pela nova; os demais anexos (OCs, notas...) ficam.
      const tiposNovos = new Set(novosAnexos.map((a) => String(a.kind || '')).filter(Boolean));
      const anexosMantidos = (Array.isArray(existing?.anexos) ? (existing!.anexos as Array<Record<string, unknown>>) : [])
        .filter((a) => !isOrcamentoRefAnexo(a) && !tiposNovos.has(String(a?.kind || '')));
      const anexos: Array<Record<string, unknown>> = [...anexosMantidos, ...novosAnexos];
      anexos.push({
        id: ORCAMENTO_REF_KIND,
        name: ORCAMENTO_REF_NAME,
        kind: ORCAMENTO_REF_KIND,
        centroCustoId: centroRef,
        orcamentoId: orcRef,
        fichaDemandaPct: refAnterior?.fichaDemandaPct ?? 0,
      });

      // RMs já pedidas por esta FD continuam nela: o Nº Mov. (REQs) não é sobrescrito pelo formulário.
      const temPedidos = !!existing && parseItensPedidos(existing.itensPedidos).length > 0;
      // Código da FD: a FD que já existe mantém o seu; FD nova recebe o próximo da sequência da OS
      // (conferido agora, para duas pessoas lançando juntas não repetirem o número).
      const baseCodigoOs = String(raw.codigoFdBaseOs || '').trim();
      const codFichaDemanda = existing
        ? existing.codFichaDemanda
        : baseCodigoOs
          ? await proximoCodigoFd(body.contratoId, baseCodigoOs)
          : body.codFichaDemanda.trim();
      const dados = {
        numMovRm: temPedidos ? existing!.numMovRm : body.numMovRm.trim(),
        idMovRm: temPedidos ? existing!.idMovRm : body.idMovRm.trim(),
        codigoPedido: body.codigoPedido.trim(),
        contratoId: body.contratoId,
        obra: body.obra.trim(),
        codFichaDemanda,
        faturamentoEstimado: parseMoney(body.faturamentoEstimado),
        custoEstimado: parseMoney(body.custoEstimado),
        observacao: body.observacao.trim(),
        dataHora: parseDataHora(body.dataHora),
        polo: body.polo,
        anexos: anexos as unknown as Prisma.InputJsonValue,
      };
      // Liberada sem gestor: o status APPROVED aqui só marca a FD como disponível para pedidos de material.
      const liberacao = {
        status: 'APPROVED' as const,
        managerApprovedBy: null,
        managerApprovedAt: new Date(),
        managerApprovalComment: null,
        managerRejectionReason: null,
        managerRejectionComment: null,
      };
      // FD do orçamento não fica na Fila: vai direto para Em Cotação. Se a ficha já avançou em compras
      // (ex.: relançada), o status atual é preservado.
      const direto = existing?.purchaseStatus
        ? {}
        : {
            purchaseStatus: 'QUOTATION' as const,
            purchaseStatusUpdatedBy: req.user.id,
            purchaseStatusUpdatedAt: new Date(),
          };

      const row = existing
        ? await prisma.demandSheetApproval.update({
            where: { id: existing.id },
            data: { ...dados, ...liberacao, ...direto },
            include: includeDefault,
          })
        : await prisma.demandSheetApproval.create({
            data: {
              ...dados,
              ...liberacao,
              ...direto,
              displayNumber: await nextFdDisplayNumber(),
              solicitanteId: req.user.id,
              createdBy: req.user.id,
            },
            include: includeDefault,
          });

      await orcamentoService.updateStatusAprovacao(centroRef, orcRef, STATUS_ORCAMENTO_TRANCADO, row.id, {
        tipo: 'trancamento',
        usuario: await resolveActorName(req.user.id),
      });

      // Liberada direto: já está esperando o Suprimentos gerenciar.
      void notifyFdWaitingSupplies(fdNotifySubject(row));

      return res.status(existing ? 200 : 201).json({ success: true, data: serializeRow(row) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Confira os campos obrigatórios da ficha' });
      }
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({
        error: `Erro ao lançar a ficha de demanda: ${(e as Error)?.message || 'erro desconhecido'}`,
      });
    }
  }

  async update(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const existing = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!existing) throw createError('Ficha de demanda não encontrada', 404);
      if (await orcamentoDaFdTrancado(existing.anexos)) throw createError(MSG_FD_TRANCADA, 400);
      // Edição liberada enquanto aguarda aprovação, quando reprovada e na Fila (aprovada, ainda sem status de compras).
      const naFila = existing.status === 'APPROVED' && !existing.purchaseStatus;
      if (existing.status !== 'WAITING_MANAGER' && existing.status !== 'REJECTED' && !naFila) {
        throw createError('A ficha só pode ser editada até a etapa Fila', 400);
      }
      if (!req.user.isAdmin && existing.createdBy !== req.user.id) {
        // Quem enxerga a ficha também pode editá-la (mesmo escopo da leitura em getById).
        const canFdsAprovadas = await userCanAccessFdsAprovadasModule(req.user.id, false);
        let podeVer = canFdsAprovadas && existing.status === 'APPROVED';
        if (!podeVer) {
          const scope = await listWhereForUser(req.user.id, false);
          podeVer = !!(await prisma.demandSheetApproval.findFirst({
            where: { id, ...scope },
            select: { id: true },
          }));
        }
        if (!podeVer && existing.status === 'WAITING_MANAGER') {
          const managerScope = await getFdManagerApprovalVisibilityWhere(req.user.id, false);
          podeVer = !!(await prisma.demandSheetApproval.findFirst({
            where: { id, status: 'WAITING_MANAGER', ...managerScope },
            select: { id: true },
          }));
        }
        if (!podeVer) throw createError('Sem permissão para editar esta ficha', 403);
      }

      const body = formSchema.parse(req.body);
      await assertLiberadoContractAccess(req, body.contratoId);

      const anexos: Array<Record<string, unknown>> = Array.isArray(body.anexos)
        ? body.anexos.map((a: Record<string, unknown>) => ({ ...a }))
        : [];
      const existingOrcRef = extractOrcamentoRefFromAnexos(existing.anexos);
      if (existingOrcRef && !extractOrcamentoRefFromAnexos(anexos)) {
        anexos.push({
          id: ORCAMENTO_REF_KIND,
          name: ORCAMENTO_REF_NAME,
          kind: ORCAMENTO_REF_KIND,
          centroCustoId: existingOrcRef.centroCustoId,
          orcamentoId: existingOrcRef.orcamentoId,
          fichaDemandaPct: existingOrcRef.fichaDemandaPct ?? 0,
        });
      }
      const centroRef = String((req.body as Record<string, unknown>).orcamentoCentroCustoId || '').trim();
      const orcRef = String((req.body as Record<string, unknown>).orcamentoId || '').trim();
      if (centroRef && orcRef && !extractOrcamentoRefFromAnexos(anexos)) {
        anexos.push({
          id: ORCAMENTO_REF_KIND,
          name: ORCAMENTO_REF_NAME,
          kind: ORCAMENTO_REF_KIND,
          centroCustoId: centroRef,
          orcamentoId: orcRef,
          fichaDemandaPct: 0,
        });
      }

      const row = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          numMovRm: body.numMovRm.trim(),
          idMovRm: body.idMovRm.trim(),
          codigoPedido: body.codigoPedido.trim(),
          contratoId: body.contratoId,
          obra: body.obra.trim(),
          codFichaDemanda: body.codFichaDemanda.trim(),
          faturamentoEstimado: parseMoney(body.faturamentoEstimado),
          custoEstimado: parseMoney(body.custoEstimado),
          observacao: body.observacao.trim(),
          dataHora: parseDataHora(body.dataHora),
          polo: body.polo,
          anexos: anexos as unknown as Prisma.InputJsonValue,
          ...(existing.status === 'REJECTED' ? { status: 'WAITING_MANAGER', managerApprovedBy: null, managerApprovedAt: null, managerApprovalComment: null, managerRejectionReason: null, managerRejectionComment: null } : {}),
        },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(row) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao atualizar ficha de demanda' });
    }
  }

  /** Suprimentos: edita os dados da ficha em qualquer etapa (não depende de status nem de quem criou). */
  async updateBySupplies(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para editar fichas de demanda', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const existing = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!existing) throw createError('Ficha de demanda não encontrada', 404);
      if (await orcamentoDaFdTrancado(existing.anexos)) throw createError(MSG_FD_TRANCADA, 400);

      const body = formSchema.parse(req.body);
      const contract = await prisma.contract.findUnique({ where: { id: body.contratoId } });
      if (!contract) throw createError('Contrato não encontrado', 404);

      const row = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          numMovRm: body.numMovRm.trim(),
          idMovRm: body.idMovRm.trim(),
          codigoPedido: body.codigoPedido.trim(),
          contratoId: body.contratoId,
          obra: body.obra.trim(),
          codFichaDemanda: body.codFichaDemanda.trim(),
          faturamentoEstimado: parseMoney(body.faturamentoEstimado),
          custoEstimado: parseMoney(body.custoEstimado),
          observacao: body.observacao.trim(),
          dataHora: parseDataHora(body.dataHora),
          polo: body.polo,
          anexos: body.anexos,
        },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(row) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Confira os campos obrigatórios da ficha' });
      }
      return res.status(500).json({ error: 'Erro ao atualizar ficha de demanda' });
    }
  }

  async remove(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const existing = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!existing) throw createError('Ficha de demanda não encontrada', 404);
      // Administrador exclui em qualquer etapa (ex.: FDs de teste); os demais só enquanto aguarda aprovação.
      if (!req.user.isAdmin && existing.status !== 'WAITING_MANAGER') {
        throw createError('Somente fichas aguardando aprovação podem ser excluídas', 400);
      }
      if (!req.user.isAdmin && existing.createdBy !== req.user.id) {
        throw createError('Sem permissão para excluir esta ficha', 403);
      }

      await prisma.demandSheetApproval.delete({ where: { id } });
      return res.json({ success: true });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao excluir ficha de demanda' });
    }
  }

  async getManagerApprovals(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const managerScope = await getFdManagerApprovalVisibilityWhere(
        req.user.id,
        req.user.isAdmin,
      );

      const rawPhase = String(req.query.phase ?? 'PENDING').toUpperCase();
      type Phase = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
      const phase: Phase = (['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).includes(
        rawPhase as Phase
      )
        ? (rawPhase as Phase)
        : 'PENDING';

      const phaseFilter =
        phase === 'PENDING'
          ? { status: 'WAITING_MANAGER' as const }
          : phase === 'APPROVED'
            ? { status: 'APPROVED' as const }
            : phase === 'REJECTED'
              ? { status: { in: ['REJECTED', 'CANCELLED'] as DemandSheetApprovalStatus[] } }
              : {
                  status: {
                    in: ['WAITING_MANAGER', 'APPROVED', 'REJECTED', 'CANCELLED'] as DemandSheetApprovalStatus[],
                  },
                };

      if (String(req.query.countOnly ?? '') === '1') {
        const count = await prisma.demandSheetApproval.count({
          where: { ...phaseFilter, ...managerScope },
        });
        return res.json({ success: true, count });
      }

      const rows = await prisma.demandSheetApproval.findMany({
        where: { ...phaseFilter, ...managerScope },
        include: includeDefault,
        orderBy: { createdAt: 'desc' },
      });

      return res.json({ success: true, data: rows.map(serializeRow) });
    } catch (e) {
      return res.status(500).json({ error: 'Erro ao buscar aprovações de FD' });
    }
  }

  async approveManager(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'WAITING_MANAGER') {
        throw createError('A ficha não está aguardando aprovação do gestor', 400);
      }

      await assertUserCanApproveFd(req.user.id, req.user.isAdmin, row.contratoId);

      const payload = managerDecisionSchema.parse(req.body);

      const updated = await prisma.demandSheetApproval.update({
        // Compare-and-swap — ver comentário equivalente em DpRequestController.approveManager.
        where: { id, status: 'WAITING_MANAGER' },
        data: {
          status: 'APPROVED',
          managerApprovedBy: req.user.id,
          managerApprovedAt: new Date(),
          managerApprovalComment: payload.comment?.trim() || null,
          managerRejectionReason: null,
          managerRejectionComment: null,
        },
        include: includeDefault,
      });

      await syncOrcamentoStatusFromFd(updated.anexos, 'aprovado', updated.id);

      void notifyRequesterApprovedWhatsApp({
        requesterUserId: row.solicitanteId,
        approverUserId: req.user.id,
        subjectLine: fdTitleLine(row),
      });

      // Aprovada pelo gestor: segue para o Suprimentos gerenciar.
      void notifyFdWaitingSupplies(fdNotifySubject(updated));

      const approverName = await resolveActorName(req.user.id);
      const notifyIds = await getFdApprovalNotifyUserIds(row.contratoId);
      void notifyApprovalDecisionWhatsApp(
        notifyIds,
        fdTitleLine(row),
        `Aprovada pelo gestor (${approverName}).`,
        true
      );

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      if (isConcurrentUpdateConflict(e)) {
        return res.status(409).json({ error: CONCURRENT_UPDATE_CONFLICT_MESSAGE });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao aprovar ficha de demanda' });
    }
  }

  async rejectManager(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'WAITING_MANAGER') {
        throw createError('A ficha não está aguardando aprovação do gestor', 400);
      }

      await assertUserCanApproveFd(req.user.id, req.user.isAdmin, row.contratoId);

      const payload = managerDecisionSchema.parse(req.body);
      const reason = payload.comment?.trim() || 'Reprovada pelo gestor';

      const updated = await prisma.demandSheetApproval.update({
        where: { id, status: 'WAITING_MANAGER' },
        data: {
          status: 'REJECTED',
          managerApprovedBy: null,
          managerApprovedAt: null,
          managerApprovalComment: null,
          managerRejectionReason: reason,
          managerRejectionComment: payload.comment?.trim() || null,
        },
        include: includeDefault,
      });

      await syncOrcamentoStatusFromFd(updated.anexos, 'em_correcao');

      void notifyRequesterCancelledWhatsApp({
        requesterUserId: row.solicitanteId,
        actorUserId: req.user.id,
        subjectLine: fdTitleLine(row),
      });

      const rejecterName = await resolveActorName(req.user.id);
      const notifyIds = await getFdApprovalNotifyUserIds(row.contratoId);
      void notifyApprovalDecisionWhatsApp(
        notifyIds,
        fdTitleLine(row),
        `Rejeitada pelo gestor (${rejecterName}).`,
        false
      );

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      if (isConcurrentUpdateConflict(e)) {
        return res.status(409).json({ error: CONCURRENT_UPDATE_CONFLICT_MESSAGE });
      }
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao rejeitar ficha de demanda' });
    }
  }

  async getNotificationCounts(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const managerScope = await getFdManagerApprovalVisibilityWhere(
        req.user.id,
        req.user.isAdmin,
      );
      const pendingManager = await prisma.demandSheetApproval.count({
        where: { status: 'WAITING_MANAGER', ...managerScope },
      });

      const rejectedOwn = await prisma.demandSheetApproval.count({
        where: { status: 'REJECTED', createdBy: req.user.id },
      });

      let pendingPurchase = 0;
      const canPurchase = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (canPurchase) {
        pendingPurchase = await prisma.demandSheetApproval.count({
          where: { status: 'APPROVED', purchaseStatus: null },
        });
      }

      return res.json({
        success: true,
        data: { pendingManager, pendingPurchase, rejectedOwn },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao buscar notificações de FD' });
    }
  }

  async getById(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({
        where: { id },
        include: includeDefault,
      });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      // Itens de RM cancelada voltam a ficar disponíveis para pedido.
      try {
        const liberado = await liberarItensDeRmsCanceladas(row);
        if (liberado) Object.assign(row, liberado);
      } catch {
        /* falha na limpeza não impede abrir a FD */
      }

      const canFdsAprovadas = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      // Pedidos de RM em correção vão marcados (`emCorrecao`): o item fica livre para um novo pedido.
      if (canFdsAprovadas && row.status === 'APPROVED') {
        return res.json({
          success: true,
          data: { ...serializeRow(row), itensPedidos: await itensPedidosComCorrecao(row.itensPedidos) },
        });
      }

      const scope = await listWhereForUser(req.user.id, req.user.isAdmin);
      const allowed = await prisma.demandSheetApproval.findFirst({
        where: { id, ...scope },
        select: { id: true },
      });
      if (!allowed) throw createError('Sem permissão para ver esta ficha de demanda', 403);

      return res.json({
        success: true,
        data: { ...serializeRow(row), itensPedidos: await itensPedidosComCorrecao(row.itensPedidos) },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao buscar ficha de demanda' });
    }
  }

  async listApprovedForPurchasing(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para acessar fichas aprovadas', 403);
      }

      const search = String(req.query.search ?? '').trim();
      const purchaseStatus = String(req.query.purchaseStatus ?? '').trim();

      const where: Prisma.DemandSheetApprovalWhereInput = {
        status: 'APPROVED',
      };

      if (purchaseStatus && purchaseStatus !== 'ALL') {
        if (purchaseStatus === 'NONE') {
          where.purchaseStatus = null;
        } else if (purchaseStatus === 'WAREHOUSE_DF' || purchaseStatus === 'WAREHOUSE_GO') {
          // Almoxarifado é um status só: junta os registros antigos de DF e GO.
          where.purchaseStatus = { in: ['WAREHOUSE_DF', 'WAREHOUSE_GO'] };
        } else if (
          (PURCHASE_STATUS_VALUES as readonly string[]).includes(purchaseStatus)
        ) {
          where.purchaseStatus = purchaseStatus as DemandSheetPurchaseStatus;
        }
      }

      if (search) {
        where.AND = [
          {
            OR: [
              { codFichaDemanda: { contains: search, mode: 'insensitive' } },
              { codigoPedido: { contains: search, mode: 'insensitive' } },
              { numMovRm: { contains: search, mode: 'insensitive' } },
              { idMovRm: { contains: search, mode: 'insensitive' } },
              { scNumero: { contains: search, mode: 'insensitive' } },
              { scId: { contains: search, mode: 'insensitive' } },
              { ocId: { contains: search, mode: 'insensitive' } },
              { obra: { contains: search, mode: 'insensitive' } },
              { solicitanteNome: { contains: search, mode: 'insensitive' } },
            ],
          },
        ];
      }

      const rows = await prisma.demandSheetApproval.findMany({
        where,
        include: includeDefault,
        orderBy: [{ managerApprovedAt: 'desc' }, { createdAt: 'desc' }],
      });

      return res.json({ success: true, data: rows.map(serializeRow) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao listar fichas aprovadas' });
    }
  }

  async updatePurchaseStatus(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para atualizar status de compras', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'APPROVED') {
        throw createError('Somente fichas aprovadas pelo gestor podem receber status de compras', 400);
      }

      const body = purchaseStatusSchema.parse(req.body);
      // Finalizada pode voltar para Cotação (reabrir); qualquer outra mudança é bloqueada.
      const reopening = row.purchaseStatus === 'FINISHED' && body.purchaseStatus === 'QUOTATION';
      if (!reopening && (row.purchaseStatus === 'FINISHED' || row.purchaseStatus === 'CANCELLED')) {
        throw createError('Ficha finalizada ou cancelada não pode mais ser alterada.', 400);
      }
      if (body.purchaseStatus === 'FINISHED') {
        if (row.purchaseStatus !== 'PURCHASE_REQUEST' && row.purchaseStatus !== 'QUOTATION') {
          throw createError('Só é possível finalizar a partir da Cotação.', 400);
        }
        if (!hasOrdemCompraAnexo(row.anexos)) {
          throw createError('Anexe ao menos uma ordem de compra antes de finalizar.', 400);
        }
      }
      const cancellationNote = String(body.purchaseCancellationNote ?? '').trim();
      if (body.purchaseStatus === 'CANCELLED' && !(await podeCancelarFd(req.user.id, req.user.isAdmin, row.contratoId))) {
        throw createError('Apenas o administrador ou o gestor do contrato pode cancelar a FD.', 403);
      }
      if (body.purchaseStatus === 'CANCELLED' && !cancellationNote) {
        throw createError('Informe a observação do cancelamento.', 400);
      }

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          purchaseStatus: body.purchaseStatus,
          purchaseStatusUpdatedBy: req.user.id,
          purchaseStatusUpdatedAt: new Date(),
          purchaseCancellationNote:
            body.purchaseStatus === 'CANCELLED' ? cancellationNote : null,
        },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao atualizar status de compras' });
    }
  }

  /**
   * Desfaz o cancelamento da FD — só administrador. O status anterior não fica guardado:
   * cancelada em compras volta para Em Fila (sem status) ou Em Cotação, à escolha; cancelada no
   * fluxo antigo de aprovação volta para Aprovada (se já tinha sido aprovada) ou Aguardando aprovação.
   */
  async desfazerCancelamento(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      if (!req.user.isAdmin) throw createError('Apenas o administrador pode desfazer o cancelamento da FD.', 403);

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);
      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);

      const body = z
        .object({ purchaseStatus: z.enum(['NONE', 'QUOTATION']).optional() })
        .parse(req.body ?? {});

      const data: Prisma.DemandSheetApprovalUncheckedUpdateInput = {};
      if (row.status === 'CANCELLED') {
        data.status = row.managerApprovedAt ? 'APPROVED' : 'WAITING_MANAGER';
      }
      if (row.purchaseStatus === 'CANCELLED') {
        data.purchaseStatus = body.purchaseStatus === 'QUOTATION' ? 'QUOTATION' : null;
        data.purchaseStatusUpdatedBy = req.user.id;
        data.purchaseStatusUpdatedAt = new Date();
        data.purchaseCancellationNote = null;
      }
      if (Object.keys(data).length === 0) throw createError('Esta ficha de demanda não está cancelada.', 400);

      const updated = await prisma.demandSheetApproval.update({ where: { id }, data, include: includeDefault });
      return res.json({ success: true, data: serializeRow(updated), message: 'Cancelamento desfeito.' });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao desfazer o cancelamento da FD' });
    }
  }

  /** Número da SC, ID da SC e ID da OC preenchidos em Suprimentos. */
  async updatePurchaseRefs(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para atualizar os dados de compra', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'APPROVED') {
        throw createError('Somente fichas aprovadas podem receber número e ID de SC e OC', 400);
      }

      if (row.purchaseStatus === 'FINISHED' || row.purchaseStatus === 'CANCELLED') {
        throw createError('Ficha finalizada ou cancelada não pode mais ser alterada.', 400);
      }

      const body = purchaseRefsSchema.parse(req.body);
      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          scNumero: emptyToNull(body.scNumero),
          scId: emptyToNull(body.scId),
          ocId: emptyToNull(body.ocId),
        },
        include: includeDefault,
      });
      const advanced = await advancePurchaseStatusAutomatically(updated, req.user.id);

      return res.json({ success: true, data: serializeRow(advanced) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao salvar número e ID de SC e OC' });
    }
  }

  /** Administrador corrige contrato e obra de uma ficha (ex.: cadastro com contrato/obra errados). */
  async updateContractObra(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      if (!req.user.isAdmin) {
        throw createError('Somente o administrador pode alterar contrato e obra', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const body = z
        .object({ contratoId: z.string().min(1), obra: z.string().min(1) })
        .parse(req.body);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);

      const contract = await prisma.contract.findUnique({ where: { id: body.contratoId } });
      if (!contract) throw createError('Contrato não encontrado', 404);

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: { contratoId: body.contratoId, obra: body.obra.trim() },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: 'Informe o contrato e a obra' });
      }
      return res.status(500).json({ error: 'Erro ao alterar contrato e obra' });
    }
  }

  async updateFichaDemandaPct(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para atualizar o progresso da ficha', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({
        where: { id },
        include: includeDefault,
      });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'APPROVED') {
        throw createError('Somente fichas aprovadas podem atualizar o progresso da FD', 400);
      }

      const body = fichaDemandaPctSchema.parse(req.body);
      const pct = clampFichaDemandaPct(body.fichaDemandaPct);
      if (pct == null) throw createError('Percentual inválido', 400);

      const current = extractOrcamentoRefFromAnexos(row.anexos);
      if (!current) {
        return res.json({ success: true, data: serializeRow(row) });
      }
      if (current.fichaDemandaPct === pct) {
        return res.json({ success: true, data: serializeRow(row) });
      }

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: { anexos: anexosComFichaDemandaPct(row.anexos, pct) },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao atualizar progresso da ficha' });
    }
  }

  /** Espelha o custo real da aba Ficha de demanda na FD (para a coluna "Custo real" da lista). */
  async updateCustoReal(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const custoReal = Number((req.body as { custoReal?: unknown })?.custoReal);
      if (!Number.isFinite(custoReal) || custoReal < 0) throw createError('Custo real inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id }, select: { anexos: true, status: true } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);

      // Mesmo acesso de "ver detalhes": módulo de FDs aprovadas ou FD visível para o usuário.
      const canFdsAprovadas = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!(canFdsAprovadas && row.status === 'APPROVED')) {
        const scope = await listWhereForUser(req.user.id, req.user.isAdmin);
        const allowed = await prisma.demandSheetApproval.findFirst({ where: { id, ...scope }, select: { id: true } });
        if (!allowed) throw createError('Sem permissão para atualizar esta ficha de demanda', 403);
      }

      if (!extractOrcamentoRefFromAnexos(row.anexos)) return res.json({ success: true });
      const valor = Math.round(custoReal * 100) / 100;
      if (custoRealEspelhado(row.anexos) === valor) return res.json({ success: true });

      await prisma.demandSheetApproval.update({
        where: { id },
        data: { anexos: anexosComCustoReal(row.anexos, valor) },
      });
      return res.json({ success: true });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao atualizar custo real da ficha' });
    }
  }

  /** Espelho do "Custo estimado (40%)" de cada insumo da FD (aba Ficha de demanda → mapa de cotação). */
  async updateCustoEstimadoItens(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const raw = (req.body as { itens?: unknown })?.itens;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw createError('Itens inválidos', 400);
      const itens: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const key = String(k).trim();
        const n = Number(v);
        if (!key || !Number.isFinite(n) || n < 0) continue;
        itens[key] = Math.round(n * 100) / 100;
      }

      const row = await prisma.demandSheetApproval.findUnique({ where: { id }, select: { anexos: true, status: true } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);

      const canFdsAprovadas = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!(canFdsAprovadas && row.status === 'APPROVED')) {
        const scope = await listWhereForUser(req.user.id, req.user.isAdmin);
        const allowed = await prisma.demandSheetApproval.findFirst({ where: { id, ...scope }, select: { id: true } });
        if (!allowed) throw createError('Sem permissão para atualizar esta ficha de demanda', 403);
      }

      if (!extractOrcamentoRefFromAnexos(row.anexos)) return res.json({ success: true });
      const atual = custoEstimado40PorItemEspelhado(row.anexos);
      // JSONB não preserva a ordem das chaves: compara entrada a entrada.
      const igual =
        !!atual &&
        Object.keys(atual).length === Object.keys(itens).length &&
        Object.entries(itens).every(([k, v]) => atual[k] === v);
      if (igual) return res.json({ success: true });

      await prisma.demandSheetApproval.update({
        where: { id },
        data: { anexos: anexosComCustoEstimado40PorItem(row.anexos, itens) },
      });
      return res.json({ success: true });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao atualizar custo estimado dos itens da ficha' });
    }
  }

  async encerrarPedidos(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) {
        throw createError('Sem permissão para encerrar pedidos', 403);
      }

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'APPROVED') {
        throw createError('Somente fichas aprovadas podem ter pedidos encerrados', 400);
      }
      if (row.pedidosEncerrados) {
        throw createError('Os pedidos desta FD já estão encerrados', 400);
      }

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          pedidosEncerrados: true,
          pedidosEncerradosBy: req.user.id,
          pedidosEncerradosAt: new Date(),
        },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao encerrar pedidos' });
    }
  }

  async reabrirPedidos(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({ where: { id } });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status === 'CANCELLED' || row.purchaseStatus === 'CANCELLED') {
        throw createError('Ficha de demanda cancelada: não é possível reabrir pedidos.', 400);
      }
      if (!row.pedidosEncerrados) {
        throw createError('Os pedidos desta FD não estão encerrados', 400);
      }

      if (!req.user.isAdmin) {
        const contractAccess = await prisma.userContractPermission.findFirst({
          where: { userId: req.user.id, contractId: row.contratoId, accessLiberado: true },
        });
        if (!contractAccess) {
          throw createError('Apenas o administrador ou o gestor do contrato pode reabrir pedidos', 403);
        }
      }

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          pedidosEncerrados: false,
          pedidosEncerradosBy: null,
          pedidosEncerradosAt: null,
        },
        include: includeDefault,
      });

      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao reabrir pedidos' });
    }
  }

  /** Se o usuário pode reabrir itens travados desta FD (administrador ou gestor do contrato). Só leitura. */
  async getPodeReabrirItem(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: String(req.params.id || '').trim() },
        select: { contratoId: true },
      });
      if (!fd) throw createError('Ficha de demanda não encontrada', 404);
      const podeReabrir = await podeReabrirItemFd(req.user.id, req.user.isAdmin, fd.contratoId);
      return res.json({ success: true, data: { podeReabrir } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao verificar permissão para reabrir item' });
    }
  }

  /**
   * Reabre um item já pedido da FD para o engenheiro complementar em uma nova RM (urgência:
   * o material não foi suficiente). Só administrador ou gestor do contrato, com motivo.
   * Não mexe na RM anterior nem no TOTVS: só marca o pedido do item como reaberto.
   */
  async reabrirItem(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      const body = (req.body ?? {}) as { fdItemKey?: unknown; motivo?: unknown };
      const fdItemKey = String(body.fdItemKey || '').trim();
      const motivo = String(body.motivo || '').trim().slice(0, 500);
      if (!id || !fdItemKey) throw createError('Item inválido', 400);
      if (!motivo) throw createError('Informe o motivo da reabertura do item.', 400);

      const row = await prisma.demandSheetApproval.findUnique({
        where: { id },
        select: { id: true, contratoId: true, status: true, purchaseStatus: true, itensPedidos: true },
      });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status === 'CANCELLED' || row.purchaseStatus === 'CANCELLED') {
        throw createError('Ficha de demanda cancelada: não é possível reabrir itens.', 400);
      }
      if (!(await podeReabrirItemFd(req.user.id, req.user.isAdmin, row.contratoId))) {
        throw createError('Apenas o administrador ou o gestor do contrato pode reabrir itens da FD.', 403);
      }

      const itens = parseItensPedidos(row.itensPedidos);
      const emCorrecao = await indicesPedidosEmCorrecao(itens);
      const alvos = new Set(
        itens
          .map((p, idx) => ({ p, idx }))
          .filter(({ p, idx }) => p.fdItemKey === fdItemKey && !p.reaberto && !emCorrecao.has(idx))
          .map(({ idx }) => idx)
      );
      if (alvos.size === 0) {
        throw createError('Este item não está travado: já pode ser pedido pela FD.', 400);
      }

      const reaberto: FdItemReabertura = {
        por: req.user.id,
        porNome: await resolveActorName(req.user.id),
        em: new Date().toISOString(),
        motivo,
      };
      // Mantém os registros brutos (campos extras preservados) e só marca os pedidos do item.
      const brutos = Array.isArray(row.itensPedidos) ? (row.itensPedidos as unknown[]) : [];
      let idxParsed = -1;
      const atualizados = brutos.map((r) => {
        if (!r || typeof r !== 'object' || !String((r as { fdItemKey?: unknown }).fdItemKey || '')) return r;
        idxParsed += 1;
        return alvos.has(idxParsed) ? { ...(r as Record<string, unknown>), reaberto } : r;
      });

      await prisma.demandSheetApproval.update({
        where: { id },
        data: { itensPedidos: atualizados as Prisma.InputJsonValue },
      });

      return res.json({ success: true, data: { itensPedidos: await itensPedidosComCorrecao(atualizados) } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao reabrir item da FD' });
    }
  }

  async importMany(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const canImport =
        req.user.isAdmin || (await userCanAccessFdModule(req.user.id, req.user.isAdmin));
      if (!canImport) {
        throw createError('Sem permissão para importar fichas de demanda', 403);
      }

      let payload: { fichas?: unknown[]; mode?: string } = {};
      const rawPayload = String((req.body as { payload?: unknown })?.payload || '').trim();
      if (rawPayload) {
        try {
          payload = JSON.parse(rawPayload) as { fichas?: unknown[]; mode?: string };
        } catch {
          throw createError('Payload da importação inválido.', 400);
        }
      }

      const rows = Array.isArray(payload.fichas) ? (payload.fichas as FdImportRow[]) : [];
      const linkOnly =
        String(payload.mode || '').trim().toLowerCase() === 'link-anexos' ||
        String((req.body as { mode?: unknown })?.mode || '').trim().toLowerCase() === 'link-anexos';
      const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const result = await importDemandSheets({
        userId: req.user.id,
        rows,
        files,
        linkOnly,
      });

      console.log(
        `[FD import] user=${req.user.id} rows=${rows.length} linkOnly=${linkOnly}` +
          ` created=${result.created} updated=${result.updated} failed=${result.failed}` +
          ` anexos=${result.anexosLinked}` +
          (result.errors[0] ? ` firstError=${result.errors[0].message}` : ''),
      );

      return res.json({
        success: true,
        data: result,
        message: `Importação: ${result.created} nova(s), ${result.updated} atualizada(s), ${result.failed} falha(s).`,
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      console.error('[FD import]', e);
      return res.status(500).json({ error: 'Erro ao importar fichas de demanda' });
    }
  }

  /** Upload de anexo antes de salvar a ficha (rascunho). */
  async uploadDraftAttachment(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const file = (req.file || (Array.isArray(req.files) ? req.files[0] : undefined)) as
        | Express.Multer.File
        | undefined;
      if (!file?.buffer?.length) throw createError('Selecione um arquivo', 400);

      const originalName =
        fixMulterOriginalName(file.originalname) || file.originalname || 'anexo';
      const saved = await savePersistentUpload({
        folder: `demand-sheet-approvals/drafts/${req.user.id}`,
        buffer: file.buffer,
        originalName,
        mimeType: file.mimetype,
        includeSafeOriginalName: true,
      });

      return res.json({
        success: true,
        data: {
          url: saved.url,
          originalName: saved.originalName || originalName,
        },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao enviar anexo da ficha de demanda' });
    }
  }

  /** Remove um anexo (OC, ficha de demanda extra ou outro) enquanto a ficha está em andamento. */
  async removeAnexo(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const canAccess = await userCanAccessFdsAprovadasModule(req.user.id, req.user.isAdmin);
      if (!canAccess) throw createError('Sem permissão para remover anexos', 403);

      const id = String(req.params.id || '').trim();
      const anexoId = String(req.params.anexoId || '').trim();
      if (!id || !anexoId) throw createError('ID inválido', 400);

      const row = await prisma.demandSheetApproval.findUnique({
        where: { id },
        select: { id: true, status: true, anexos: true, purchaseStatus: true },
      });
      if (!row) throw createError('Ficha de demanda não encontrada', 404);
      if (row.status !== 'APPROVED') {
        throw createError('Somente fichas aprovadas permitem remover anexos nesta etapa', 400);
      }
      if (row.purchaseStatus === 'FINISHED' || row.purchaseStatus === 'CANCELLED') {
        throw createError('Ficha finalizada ou cancelada não pode mais ser alterada.', 400);
      }

      type AnexoRow = { id?: string; kind?: string };
      const list: AnexoRow[] = Array.isArray(row.anexos) ? (row.anexos as AnexoRow[]) : [];
      const target = list.find((a) => a?.id === anexoId);
      if (!target) throw createError('Anexo não encontrado', 404);
      if (target.kind === 'orcamento') {
        throw createError('O orçamento não pode ser removido.', 400);
      }

      const updated = await prisma.demandSheetApproval.update({
        where: { id },
        data: {
          anexos: list.filter((a) => a !== target) as unknown as Prisma.InputJsonValue,
        },
        include: includeDefault,
      });
      return res.json({ success: true, data: serializeRow(updated) });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao remover anexo' });
    }
  }

  /** Vincula arquivo a um anexo pendente (da planilha) ou adiciona um anexo novo. */
  async uploadAnexo(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const id = String(req.params.id || '').trim();
      if (!id) throw createError('ID inválido', 400);

      const existing = await prisma.demandSheetApproval.findUnique({
        where: { id },
        select: {
          id: true,
          externalId: true,
          anexos: true,
          status: true,
          createdBy: true,
          purchaseStatus: true,
        },
      });
      if (!existing) throw createError('Ficha de demanda não encontrada', 404);

      if (!req.user.isAdmin) {
        const accessWhere = await listWhereForUser(req.user.id, false);
        const visible = await prisma.demandSheetApproval.findFirst({
          where: { AND: [{ id }, accessWhere] },
          select: { id: true },
        });
        if (!visible) {
          const hasCompras = await userCanAccessFdsAprovadasModule(req.user.id, false);
          if (!(hasCompras && existing.status === 'APPROVED')) {
            throw createError('Ficha de demanda não encontrada', 404);
          }
        }
      }

      const file = (req.file || (Array.isArray(req.files) ? req.files[0] : undefined)) as
        | Express.Multer.File
        | undefined;
      if (!file?.buffer?.length) throw createError('Selecione um arquivo', 400);

      const anexoId = String((req.body as { anexoId?: unknown })?.anexoId ?? '').trim();
      const requestedKind = String((req.body as { kind?: unknown })?.kind ?? '').trim();
      const ocRef = String((req.body as { ocRef?: unknown })?.ocRef ?? '').trim();
      const descricao = String((req.body as { descricao?: unknown })?.descricao ?? '').trim().slice(0, 120);
      const originalName =
        fixMulterOriginalName(file.originalname) || file.originalname || 'anexo';

      const folder = `demand-sheet-approvals/${existing.externalId || existing.id}/anexos`;
      const saved = await savePersistentUpload({
        folder,
        buffer: file.buffer,
        originalName,
        mimeType: file.mimetype,
        includeSafeOriginalName: true,
      });

      type AnexoRow = {
        id?: string;
        name?: string;
        url?: string;
        kind?: string;
        sourcePath?: string;
        ocRef?: string;
        descricao?: string;
      };
      const list: AnexoRow[] = Array.isArray(existing.anexos)
        ? (existing.anexos as AnexoRow[]).map((a) => ({ ...a }))
        : [];

      let updated = false;
      if (anexoId) {
        let idx = list.findIndex((a) => a.id === anexoId);
        if (idx < 0) {
          idx = list.findIndex(
            (a) => !a.url && `${a.name || ''}-${a.sourcePath || ''}` === anexoId,
          );
        }
        if (idx < 0) {
          idx = list.findIndex(
            (a) =>
              !a.url &&
              (a.name || '').toLowerCase() ===
                (saved.originalName || originalName).toLowerCase(),
          );
        }
        if (idx >= 0) {
          list[idx] = {
            ...list[idx]!,
            id: list[idx]!.id || anexoId,
            url: saved.url,
            name: list[idx]!.name || saved.originalName || originalName,
          };
          updated = true;
        }
      }
      if (!updated && !requestedKind) {
        // Preenche o primeiro pendente sem url, se houver.
        const pendingIdx = list.findIndex((a) => !a.url);
        if (pendingIdx >= 0) {
          list[pendingIdx] = {
            ...list[pendingIdx]!,
            url: saved.url,
            name: list[pendingIdx]!.name || saved.originalName || originalName,
          };
          updated = true;
        }
      }
      if (!updated) {
        list.push({
          id: anexoId || saved.key || `anexo-${Date.now()}`,
          name: saved.originalName || originalName,
          url: saved.url,
          kind: requestedKind || 'outro',
          ...(requestedKind === 'oc' && ocRef ? { ocRef } : {}),
          ...(descricao ? { descricao } : {}),
        });
      }

      const row = await prisma.demandSheetApproval.update({
        where: { id: existing.id },
        data: { anexos: list as unknown as Prisma.InputJsonValue },
        include: includeDefault,
      });
      const advanced = await advancePurchaseStatusAutomatically(row, req.user.id);

      return res.json({
        success: true,
        data: serializeRow(advanced),
        message: 'Anexo vinculado com sucesso',
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao enviar anexo da ficha de demanda' });
    }
  }

  async createMaterialRequestFromFd(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const fdId = req.params.id;
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: fdId },
        include: { contrato: { select: { id: true, costCenterId: true } } },
      });

      if (!fd) throw createError('Ficha de demanda não encontrada', 404);
      if (fd.status !== 'APPROVED') throw createError('Ficha de demanda não está aprovada', 400);
      // FD cancelada (status de compras) não aceita pedido de material.
      if (fd.purchaseStatus === 'CANCELLED') {
        throw createError('Ficha de demanda cancelada: não é possível solicitar material por ela.', 400);
      }
      // FD do orçamento: pedido de material só com orçamento e FD trancados.
      if ((await orcamentoDaFdTrancado(fd.anexos)) === false) {
        throw createError('Tranque o orçamento e a FD antes de pedir material.', 400);
      }
      if (fd.pedidosEncerrados) throw createError('Os pedidos desta FD foram encerrados. Não é possível criar novos pedidos.', 400);

      // Itens de RM cancelada voltam a ficar disponíveis antes de checar repetição.
      const liberado = await liberarItensDeRmsCanceladas(fd);
      if (liberado) Object.assign(fd, liberado);
      const itensPedidos = parseItensPedidos(fd.itensPedidos);
      // RM informada manualmente (fluxo antigo, sem controle por item): FD inteira já pedida.
      if (itensPedidos.length === 0 && hasManualRm(fd.numMovRm)) {
        throw createError('Esta ficha de demanda já possui uma RM vinculada', 400);
      }

      const schema = z.object({
        serviceOrderId: z.string().optional(),
        items: z.array(z.object({
          fdItemKey: z.string().min(1),
          fdItem: z.string().default(''),
          fdDescricao: z.string().default(''),
          fdQuantidade: z.number().nonnegative().optional(),
          fdUnidade: z.string().default(''),
          /** "Custo estimado (40%)" do item na FD (mesmo valor da coluna da aba Ficha de demanda). */
          fdCustoEstimado40: z.number().finite().nonnegative().optional(),
          materialId: z.string().min(1),
          materialLabel: z.string().default(''),
          quantity: z.number().positive(),
          /** Unidade do pedido (padrão = unidade da FD; editável no modal). */
          unit: z.string().optional(),
          /** Detalhamento do material escrito pelo solicitante (vai para a observação do item da RM). */
          description: z.string().max(500, 'Detalhamento com no máximo 500 caracteres').optional(),
        })).min(1, 'Informe pelo menos um item'),
        /** Observação da engenharia no pedido (vai para a RM e para o Histórico da OC no mapa). Limite = Histórico da OC. */
        observacao: z.string().max(500, 'Observação com no máximo 500 caracteres').optional(),
      });

      const body = schema.parse(req.body);
      const observacaoPedido = (body.observacao || '').trim();

      // Rascunhos antigos guardavam o ID do material de construção; a RM usa o espelho de engenharia (`CM-{id}`).
      const idsInformados = [...new Set(body.items.map((i) => i.materialId))];
      const engExistentes = await prisma.engineeringMaterial.findMany({
        where: { id: { in: idsInformados } },
        select: { id: true },
      });
      const idsSemEng = idsInformados.filter((id) => !engExistentes.some((e) => e.id === id));
      if (idsSemEng.length > 0) {
        const espelhos = await prisma.engineeringMaterial.findMany({
          where: { sinapiCode: { in: idsSemEng.map((id) => `CM-${id}`) } },
          select: { id: true, sinapiCode: true },
        });
        const engPorConstrucao = new Map(espelhos.map((e) => [e.sinapiCode.slice(3), e.id]));
        for (const item of body.items) {
          const engId = engPorConstrucao.get(item.materialId);
          if (engId) item.materialId = engId;
        }
      }

      // Agrupa os materiais por item da FD.
      type ItemFd = {
        fdItem: string;
        descricao: string;
        fdQuantidade?: number;
        fdUnidade: string;
        fdCustoEstimado40?: number;
        materiais: { materialId: string; materialLabel: string; quantity: number; unit: string; detalhamento?: string }[];
      };
      const porItemFd = new Map<string, ItemFd>();
      for (const item of body.items) {
        const atual = porItemFd.get(item.fdItemKey) ?? {
          fdItem: item.fdItem || item.fdItemKey,
          descricao: item.fdDescricao,
          fdQuantidade: item.fdQuantidade,
          fdUnidade: item.fdUnidade.trim(),
          fdCustoEstimado40: item.fdCustoEstimado40,
          materiais: [],
        };
        atual.materiais.push({
          materialId: item.materialId,
          materialLabel: item.materialLabel,
          quantity: item.quantity,
          unit: (item.unit || '').trim() || item.fdUnidade.trim(),
          ...(item.description?.trim() ? { detalhamento: item.description.trim() } : {}),
        });
        porItemFd.set(item.fdItemKey, atual);
      }

      // A FD pode ser pedida em partes, mas cada item é pedido de forma integral, uma única vez.
      // Pedido de RM enviada para correção não conta: o item pode ser pedido de novo pela FD.
      const emCorrecao = await indicesPedidosEmCorrecao(itensPedidos);
      // Pedido de item reaberto pelo gestor também não trava: o item pode ser complementado em nova RM.
      const jaPedidos = new Set(
        itensPedidos.filter((p, idx) => !emCorrecao.has(idx) && !p.reaberto).map((p) => p.fdItemKey)
      );
      // Última reabertura de cada item: o pedido novo fica marcado como complemento.
      const reaberturaPorKey = new Map<string, FdItemReabertura>();
      for (const p of itensPedidos) {
        if (!p.reaberto) continue;
        const atual = reaberturaPorKey.get(p.fdItemKey);
        if (!atual || p.reaberto.em > atual.em) reaberturaPorKey.set(p.fdItemKey, p.reaberto);
      }
      const repetidos = [...porItemFd.entries()].filter(([key]) => jaPedidos.has(key)).map(([, it]) => it.fdItem);
      if (repetidos.length > 0) {
        throw createError(`Itens da FD já solicitados em pedido anterior: ${repetidos.join(', ')}`, 409);
      }

      // 1:N ou unidade alterada não dá para conferir — fica marcado para o gestor (alertas).
      // A quantidade pode ficar acima ou abaixo da FD: abaixo, a tela só avisa (não trava o envio).
      const alertasPorItem = new Map<string, string[]>();
      for (const [key, it] of porItemFd) {
        const alertas: string[] = [];
        if (it.materiais.length > 1) alertas.push('1:N');
        if (it.materiais.some((m) => m.unit !== it.fdUnidade)) alertas.push('unidade');
        alertasPorItem.set(key, alertas);
      }


      // A RM sai com a OS do orçamento/FD — nunca com "a OS mais recente do contrato".
      const resolvedServiceOrderId =
        body.serviceOrderId || (await osDoOrcamentoDaFd(fd.anexos, fd.contrato.costCenterId, fd.contrato.id)) || undefined;

      const demandSheetAttachments = (Array.isArray(fd.anexos) ? fd.anexos : [])
        .filter((a: any) => !isOrcamentoRefAnexo(a) && a?.url)
        .map((a: any) => ({ url: String(a.url), name: String(a.name || 'Anexo') }));

      // A RM (fluxo de produção, não alterar) exige material único por linha: junta o mesmo material
      // de vários itens da FD em uma linha só, somando quantidades e juntando as observações.
      const linhasRm = new Map<string, { quantity: number; unit: string; notes: string[] }>();
      for (const item of body.items) {
        const unit = (item.unit || '').trim();
        const atual = linhasRm.get(item.materialId);
        if (!atual) {
          linhasRm.set(item.materialId, { quantity: item.quantity, unit, notes: item.description?.trim() ? [item.description.trim()] : [] });
          continue;
        }
        if (atual.unit !== unit) {
          throw createError(
            `O mesmo material foi associado com unidades diferentes (${atual.unit || '—'} e ${unit || '—'}). Use a mesma unidade para ele neste pedido.`,
            400
          );
        }
        atual.quantity += item.quantity;
        if (item.description?.trim()) atual.notes.push(item.description.trim());
      }

      const materialRequestService = new MaterialRequestService();
      const rm = await materialRequestService.createMaterialRequest({
        requestedBy: req.user.id,
        costCenterId: fd.contrato.costCenterId,
        serviceOrderId: resolvedServiceOrderId,
        serviceOrder: fd.obra || undefined,
        obra: fd.obra || undefined,
        description: `Pedido de material da ${fd.codFichaDemanda}`,
        demandSheet: fd.codFichaDemanda,
        demandSheetAttachments: demandSheetAttachments.length > 0 ? demandSheetAttachments : undefined,
        priority: 'MEDIUM',
        items: [...linhasRm.entries()].map(([materialId, linha]) => ({
          materialId,
          quantity: linha.quantity,
          notes: linha.notes.join(' | ') || undefined,
        })),
      });

      // Observação da engenharia: campo próprio (fora da descrição, que aparece nas listas).
      if (observacaoPedido) {
        try {
          await prisma.$executeRaw`UPDATE "material_requests" SET "observacaoSolicitante" = ${observacaoPedido} WHERE "id" = ${rm.id}`;
        } catch (err) {
          console.warn('[DemandSheetApproval] Falha ao gravar a observação do pedido na RM:', err);
        }
      }

      // Unidade escolhida no modal (padrão = unidade da FD). A RM grava a do cadastro; ajusta só os itens desta RM.
      for (const [materialId, linha] of linhasRm) {
        if (!linha.unit) continue;
        try {
          await prisma.materialRequestItem.updateMany({
            where: { materialRequestId: rm.id, materialId, unit: { not: linha.unit } },
            data: { unit: linha.unit },
          });
        } catch (err) {
          console.warn('[DemandSheetApproval] Falha ao ajustar unidade do item da RM:', err);
        }
      }

      const requestedAt = new Date().toISOString();
      const novos: FdItemPedido[] = [];
      for (const [key, it] of porItemFd) {
        novos.push({
          fdItemKey: key,
          fdItem: it.fdItem,
          descricao: it.descricao,
          requestNumber: rm.requestNumber,
          materialRequestId: rm.id,
          requestedAt,
          requestedBy: req.user.id,
          quantidade: it.materiais.reduce((acc, m) => acc + m.quantity, 0),
          quantidadeFd: it.fdQuantidade ?? null,
          unidadeFd: it.fdUnidade,
          quantidadeNaUnidadeFd: it.materiais
            .filter((m) => m.unit === it.fdUnidade)
            .reduce((acc, m) => acc + m.quantity, 0),
          materiais: it.materiais,
          alertas: alertasPorItem.get(key) ?? [],
          ...(reaberturaPorKey.has(key) ? { complemento: reaberturaPorKey.get(key) } : {}),
          ...(it.fdCustoEstimado40 != null ? { custoEstimado40: Math.round(it.fdCustoEstimado40 * 100) / 100 } : {}),
        });
      }
      const itensAtualizados = [...itensPedidos, ...novos];
      const rmsAnteriores = itensPedidos.length > 0 ? fd.numMovRm.split(',').map((s) => s.trim()).filter(Boolean) : [];

      // idMovRm é o ID de movimento do TOTVS (informado na aprovação); o ID interno da RM não vai para ele.
      await prisma.demandSheetApproval.update({
        where: { id: fdId },
        data: {
          itensPedidos: itensAtualizados as unknown as Prisma.InputJsonValue,
          numMovRm: [...rmsAnteriores, rm.requestNumber].join(', '),
        },
      });

      return res.json({
        success: true,
        data: {
          requestNumber: rm.requestNumber,
          materialRequestId: rm.id,
          itensPedidos: await itensPedidosComCorrecao(itensAtualizados),
        },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (e instanceof z.ZodError) {
        return res.status(400).json({ error: e.errors[0]?.message || 'Dados inválidos' });
      }
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: (e as Error)?.message || 'Erro ao criar requisição de material' });
    }
  }

  /**
   * Associação itens da FD → materiais de uma RM criada pela FD (detalhe da RM na aprovação).
   * Retorna `null` quando a RM não veio da FD — a tela de aprovação segue igual.
   */
  async getFdAssociationByMaterialRequest(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const rmId = String(req.params.materialRequestId || '').trim();
      if (!rmId) throw createError('ID inválido', 400);

      const selectFd = {
        id: true,
        codFichaDemanda: true,
        obra: true,
        itensPedidos: true,
        anexos: true,
        contratoId: true,
        contrato: { select: { costCenterId: true, name: true } },
      } as const;
      // Caminho rápido: a RM da FD guarda o código da FD (índice em codFichaDemanda); evita varrer o JSON de todas as FDs.
      const rm = await prisma.materialRequest.findUnique({ where: { id: rmId }, select: { demandSheet: true } });
      const codFd = String(rm?.demandSheet || '').trim();
      let fd = codFd
        ? (
            await prisma.demandSheetApproval.findMany({
              where: { codFichaDemanda: codFd },
              select: selectFd,
              take: 5,
            })
          ).find((f) => parseItensPedidos(f.itensPedidos).some((i) => i.materialRequestId === rmId)) ?? null
        : null;
      if (!fd && codFd) {
        fd = await prisma.demandSheetApproval.findFirst({
          where: { itensPedidos: { array_contains: [{ materialRequestId: rmId }] } },
          select: selectFd,
        });
      }
      if (!fd) return res.json({ success: true, data: null });

      const itens = parseItensPedidos(fd.itensPedidos).filter((i) => i.materialRequestId === rmId);
      const orcRef = extractOrcamentoRefFromAnexos(fd.anexos);
      let cotacaoEmpreitaPreenchida: boolean | null = null;
      // Mapa chave → { etapa, custoOrcamento } extraído do orçamento para enriquecer os itens.
      const insumoInfo = new Map<string, { etapa: string; custoOrcamento: number }>();
      if (orcRef?.centroCustoId && orcRef?.orcamentoId) {
        try {
          const arquivo = await orcamentoService.readOrcamentoFile(orcRef.centroCustoId, orcRef.orcamentoId);
          cotacaoEmpreitaPreenchida = arquivo ? cotacaoEmpreitaPreenchida_(arquivo.sessaoOrcamento) : null;
          if (arquivo) {
            const sessao = arquivo.sessaoOrcamento && typeof arquivo.sessaoOrcamento === 'object'
              ? arquivo.sessaoOrcamento as Record<string, unknown>
              : null;
            const quantidades = sessao?.quantidadesPorItem && typeof sessao.quantidadesPorItem === 'object'
              ? sessao.quantidadesPorItem as Record<string, number>
              : {};
            const servicos = Array.isArray(arquivo.servicos) ? arquivo.servicos : [];
            for (const svc of servicos) {
              const s = svc as { nome?: string; subtitulos?: unknown[] };
              const etapa = String(s.nome || '').trim();
              for (const sub of Array.isArray(s.subtitulos) ? s.subtitulos : []) {
                const sb = sub as { itens?: unknown[] };
                for (const it of Array.isArray(sb.itens) ? sb.itens : []) {
                  const item = it as { chave?: string; precoUnitario?: number; analiticoLinhas?: unknown[] };
                  const chave = String(item.chave || '').trim();
                  if (!chave) continue;
                  const qtdComp = Number(quantidades[chave]) || 0;
                  // Composição em si (fdItemKey pode ser a chave da composição).
                  const puComp = Number(item.precoUnitario) || 0;
                  insumoInfo.set(chave, { etapa, custoOrcamento: qtdComp * puComp });
                  // Insumos do analítico: fdItemKey = "${chave}|insumo|${i}".
                  // Usa ln.total (contribuição unitária já salva) quando disponível — mesmo
                  // cálculo de contribuicoesLinhasAnalitico no frontend.
                  const linhas = Array.isArray(item.analiticoLinhas) ? item.analiticoLinhas : [];
                  for (let i = 0; i < linhas.length; i++) {
                    const ln = linhas[i] as { precoUnitario?: number; quantidade?: number; total?: number; oficial?: boolean };
                    const totalSalvo = Number(ln.total) || 0;
                    const quantBase = Number(ln.quantidade) || 0;
                    const precoSalvo = Number(ln.precoUnitario) || 0;
                    const totalUnitario = totalSalvo > 0 ? totalSalvo : (quantBase > 0 ? precoSalvo * quantBase : 0);
                    const insumoKey = `${chave}|insumo|${i}`;
                    insumoInfo.set(insumoKey, { etapa, custoOrcamento: totalUnitario * qtdComp });
                  }
                }
              }
            }
          }
        } catch {
          cotacaoEmpreitaPreenchida = null;
        }
      }
      const pct = orcRef?.fichaDemandaPct || 40;
      // "Custo estimado (40%)" do item = valor exibido na aba Ficha de demanda (espelhado por insumo).
      const custo40PorItem = custoEstimado40PorItemEspelhado(fd.anexos) ?? {};
      const itensEnriquecidos = itens.map((it) => {
        const info = insumoInfo.get(it.fdItemKey);
        // Prioriza o espelho atual da FD; senão, o valor gravado no item quando a RM foi criada.
        const espelho = custo40PorItem[it.fdItemKey];
        const custo40 = Number.isFinite(espelho) ? espelho : it.custoEstimado40;
        return {
          ...it,
          etapa: info?.etapa || '',
          custoEstimado40: custo40 != null && Number.isFinite(custo40) ? custo40 : null,
        };
      });
      return res.json({
        success: true,
        data: {
          fdId: fd.id,
          codFichaDemanda: fd.codFichaDemanda,
          obra: fd.obra,
          itens: itensEnriquecidos,
          orcamentoId: orcRef?.orcamentoId || null,
          contratoId: fd.contratoId || null,
          contratoNome: fd.contrato?.name || null,
          centroCustoId: orcRef?.centroCustoId || fd.contrato?.costCenterId || null,
          cotacaoEmpreitaPreenchida,
          fichaDemandaPct: pct,
          fdArquivo: arquivoDaFichaDemanda(fd.anexos),
        },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao buscar associação da FD' });
    }
  }

  /**
   * Resumo do que já foi pedido da FD: itens, materiais e quantidades, RM e as OCs vinculadas
   * (com IdMov do TOTVS quando já enviada). Só leitura — não altera RM nem OC.
   */
  async getPedidosResumo(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const fdId = String(req.params.id || '').trim();
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: fdId },
        select: { id: true, codFichaDemanda: true, itensPedidos: true },
      });
      if (!fd) throw createError('Ficha de demanda não encontrada', 404);

      const itens = parseItensPedidos(fd.itensPedidos);
      const rmIds = [...new Set(itens.map((i) => i.materialRequestId).filter(Boolean))];
      const rms = rmIds.length
        ? await prisma.materialRequest.findMany({
            where: { id: { in: rmIds } },
            select: {
              id: true,
              requestNumber: true,
              status: true,
              items: {
                select: {
                  materialId: true,
                  quantity: true,
                  unit: true,
                  material: { select: { name: true, description: true } },
                },
              },
            },
          })
        : [];
      const rmPorId = new Map(rms.map((rm) => [rm.id, rm]));
      const itensOc = await itensOcPorRmMaterial(rmIds);
      // Pago = OC validada pelo compras no G4 (Anexar Nota Fiscal ou Finalizada), pelo IdMov.
      const validadasG4 = await idMovsValidadosComprasG4();
      // Fase G3/G4 do Fluig de cada OC enviada ao TOTVS (espelho; só leitura).
      const idMovs = new Set<number>();
      for (const lista of itensOc.values()) {
        for (const { oc } of lista) if (oc.totvsIdMov != null) idMovs.add(oc.totvsIdMov);
      }
      const fasesFluig = await fasesFluigDasOcs([...idMovs]).catch(() => new Map<number, FluigOcFase>());

      // Quanto cada item da FD pediu de cada material na mesma RM (base do rateio do valor pago).
      const pedidoPorRmMaterial = new Map<string, number>();
      for (const p of itens) {
        for (const m of p.materiais) {
          const k = `${p.materialRequestId}|${m.materialId}`;
          pedidoPorRmMaterial.set(k, (pedidoPorRmMaterial.get(k) || 0) + m.quantity);
        }
      }

      const resumo = itens.map((it) => {
        const rm = rmPorId.get(it.materialRequestId);
        const ocsDoMaterial = (materialId: string, quantidadeItem: number) => {
          const k = `${it.materialRequestId}|${materialId}`;
          const linhas = itensOc.get(k) ?? [];
          const pedidoTotal = pedidoPorRmMaterial.get(k) || 0;
          const fator = pedidoTotal > 0 && quantidadeItem > 0 ? quantidadeItem / pedidoTotal : 1;
          const vistos = new Set<string>();
          return linhas
            .map((x) => x.oc)
            .filter((po) => (vistos.has(po.id) ? false : (vistos.add(po.id), true)))
            .map((po) => {
              const pago =
                po.totvsIdMov != null &&
                po.status !== 'CANCELLED' &&
                po.status !== 'REJECTED' &&
                validadasG4.has(po.totvsIdMov);
              const linhasDaOc = linhas.filter((x) => x.oc.id === po.id);
              const valorMaterial = linhasDaOc.reduce((s, x) => s + x.total, 0);
              const qtdMaterial = linhasDaOc.reduce((s, x) => s + x.quantidade, 0);
              const fase = po.totvsIdMov != null ? fasesFluig.get(po.totvsIdMov) : undefined;
              return {
                ocId: po.id,
                orderNumber: po.orderNumber,
                // Custo deste material na OC rateado para o item da FD (previsto, pago ou não).
                valorOc: Math.round(valorMaterial * fator * 100) / 100,
                quantidadeOc: Math.round(qtdMaterial * fator * 10000) / 10000,
                fluigFase: fase ?? null,
                status: po.status,
                totvsIdMov: po.totvsIdMov,
                totvsNumMovimento: po.totvsNumMovimento,
                pago,
                // Valor deste material nesta OC, rateado para o item da FD; só quando validado no G4.
                valorPago: pago ? Math.round(valorMaterial * fator * 100) / 100 : null,
              };
            });
        };
        // Registros antigos não guardavam os materiais: usa os itens da própria RM.
        const materiais = it.materiais.length
          ? it.materiais
          : (rm?.items ?? []).map((ri) => ({
              materialId: ri.materialId,
              materialLabel: ri.material?.name || ri.material?.description || '',
              quantity: Number(ri.quantity),
              unit: ri.unit,
            }));
        return {
          fdItemKey: it.fdItemKey,
          fdItem: it.fdItem,
          descricao: it.descricao,
          quantidadeFd: it.quantidadeFd,
          unidadeFd: it.unidadeFd,
          alertas: it.alertas,
          requestedAt: it.requestedAt,
          rm: rm
            ? { id: rm.id, requestNumber: rm.requestNumber, status: rm.status }
            : { id: it.materialRequestId, requestNumber: it.requestNumber, status: null },
          materiais: materiais.map((m) => ({ ...m, ocs: ocsDoMaterial(m.materialId, m.quantity) })),
          // Histórico das correções feitas na RM para este item (quem, quando, o que mudou).
          correcoes: it.correcoes ?? [],
        };
      });

      // Conferência do custo real: soma das OCs pagas (validadas no G4) da FD, cada OC uma vez, pelo total da OC.
      const ocsPagasPorId = new Map<string, { orderNumber: string; totvsIdMov: number; valor: number }>();
      for (const lista of itensOc.values()) {
        for (const { oc } of lista) {
          if (oc.totvsIdMov == null || oc.status === 'CANCELLED' || oc.status === 'REJECTED') continue;
          if (!validadasG4.has(oc.totvsIdMov) || ocsPagasPorId.has(oc.id)) continue;
          ocsPagasPorId.set(oc.id, { orderNumber: oc.orderNumber, totvsIdMov: oc.totvsIdMov, valor: oc.amountToPay });
        }
      }
      const ocsPagas = [...ocsPagasPorId.values()].sort((a, b) => a.orderNumber.localeCompare(b.orderNumber));
      const totalOcsPagas = Math.round(ocsPagas.reduce((s, o) => s + o.valor, 0) * 100) / 100;

      return res.json({
        success: true,
        data: { codFichaDemanda: fd.codFichaDemanda, itens: resumo, ocsPagas, totalOcsPagas },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao buscar resumo dos pedidos da FD' });
    }
  }

  /**
   * Obra da OS (detalhes da OS em Contratos): a informada ao iniciar/importar o orçamento vinculado
   * à OS (e aos aditivos). Orçamento antigo sem obra usa a obra das FDs geradas dele. Só leitura.
   */
  async obrasPorOrcamento(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const pleitoId = String(req.query.pleitoId ?? '').trim();
      const serviceOrderId = String(req.query.serviceOrderId ?? '').trim();
      let ids = String(req.query.ids ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 50);
      let centroCustoId = '';
      if (pleitoId || serviceOrderId) {
        // OS do contrato pelo id, ou a mais recente da ordem de serviço (formulário de RM).
        const selectOs = {
          obra: true,
          linkedOrcamentoId: true,
          budgetAdditives: true,
          updatedContract: { select: { costCenterId: true } },
        } as const;
        const os = pleitoId
          ? await prisma.pleito.findUnique({ where: { id: pleitoId }, select: selectOs })
          : await prisma.pleito.findFirst({
              where: { serviceOrderId },
              orderBy: { createdAt: 'desc' },
              select: selectOs,
            });
        // Obra informada no cadastro da OS tem prioridade.
        const obraDaOs = String(os?.obra || '').trim();
        if (obraDaOs) {
          return res.json({ success: true, data: [{ orcamentoId: '', codFichaDemanda: '', obra: obraDaOs }] });
        }
        const aditivos = Array.isArray(os?.budgetAdditives)
          ? (os!.budgetAdditives as Array<{ orcamentoId?: unknown }>).map((a) => String(a?.orcamentoId || ''))
          : [];
        ids = [...new Set([os?.linkedOrcamentoId || '', ...aditivos].map((x) => x.trim()).filter(Boolean))];
        centroCustoId = os?.updatedContract?.costCenterId || '';
      }
      if (!ids.length) return res.json({ success: true, data: [] });

      // Obra do próprio orçamento (índice de orçamentos do centro de custo).
      const obraDoOrcamento = new Map<string, string>();
      if (centroCustoId) {
        try {
          const index = await orcamentoService.getIndex(centroCustoId);
          for (const o of index.orcamentos) {
            const obra = String(o.obra || '').trim();
            if (obra && ids.includes(o.id)) obraDoOrcamento.set(o.id, obra);
          }
        } catch {
          /* sem índice: usa a obra das FDs */
        }
      }
      if (ids.every((id) => obraDoOrcamento.has(id))) {
        return res.json({
          success: true,
          data: ids.map((id) => ({ orcamentoId: id, codFichaDemanda: '', obra: obraDoOrcamento.get(id)! })),
        });
      }
      const fds = await prisma.demandSheetApproval.findMany({
        where: { status: { not: 'CANCELLED' } },
        select: { codFichaDemanda: true, obra: true, anexos: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      // Orçamentos sem obra própria (antigos): obra das FDs geradas deles.
      const wanted = new Set(ids.filter((id) => !obraDoOrcamento.has(id)));
      const daFd = fds
        .map((fd) => {
          const ref = extractOrcamentoRefFromAnexos(fd.anexos);
          return ref && wanted.has(ref.orcamentoId)
            ? { orcamentoId: ref.orcamentoId, codFichaDemanda: fd.codFichaDemanda, obra: fd.obra?.trim() || '' }
            : null;
        })
        .filter((x): x is { orcamentoId: string; codFichaDemanda: string; obra: string } => !!x && !!x.obra);
      const data = [
        ...[...obraDoOrcamento].map(([orcamentoId, obra]) => ({ orcamentoId, codFichaDemanda: '', obra })),
        ...daFd,
      ];
      return res.json({ success: true, data });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao buscar a obra das FDs' });
    }
  }

  /** IDs das RMs criadas pela Ficha de Demanda — usado só para exibir a etiqueta "FD" na lista de RMs. */
  async listFdMaterialRequestIds(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const rows = await prisma.demandSheetApproval.findMany({
        where: { NOT: { itensPedidos: { equals: [] } } },
        select: { itensPedidos: true },
      });
      const ids = new Set<string>();
      for (const row of rows) {
        for (const it of parseItensPedidos(row.itensPedidos)) {
          if (it.materialRequestId) ids.add(it.materialRequestId);
        }
      }
      return res.json({ success: true, data: [...ids] });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao listar RMs da FD' });
    }
  }

  /** Código que a FD do orçamento vai receber (prévia do formulário de lançamento). Só leitura. */
  async getProximoCodigo(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const contratoId = String(req.query.contratoId || '').trim();
      const base = String(req.query.base || '').trim();
      const fdId = String(req.query.fdId || '').trim();
      if (fdId) {
        const fd = await prisma.demandSheetApproval.findUnique({
          where: { id: fdId },
          select: { codFichaDemanda: true, status: true },
        });
        if (fd && fd.status !== 'CANCELLED') {
          return res.json({ success: true, data: { codigo: fd.codFichaDemanda, existente: true } });
        }
      }
      if (!contratoId || !base) throw createError('Informe o contrato e a OS', 400);
      const codigo = await proximoCodigoFd(contratoId, base);
      return res.json({ success: true, data: { codigo, existente: false } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao gerar o código da FD' });
    }
  }

  /** Se o usuário pode cancelar esta FD (administrador ou gestor do contrato). Só leitura. */
  async getPodeCancelar(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: String(req.params.id || '').trim() },
        select: { contratoId: true },
      });
      if (!fd) throw createError('Ficha de demanda não encontrada', 404);
      const podeCancelar = await podeCancelarFd(req.user.id, req.user.isAdmin, fd.contratoId);
      return res.json({ success: true, data: { podeCancelar } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao verificar permissão de cancelamento' });
    }
  }

  /** Nome do orçamento que gerou a FD (detalhes da FD). Só leitura. */
  async getOrcamentoDaFd(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: String(req.params.id || '').trim() },
        select: { anexos: true },
      });
      if (!fd) throw createError('Ficha de demanda não encontrada', 404);

      const ref = extractOrcamentoRefFromAnexos(fd.anexos);
      if (!ref) return res.json({ success: true, data: null });

      let nome: string | null = null;
      let osNumeroPasta: string | null = null;
      let osTemporaria = false;
      let osCodigo: string | null = null;
      try {
        const index = await orcamentoService.getIndex(ref.centroCustoId);
        const entry = index.orcamentos.find((o) => o.id === ref.orcamentoId);
        nome = entry?.nome ?? null;
        // OS e nº da pasta informados na importação do orçamento (mesmo formato do orçamento: "OS - Nº123").
        const os = String(entry?.osCodigo || '').trim();
        osCodigo = os || null;
        const pasta = String(entry?.numeroPasta || '').trim();
        osNumeroPasta = os && pasta ? `${os} - Nº${pasta}` : os || pasta || null;
        osTemporaria = entry?.osTemporaria === true;
      } catch {
        nome = null;
      }
      return res.json({
        success: true,
        data: { nome, osNumeroPasta, osCodigo, osTemporaria, orcamentoId: ref.orcamentoId, centroCustoId: ref.centroCustoId },
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao buscar orçamento da FD' });
    }
  }

  /**
   * Custo real dos itens da FD a partir das OCs validadas pelo compras no G4 (Anexar Nota Fiscal ou Finalizada).
   * Cada material do item usa a quantidade e o valor unitário da OC. Se a RM juntou o mesmo material de
   * vários itens da FD, o que foi comprado é rateado pela quantidade pedida em cada item. Só leitura.
   */
  async getCustosReais(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);
      const fd = await prisma.demandSheetApproval.findUnique({
        where: { id: String(req.params.id || '').trim() },
        select: { itensPedidos: true },
      });
      if (!fd) throw createError('Ficha de demanda não encontrada', 404);

      const itens = await calcularCustosReaisFd(fd.itensPedidos);
      return res.json({ success: true, data: { itens } });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      return res.status(500).json({ error: 'Erro ao calcular custos reais da FD' });
    }
  }

  /** Contratos com Liberado para vincular na FD. */
  async listContratoOptions(req: AuthRequest, res: Response) {
    try {
      if (!req.user) throw createError('Usuário não autenticado', 401);

      const access = await getLiberadoContractAccessForUser(req.user.id, req.user.isAdmin);
      if (access.filter === 'none') {
        return res.json({ success: true, data: [] });
      }

      const search = String(req.query.search ?? '').trim();
      const where: {
        id?: { in: string[] };
        OR?: Array<{ name: { contains: string; mode: 'insensitive' }; } | { number: { contains: string; mode: 'insensitive' } }>;
      } = {};
      if (access.filter === 'ids') {
        where.id = { in: access.ids };
      }
      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { number: { contains: search, mode: 'insensitive' } },
        ];
      }

      const rows = await prisma.contract.findMany({
        where,
        orderBy: [{ name: 'asc' }, { number: 'asc' }],
        select: { id: true, name: true, number: true },
      });

      return res.json({
        success: true,
        data: rows.map((row) => ({
          id: row.id,
          name: row.name.trim() || row.number,
          number: row.number,
        })),
      });
    } catch (e: unknown) {
      const err = e as { statusCode?: number; message?: string };
      if (err?.statusCode) {
        return res.status(err.statusCode).json({ error: err.message || 'Erro' });
      }
      return res.status(500).json({ error: 'Erro ao listar contratos' });
    }
  }
}
