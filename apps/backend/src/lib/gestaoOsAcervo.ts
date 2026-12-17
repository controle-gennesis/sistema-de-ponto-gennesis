import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  GestaoOsAccessContext,
  isGestaoOsManager,
  workOrderVisibilityWhere
} from './gestaoOsAccess';
import { canOpenGestaoOsFile, loadFileAccessRecord, normalizeGestaoOsFileUrl } from './gestaoOsFileAccess';
import { loadUserScopeBuildingIds } from './gestaoOsScope';

/**
 * Acervo digital das OS (POC 2.9, req 31 e 33): lista única de documentos vindos de várias fontes
 * (anexos da OS, fotos e assinaturas da execução, orçamentos, propostas e documentos de imóveis/ativos),
 * com filtros combinados. Monta a lista na hora, sem tabela própria. Respeita a abrangência do usuário
 * (req 06) e o nível de acesso por arquivo (req 32).
 */

export type AcervoSource = 'OS' | 'EXECUCAO' | 'ORCAMENTO' | 'PROPOSTA' | 'IMOVEL';

export type AcervoItem = {
  id: string;
  source: AcervoSource;
  /** Chave do tipo do documento (para filtrar) e o rótulo para a tela. */
  tipo: string;
  tipoLabel: string;
  name: string;
  url: string;
  mimeType: string | null;
  osId: string | null;
  osNumber: number | null;
  /** Demanda/processo: origem da OS e empenho ligado. */
  processo: string | null;
  buildingId: string | null;
  buildingName: string | null;
  unitId: string | null;
  unitName: string | null;
  providerId: string | null;
  providerName: string | null;
  responsavel: string | null;
  at: string | null;
  /** Restrito pelo cadeado (req 32) e se quem consulta pode abrir. */
  restricted: boolean;
  canOpen: boolean;
};

export type AcervoFilters = {
  q?: string;
  os?: string;
  buildingId?: string;
  unitId?: string;
  providerId?: string;
  tipo?: string;
  responsavel?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

const ORIGIN_LABEL: Record<string, string> = {
  REQUEST: 'Chamado',
  SAC: 'SAC',
  UNPLANNED: 'Não planejada',
  PLANTAO: 'Plantão'
};

const OS_TYPE_LABEL: Record<string, string> = {
  ART: 'ART',
  CAT: 'CAT',
  LICENCA: 'Licença',
  TECNICO: 'Documento técnico'
};

const DOC_KIND_LABEL: Record<string, string> = {
  MANUAL: 'Manual',
  WARRANTY: 'Garantia',
  LAUDO: 'Laudo',
  ART: 'ART',
  CHECKLIST_IFSP: 'Check-list IFSP',
  MANUAL_PATRIMONIO: 'Manual de Patrimônio IFSP',
  OTHER: 'Documento do imóvel'
};

const MAX_ORDERS = 3000;

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isStoredFile = (url: unknown): url is string =>
  typeof url === 'string' && url.startsWith('/uploads/') && !url.includes('..');
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const norm = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type OsRow = Prisma.GestaoOsWorkOrderGetPayload<{
  select: {
    id: true;
    displayNumber: true;
    osNumber: true;
    origin: true;
    commitmentId: true;
    buildingId: true;
    providerId: true;
    attachments: true;
    startPhotoUrl: true;
    endPhotoUrl: true;
    safetyPhotoUrl: true;
    signatureRequesterUrl: true;
    signatureTechnicianUrl: true;
    startedAt: true;
    completedAt: true;
    closedAt: true;
    openedAt: true;
    building: { select: { id: true; name: true; branchId: true; branch: { select: { name: true } } } };
    provider: { select: { id: true; name: true; tradeName: true } };
    assignee: { select: { name: true } };
  };
}>;

/** Quem vê quais OS: gestão e visão geral veem as do escopo; os demais, só as suas. */
function visibilityWhere(access: GestaoOsAccessContext): Prisma.GestaoOsWorkOrderWhereInput {
  const scope = workOrderVisibilityWhere(access);
  if (access.isAdmin || access.canViewAll || isGestaoOsManager(access)) return scope;
  const own: Prisma.GestaoOsWorkOrderWhereInput[] = [
    { requesterId: access.userId },
    { assigneeId: access.userId },
    { teamUserIds: { array_contains: [access.userId] } }
  ];
  if (access.executorProviderId) own.push({ providerId: access.executorProviderId });
  return { AND: [scope, { OR: own }] };
}

export async function buildAcervo(access: GestaoOsAccessContext, filters: AcervoFilters) {
  const and: Prisma.GestaoOsWorkOrderWhereInput[] = [visibilityWhere(access)];
  const osNum = Number(String(filters.os ?? '').replace(/\D/g, ''));
  if (filters.os && osNum) and.push({ OR: [{ displayNumber: osNum }, { osNumber: osNum }] });
  if (filters.buildingId) and.push({ buildingId: filters.buildingId });
  if (filters.unitId) and.push({ building: { is: { branchId: filters.unitId } } });
  if (filters.providerId) and.push({ providerId: filters.providerId });

  const orders: OsRow[] = await prisma.gestaoOsWorkOrder.findMany({
    where: { AND: and },
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      origin: true,
      commitmentId: true,
      buildingId: true,
      providerId: true,
      attachments: true,
      startPhotoUrl: true,
      endPhotoUrl: true,
      safetyPhotoUrl: true,
      signatureRequesterUrl: true,
      signatureTechnicianUrl: true,
      startedAt: true,
      completedAt: true,
      closedAt: true,
      openedAt: true,
      building: { select: { id: true, name: true, branchId: true, branch: { select: { name: true } } } },
      provider: { select: { id: true, name: true, tradeName: true } },
      assignee: { select: { name: true } }
    },
    orderBy: { openedAt: 'desc' },
    take: MAX_ORDERS
  });
  const orderIds = orders.map((o) => o.id);
  const orderById = new Map(orders.map((o) => [o.id, o]));

  const commitmentIds = [...new Set(orders.map((o) => o.commitmentId).filter((x): x is string => !!x))];
  const [commitments, budgets, requests] = await Promise.all([
    commitmentIds.length
      ? prisma.contractCommitment.findMany({ where: { id: { in: commitmentIds } }, select: { id: true, number: true } })
      : Promise.resolve([]),
    orderIds.length
      ? prisma.gestaoOsBudget.findMany({
          where: { workOrderId: { in: orderIds } },
          select: { id: true, number: true, workOrderId: true, attachments: true, createdByName: true, createdAt: true }
        })
      : Promise.resolve([]),
    orderIds.length
      ? prisma.gestaoOsProposalRequest.findMany({
          where: { workOrderId: { in: orderIds } },
          select: { id: true, number: true, workOrderId: true }
        })
      : Promise.resolve([])
  ]);
  const requestIds = requests.map((r) => r.id);
  const invites = requestIds.length
    ? await prisma.gestaoOsProposalInvite.findMany({
        where: { requestId: { in: requestIds } },
        select: { id: true, requestId: true, providerName: true, providerId: true, attachments: true, answeredAt: true, answeredByName: true }
      })
    : [];
  const commitmentNumber = new Map(commitments.map((c) => [c.id, c.number]));
  const requestById = new Map(requests.map((r) => [r.id, r]));

  const items: AcervoItem[] = [];
  const unitOf = (o: OsRow | undefined) => ({
    buildingId: o?.building?.id ?? null,
    buildingName: o?.building?.name ?? null,
    unitId: o?.building?.branchId ?? null,
    unitName: o?.building?.branch?.name ?? null
  });
  const providerOf = (o: OsRow | undefined) => ({
    providerId: o?.provider?.id ?? null,
    providerName: o?.provider ? o.provider.tradeName || o.provider.name : null
  });
  const processoOf = (o: OsRow | undefined) => {
    if (!o) return null;
    const parts = [ORIGIN_LABEL[o.origin] ?? o.origin];
    const emp = o.commitmentId ? commitmentNumber.get(o.commitmentId) : null;
    if (emp) parts.push(`Empenho ${emp}`);
    return parts.join(' · ');
  };
  const push = (o: OsRow | undefined, base: Omit<AcervoItem, 'osId' | 'osNumber' | 'processo' | 'buildingId' | 'buildingName' | 'unitId' | 'unitName' | 'providerId' | 'providerName' | 'restricted' | 'canOpen'>) => {
    items.push({
      ...base,
      osId: o?.id ?? null,
      osNumber: o ? o.displayNumber : null,
      processo: processoOf(o),
      ...unitOf(o),
      ...providerOf(o),
      restricted: false,
      canOpen: true
    });
  };

  for (const o of orders) {
    asArray<{ url?: string; name?: string; mimeType?: string; docType?: string; uploadedByName?: string; uploadedAt?: string }>(
      o.attachments
    ).forEach((a, i) => {
      if (!isStoredFile(a.url)) return;
      const t = String(a.docType ?? '').toUpperCase();
      push(o, {
        id: `os:${o.id}:${i}`,
        source: 'OS',
        tipo: OS_TYPE_LABEL[t] ? t : 'ANEXO',
        tipoLabel: OS_TYPE_LABEL[t] ?? 'Anexo da OS',
        name: a.name || 'Anexo',
        url: a.url,
        mimeType: a.mimeType ?? null,
        responsavel: a.uploadedByName ?? null,
        at: a.uploadedAt ?? iso(o.openedAt)
      });
    });
    const extras: Array<[string | null, string, string, string, Date | null]> = [
      [o.startPhotoUrl, 'FOTO', 'Foto de início da execução', 'foto-inicio', o.startedAt],
      [o.endPhotoUrl, 'FOTO', 'Foto de fim da execução', 'foto-fim', o.completedAt],
      [o.safetyPhotoUrl, 'FOTO', 'Foto da segurança do trabalho', 'foto-seguranca', o.startedAt],
      [o.signatureRequesterUrl, 'ASSINATURA', 'Assinatura do solicitante', 'assinatura-solicitante', o.closedAt ?? o.completedAt],
      [o.signatureTechnicianUrl, 'ASSINATURA', 'Assinatura do técnico', 'assinatura-tecnico', o.closedAt ?? o.completedAt]
    ];
    for (const [url, tipo, label, key, when] of extras) {
      if (!isStoredFile(url)) continue;
      push(o, {
        id: `exec:${o.id}:${key}`,
        source: 'EXECUCAO',
        tipo,
        tipoLabel: tipo === 'FOTO' ? 'Foto de execução' : 'Assinatura',
        name: label,
        url,
        mimeType: null,
        responsavel: o.assignee?.name ?? null,
        at: iso(when) ?? iso(o.openedAt)
      });
    }
  }

  for (const b of budgets) {
    const o = orderById.get(b.workOrderId);
    asArray<{ url?: string; name?: string; mimeType?: string }>(b.attachments).forEach((a, i) => {
      if (!isStoredFile(a.url)) return;
      push(o, {
        id: `orc:${b.id}:${i}`,
        source: 'ORCAMENTO',
        tipo: 'ORCAMENTO',
        tipoLabel: 'Anexo de orçamento',
        name: a.name || `Orçamento ${b.number}`,
        url: a.url,
        mimeType: a.mimeType ?? null,
        responsavel: b.createdByName ?? null,
        at: iso(b.createdAt)
      });
    });
  }

  for (const inv of invites) {
    const req = requestById.get(inv.requestId);
    const o = req ? orderById.get(req.workOrderId) : undefined;
    asArray<{ url?: string; name?: string; mimeType?: string }>(inv.attachments).forEach((a, i) => {
      if (!isStoredFile(a.url)) return;
      push(o, {
        id: `prop:${inv.id}:${i}`,
        source: 'PROPOSTA',
        tipo: 'PROPOSTA',
        tipoLabel: 'Proposta da credenciada',
        name: a.name || 'Proposta',
        url: a.url,
        mimeType: a.mimeType ?? null,
        responsavel: inv.answeredByName ?? inv.providerName,
        at: iso(inv.answeredAt)
      });
    });
  }

  // Documentos de imóveis e ativos: respeita a abrangência por prédio.
  const scopeBuildings = access.isAdmin ? null : await loadUserScopeBuildingIds(access.userId);
  const canSeeProperty = access.isAdmin || access.canViewAll || isGestaoOsManager(access);
  if (canSeeProperty && !filters.os && !filters.providerId) {
    const docs = await prisma.gestaoOsDocument.findMany({
      where: {
        AND: [
          filters.buildingId ? { buildingId: filters.buildingId } : {},
          filters.unitId ? { building: { is: { branchId: filters.unitId } } } : {},
          scopeBuildings ? { buildingId: { in: scopeBuildings } } : {}
        ]
      },
      select: {
        id: true,
        kind: true,
        title: true,
        fileUrl: true,
        mimeType: true,
        createdAt: true,
        uploadedBy: { select: { name: true } },
        building: { select: { id: true, name: true, branchId: true, branch: { select: { name: true } } } }
      },
      orderBy: { createdAt: 'desc' },
      take: 3000
    });
    for (const d of docs) {
      if (!isStoredFile(d.fileUrl)) continue;
      items.push({
        id: `doc:${d.id}`,
        source: 'IMOVEL',
        tipo: d.kind,
        tipoLabel: DOC_KIND_LABEL[d.kind] ?? 'Documento do imóvel',
        name: d.title,
        url: d.fileUrl,
        mimeType: d.mimeType ?? null,
        osId: null,
        osNumber: null,
        processo: null,
        buildingId: d.building?.id ?? null,
        buildingName: d.building?.name ?? null,
        unitId: d.building?.branchId ?? null,
        unitName: d.building?.branch?.name ?? null,
        providerId: null,
        providerName: null,
        responsavel: d.uploadedBy?.name ?? null,
        at: iso(d.createdAt),
        restricted: false,
        canOpen: true
      });
    }
  }

  // Nível de acesso por arquivo (req 32): quem não pode abrir vê "Documento restrito" e não é achado pelo nome.
  await Promise.all(
    items.map(async (it) => {
      const url = normalizeGestaoOsFileUrl(it.url);
      if (!url) return;
      const rec = await loadFileAccessRecord(url);
      if (!rec?.restricted) return;
      it.restricted = true;
      it.canOpen = await canOpenGestaoOsFile(access.userId, url);
    })
  );

  // Filtros que dependem do documento (tipo, responsável, período, texto): todos se somam.
  const q = norm(filters.q);
  const resp = norm(filters.responsavel);
  const from = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : null;
  const to = filters.to ? new Date(`${filters.to}T23:59:59.999`).getTime() : null;
  const filtered = items.filter((it) => {
    if (filters.tipo && it.tipo !== filters.tipo) return false;
    if (resp && !norm(it.responsavel).includes(resp)) return false;
    const t = it.at ? new Date(it.at).getTime() : null;
    if (from !== null && (t === null || t < from)) return false;
    if (to !== null && (t === null || t > to)) return false;
    if (q) {
      const hay = [
        it.canOpen ? it.name : '',
        it.tipoLabel,
        it.osNumber ? `os ${it.osNumber} ${it.osNumber}` : '',
        it.buildingName,
        it.unitName,
        it.providerName,
        it.processo,
        it.responsavel
      ]
        .map(norm)
        .join(' | ');
      if (!q.split(/\s+/).every((word) => hay.includes(word))) return false;
    }
    return true;
  });

  filtered.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));

  // Opções dos filtros, calculadas sobre tudo o que a pessoa pode ver.
  const uniq = <T,>(list: T[], key: (x: T) => string | null, label: (x: T) => string) => {
    const m = new Map<string, string>();
    for (const x of list) {
      const k = key(x);
      if (k && !m.has(k)) m.set(k, label(x));
    }
    return [...m.entries()].map(([value, text]) => ({ value, label: text })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  };
  const facets = {
    tipos: uniq(items, (x) => x.tipo, (x) => x.tipoLabel),
    imoveis: uniq(items, (x) => x.buildingId, (x) => x.buildingName ?? ''),
    unidades: uniq(items, (x) => x.unitId, (x) => x.unitName ?? ''),
    credenciadas: uniq(items, (x) => x.providerId, (x) => x.providerName ?? '')
  };

  const pageSize = Math.min(100, Math.max(5, Number(filters.pageSize) || 25));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Number(filters.page) || 1));
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize).map((it) =>
    it.canOpen ? it : { ...it, name: 'Documento restrito', url: '', mimeType: null }
  );

  return {
    items: slice,
    total,
    page,
    pages,
    pageSize,
    totalAll: items.length,
    truncated: orders.length >= MAX_ORDERS,
    facets
  };
}
