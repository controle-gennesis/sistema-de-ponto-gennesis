import { prisma } from './prisma';
import { GestaoOsAccessContext, workOrderVisibilityWhere } from './gestaoOsAccess';
import { applyReportFilters, type GestaoOsReportFilters } from '../services/GestaoOsReportsService';
import { parseMeasurements } from './gestaoOsSchedule';

/**
 * Relatório detalhado e consolidado (POC 3, req 38). Mesmo conjunto de dados para a tela e para o Excel:
 * o servidor devolve colunas, linhas, o consolidado e os critérios usados; a exportação só grava isso.
 */

export type RelatorioTipo = 'chamados' | 'medicoes' | 'credenciadas';
type ColType = 'text' | 'number' | 'money' | 'date';
export type RelatorioColumn = { key: string; label: string; type: ColType };
type Cell = string | number | null;
export type RelatorioTable = { columns: RelatorioColumn[]; rows: Array<Record<string, Cell>> };

const STATUS_LABEL: Record<string, string> = {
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
const ORIGIN_LABEL: Record<string, string> = {
  REQUEST: 'Chamado',
  SAC: 'SAC da localidade',
  UNPLANNED: 'Ocorrência não planejada',
  PLANTAO: 'Plantão 24h'
};
const PRIORITY_LABEL: Record<string, string> = { LOW: 'Baixa', MEDIUM: 'Média', HIGH: 'Alta', CRITICAL: 'Crítica', URGENT: 'Urgente' };
const MEASURE_LABEL: Record<string, string> = { PENDING: 'Aguardando aprovação', APPROVED: 'Aprovada', REJECTED: 'Rejeitada' };
const OPEN_STATUSES = ['OPEN', 'UNDER_REVIEW', 'APPROVED', 'SAFETY_CHECK', 'IN_PROGRESS', 'WAITING_PARTS', 'REWORK'];
const DONE_STATUSES = ['COMPLETED', 'CLOSED'];

const money = (n: number) => Math.round(n * 100) / 100;
const TZ = 'America/Fortaleza';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Data (AAAA-MM-DD) no horário de Natal/RN, para não deslocar o dia conforme o fuso do servidor. */
const day = (d: Date | string | null | undefined) => {
  if (!d) return null;
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : dayFmt.format(x);
};
/** Os filtros chegam como data local do servidor (00:00 e 23:59:59): lê com os mesmos getters. */
const localDay = (d: Date | null | undefined) =>
  d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;
const fmtDay = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('/') : '—');
const osLabel = (o: { displayNumber: number; osNumber: number | null }) => `OS ${o.displayNumber}`;

const PERIOD_ORDER_NOTE = 'Período aplicado sobre a data de abertura da OS.';

async function criteriaOf(
  filters: GestaoOsReportFilters,
  extraText: Array<{ label: string; value: string }>
): Promise<Array<{ label: string; value: string }>> {
  const [building, assignee, team] = await Promise.all([
    filters.buildingId ? prisma.gestaoOsBuilding.findUnique({ where: { id: filters.buildingId }, select: { name: true } }) : null,
    filters.assigneeId ? prisma.user.findUnique({ where: { id: filters.assigneeId }, select: { name: true } }) : null,
    filters.teamId ? prisma.gestaoOsTeam.findUnique({ where: { id: filters.teamId }, select: { name: true } }) : null
  ]);
  const from = localDay(filters.from);
  const to = localDay(filters.to);
  return [
    { label: 'Período (abertura da OS)', value: from || to ? `${fmtDay(from)} a ${fmtDay(to)}` : 'Todo o período' },
    { label: 'Localidade', value: building?.name ?? 'Todas' },
    { label: 'Canal', value: filters.origin ? ORIGIN_LABEL[filters.origin] ?? filters.origin : 'Todos' },
    { label: 'Técnico', value: assignee?.name ?? 'Todos' },
    { label: 'Equipe', value: team?.name ?? 'Todas' },
    ...extraText
  ];
}

export type RelatorioExtraFilters = {
  status?: string | null;
  providerId?: string | null;
  unitId?: string | null;
  costCenterId?: string | null;
};

export async function buildRelatorioDetalhado(
  access: GestaoOsAccessContext,
  tipo: RelatorioTipo,
  filters: GestaoOsReportFilters,
  extra: RelatorioExtraFilters = {}
) {
  const where = applyReportFilters(workOrderVisibilityWhere(access), filters);
  const allOrders = await prisma.gestaoOsWorkOrder.findMany({
    where: { ...(where as object), status: { not: 'CANCELLED' } } as never,
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      origin: true,
      status: true,
      priority: true,
      category: true,
      description: true,
      locationLabel: true,
      openedAt: true,
      dueAt: true,
      completedAt: true,
      closedAt: true,
      providerId: true,
      providerName: true,
      measurements: true,
      building: { select: { name: true, branchId: true, costCenterId: true, branch: { select: { name: true } } } },
      provider: { select: { id: true, name: true, tradeName: true, document: true } },
      assignee: { select: { name: true } }
    },
    orderBy: { openedAt: 'desc' },
    take: 5000
  });
  // Centros de custo (do imóvel) para filtro e coluna.
  const ccIds = [...new Set(allOrders.map((o) => o.building?.costCenterId).filter((x): x is string => !!x))];
  const costCenters = ccIds.length
    ? await prisma.costCenter.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } })
    : [];
  const ccLabel = new Map(costCenters.map((c) => [c.id, `${c.code} - ${c.name}`]));
  const provLabel = (o: (typeof allOrders)[number]) => (o.provider ? o.provider.tradeName || o.provider.name : null);
  const facets = {
    situacoes: [...new Set(allOrders.map((o) => o.status))].map((v) => ({ value: v, label: STATUS_LABEL[v] ?? v })),
    credenciadas: [...new Map(allOrders.filter((o) => o.provider).map((o) => [o.provider!.id, provLabel(o)!])).entries()].map(([value, label]) => ({ value, label })),
    unidades: [...new Map(allOrders.filter((o) => o.building?.branchId).map((o) => [o.building!.branchId!, o.building!.branch?.name ?? ''])).entries()].map(([value, label]) => ({ value, label })),
    centrosCusto: ccIds.map((value) => ({ value, label: ccLabel.get(value) ?? value }))
  };
  for (const list of Object.values(facets)) list.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  const orders = allOrders.filter(
    (o) =>
      (!extra.status || o.status === extra.status) &&
      (!extra.providerId || o.provider?.id === extra.providerId) &&
      (!extra.unitId || o.building?.branchId === extra.unitId) &&
      (!extra.costCenterId || o.building?.costCenterId === extra.costCenterId)
  );
  const ids = orders.map((o) => o.id);
  const budgets = ids.length
    ? await prisma.gestaoOsBudget.findMany({
        where: { workOrderId: { in: ids }, status: { in: ['APPROVED', 'VALIDATED'] } },
        select: { workOrderId: true, total: true, status: true }
      })
    : [];
  const budgetTotal = new Map<string, number>();
  for (const b of budgets) budgetTotal.set(b.workOrderId, (budgetTotal.get(b.workOrderId) ?? 0) + Number(b.total));
  const providerName = (o: (typeof orders)[number]) => (o.provider ? o.provider.tradeName || o.provider.name : o.providerName ?? null);
  const now = Date.now();

  let detail: RelatorioTable;
  let summary: RelatorioTable;
  let title: string;

  if (tipo === 'chamados') {
    title = 'Relatório de chamados e OS';
    detail = {
      columns: [
        { key: 'os', label: 'OS', type: 'text' },
        { key: 'origem', label: 'Canal', type: 'text' },
        { key: 'situacao', label: 'Situação', type: 'text' },
        { key: 'prioridade', label: 'Prioridade', type: 'text' },
        { key: 'categoria', label: 'Categoria', type: 'text' },
        { key: 'descricao', label: 'Descrição', type: 'text' },
        { key: 'imovel', label: 'Imóvel', type: 'text' },
        { key: 'unidade', label: 'Unidade', type: 'text' },
        { key: 'centroCusto', label: 'Centro de custo', type: 'text' },
        { key: 'credenciada', label: 'Credenciada', type: 'text' },
        { key: 'tecnico', label: 'Técnico', type: 'text' },
        { key: 'aberta', label: 'Aberta em', type: 'date' },
        { key: 'prazo', label: 'Prazo', type: 'date' },
        { key: 'concluida', label: 'Concluída em', type: 'date' },
        { key: 'valor', label: 'Valor orçado (R$)', type: 'money' }
      ],
      rows: orders.map((o) => ({
        os: osLabel(o),
        origem: ORIGIN_LABEL[o.origin] ?? o.origin,
        situacao: STATUS_LABEL[o.status] ?? o.status,
        prioridade: PRIORITY_LABEL[o.priority] ?? o.priority,
        categoria: o.category,
        descricao: o.description.length > 200 ? `${o.description.slice(0, 197)}...` : o.description,
        imovel: o.building?.name ?? null,
        unidade: o.building?.branch?.name ?? null,
        centroCusto: o.building?.costCenterId ? ccLabel.get(o.building.costCenterId) ?? null : null,
        credenciada: providerName(o),
        tecnico: o.assignee?.name ?? null,
        aberta: day(o.openedAt),
        prazo: day(o.dueAt),
        concluida: day(o.closedAt ?? o.completedAt),
        valor: money(budgetTotal.get(o.id) ?? 0)
      }))
    };
    const by = new Map<string, { qtd: number; atrasadas: number; valor: number }>();
    for (const o of orders) {
      const k = STATUS_LABEL[o.status] ?? o.status;
      const cur = by.get(k) ?? { qtd: 0, atrasadas: 0, valor: 0 };
      cur.qtd += 1;
      if (OPEN_STATUSES.includes(o.status) && o.dueAt && o.dueAt.getTime() < now) cur.atrasadas += 1;
      cur.valor += budgetTotal.get(o.id) ?? 0;
      by.set(k, cur);
    }
    const rows = [...by.entries()].map(([situacao, v]) => ({ situacao, qtd: v.qtd, atrasadas: v.atrasadas, valor: money(v.valor) }));
    rows.push({
      situacao: 'Total',
      qtd: rows.reduce((s, r) => s + r.qtd, 0),
      atrasadas: rows.reduce((s, r) => s + r.atrasadas, 0),
      valor: money(rows.reduce((s, r) => s + r.valor, 0))
    });
    summary = {
      columns: [
        { key: 'situacao', label: 'Situação', type: 'text' },
        { key: 'qtd', label: 'Quantidade de OS', type: 'number' },
        { key: 'atrasadas', label: 'Atrasadas', type: 'number' },
        { key: 'valor', label: 'Valor orçado (R$)', type: 'money' }
      ],
      rows
    };
  } else if (tipo === 'medicoes') {
    title = 'Relatório de medições';
    const flat: Array<Record<string, Cell>> = [];
    for (const o of orders) {
      for (const m of parseMeasurements(o.measurements)) {
        flat.push({
          os: osLabel(o),
          medicao: m.number,
          periodo: `${fmtDay(day(m.periodStart))} a ${fmtDay(day(m.periodEnd))}`,
          credenciada: providerName(o),
          imovel: o.building?.name ?? null,
          centroCusto: o.building?.costCenterId ? ccLabel.get(o.building.costCenterId) ?? null : null,
          situacao: MEASURE_LABEL[m.status] ?? m.status,
          lancada: day(m.createdAt),
          lancadaPor: m.createdByName ?? null,
          decidida: day(m.decidedAt),
          empenho: m.commitmentNumber ?? null,
          valor: money(Number(m.total) || 0)
        });
      }
    }
    detail = {
      columns: [
        { key: 'os', label: 'OS', type: 'text' },
        { key: 'medicao', label: 'Medição nº', type: 'number' },
        { key: 'periodo', label: 'Período medido', type: 'text' },
        { key: 'credenciada', label: 'Credenciada', type: 'text' },
        { key: 'imovel', label: 'Imóvel', type: 'text' },
        { key: 'centroCusto', label: 'Centro de custo', type: 'text' },
        { key: 'situacao', label: 'Situação', type: 'text' },
        { key: 'lancada', label: 'Lançada em', type: 'date' },
        { key: 'lancadaPor', label: 'Lançada por', type: 'text' },
        { key: 'decidida', label: 'Decidida em', type: 'date' },
        { key: 'empenho', label: 'Empenho', type: 'text' },
        { key: 'valor', label: 'Valor (R$)', type: 'money' }
      ],
      rows: flat
    };
    const by = new Map<string, { qtd: number; valor: number }>();
    for (const r of flat) {
      const k = `${r.credenciada ?? 'Sem credenciada'}|${r.situacao}`;
      const cur = by.get(k) ?? { qtd: 0, valor: 0 };
      cur.qtd += 1;
      cur.valor += Number(r.valor) || 0;
      by.set(k, cur);
    }
    const rows = [...by.entries()]
      .map(([k, v]) => {
        const [credenciada, situacao] = k.split('|');
        return { credenciada, situacao, qtd: v.qtd, valor: money(v.valor) };
      })
      .sort((a, b) => a.credenciada.localeCompare(b.credenciada, 'pt-BR') || a.situacao.localeCompare(b.situacao, 'pt-BR'));
    rows.push({ credenciada: 'Total', situacao: '', qtd: rows.reduce((s, r) => s + r.qtd, 0), valor: money(rows.reduce((s, r) => s + r.valor, 0)) });
    summary = {
      columns: [
        { key: 'credenciada', label: 'Credenciada', type: 'text' },
        { key: 'situacao', label: 'Situação da medição', type: 'text' },
        { key: 'qtd', label: 'Medições', type: 'number' },
        { key: 'valor', label: 'Valor (R$)', type: 'money' }
      ],
      rows
    };
  } else {
    title = 'Relatório das empresas credenciadas';
    const by = new Map<string, { nome: string; doc: string | null; total: number; abertas: number; concluidas: number; atrasadas: number; orcado: number; medido: number }>();
    for (const o of orders) {
      const nome = providerName(o);
      if (!nome) continue;
      const key = o.providerId ?? `n:${nome}`;
      const cur = by.get(key) ?? { nome, doc: o.provider?.document ?? null, total: 0, abertas: 0, concluidas: 0, atrasadas: 0, orcado: 0, medido: 0 };
      cur.total += 1;
      if (OPEN_STATUSES.includes(o.status)) {
        cur.abertas += 1;
        if (o.dueAt && o.dueAt.getTime() < now) cur.atrasadas += 1;
      }
      if (DONE_STATUSES.includes(o.status)) cur.concluidas += 1;
      cur.orcado += budgetTotal.get(o.id) ?? 0;
      for (const m of parseMeasurements(o.measurements)) if (m.status === 'APPROVED') cur.medido += Number(m.total) || 0;
      by.set(key, cur);
    }
    const rows = [...by.values()]
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((v) => ({
        credenciada: v.nome,
        documento: v.doc,
        total: v.total,
        abertas: v.abertas,
        concluidas: v.concluidas,
        atrasadas: v.atrasadas,
        orcado: money(v.orcado),
        medido: money(v.medido)
      }));
    detail = {
      columns: [
        { key: 'credenciada', label: 'Credenciada', type: 'text' },
        { key: 'documento', label: 'CNPJ/CPF', type: 'text' },
        { key: 'total', label: 'OS', type: 'number' },
        { key: 'abertas', label: 'Em andamento', type: 'number' },
        { key: 'concluidas', label: 'Concluídas', type: 'number' },
        { key: 'atrasadas', label: 'Atrasadas', type: 'number' },
        { key: 'orcado', label: 'Valor orçado (R$)', type: 'money' },
        { key: 'medido', label: 'Medido e aprovado (R$)', type: 'money' }
      ],
      rows
    };
    const sum = (k: 'total' | 'abertas' | 'concluidas' | 'atrasadas' | 'orcado' | 'medido') => rows.reduce((s, r) => s + r[k], 0);
    summary = {
      columns: detail.columns.filter((c) => c.key !== 'documento'),
      rows: [
        {
          credenciada: `Total (${rows.length} credenciada(s))`,
          total: sum('total'),
          abertas: sum('abertas'),
          concluidas: sum('concluidas'),
          atrasadas: sum('atrasadas'),
          orcado: money(sum('orcado')),
          medido: money(sum('medido'))
        }
      ]
    };
  }

  return {
    tipo,
    title,
    generatedAt: new Date().toISOString(),
    criteria: await criteriaOf(filters, [
      { label: 'Situação da OS', value: extra.status ? STATUS_LABEL[extra.status] ?? extra.status : 'Todas' },
      { label: 'Credenciada', value: extra.providerId ? facets.credenciadas.find((f) => f.value === extra.providerId)?.label ?? extra.providerId : 'Todas' },
      { label: 'Unidade', value: extra.unitId ? facets.unidades.find((f) => f.value === extra.unitId)?.label ?? extra.unitId : 'Todas' },
      { label: 'Centro de custo', value: extra.costCenterId ? ccLabel.get(extra.costCenterId) ?? extra.costCenterId : 'Todos' }
    ]),
    facets,
    note: PERIOD_ORDER_NOTE,
    detail,
    summary,
    truncated: allOrders.length >= 5000
  };
}
