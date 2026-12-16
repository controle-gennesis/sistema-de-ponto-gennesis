import type { Prisma } from '@prisma/client';
import { parseMeasurements, round2 } from './gestaoOsSchedule';
import { workOrderVisibilityWhere, type GestaoOsAccessContext } from './gestaoOsAccess';
import { prisma } from './prisma';

/**
 * Painel operacional e financeiro (POC, req 40). Cada indicador nasce da lista de registros que o forma,
 * então o número do cartão e a lista aberta por ele sempre batem. O mesmo cálculo roda para o período
 * escolhido e para o período imediatamente anterior, de igual duração.
 */

export type PainelFilters = {
  from: Date;
  to: Date;
  unitId?: string;
  costCenterId?: string;
  contractId?: string;
  buildingId?: string;
  providerId?: string;
  status?: string;
};

export type PainelRecord = {
  key: string;
  osId: string | null;
  os: number | null;
  title: string;
  detail: string;
  date: Date | null;
  value: number | null;
};

type Format = 'int' | 'money' | 'hours' | 'percent';
type Indicator = {
  id: string;
  group: 'OPERACIONAL' | 'FINANCEIRO';
  label: string;
  hint: string;
  format: Format;
  value: number | null;
  records: PainelRecord[];
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Aberta',
  UNDER_REVIEW: 'Em análise',
  APPROVED: 'Aprovada',
  SAFETY_CHECK: 'Segurança do trabalho',
  IN_PROGRESS: 'Em execução',
  WAITING_PARTS: 'Aguardando peça/terceiro',
  COMPLETED: 'Concluída',
  REWORK: 'Aguardando ajuste',
  CLOSED: 'Encerrada/avaliada',
  CANCELLED: 'Cancelada',
};
const FINISHED = ['COMPLETED', 'CLOSED'];
const DAY = 86400000;

const inRange = (d: Date | null | undefined, from: Date, to: Date) => !!d && d >= from && d <= to;
const sum = (list: PainelRecord[]) => round2(list.reduce((s, r) => s + (r.value ?? 0), 0));
const avg = (list: PainelRecord[]) => (list.length ? round2(sum(list) / list.length) : null);
const byDate = (a: PainelRecord, b: PainelRecord) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0);
const br = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export async function loadBase(access: GestaoOsAccessContext) {
  const orders = await prisma.gestaoOsWorkOrder.findMany({
    where: workOrderVisibilityWhere(access) as Prisma.GestaoOsWorkOrderWhereInput,
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      status: true,
      category: true,
      description: true,
      openedAt: true,
      completedAt: true,
      closedAt: true,
      cancelledAt: true,
      updatedAt: true,
      dueAt: true,
      providerId: true,
      buildingId: true,
      commitmentId: true,
      measurements: true,
      inspections: true,
      building: { select: { name: true, branchId: true, costCenterId: true, branch: { select: { name: true } } } },
      provider: { select: { name: true, tradeName: true } },
    },
  });
  const [budgets, commitments] = await Promise.all([
    prisma.gestaoOsBudget.findMany({
      where: { workOrderId: { in: orders.map((o) => o.id) } },
      select: {
        id: true,
        number: true,
        workOrderId: true,
        status: true,
        total: true,
        costCenterId: true,
        contractId: true,
        commitmentId: true,
        createdAt: true,
        createdByName: true,
        approvedAt: true,
        approvedByName: true,
      },
      orderBy: { number: 'desc' },
    }),
    prisma.contractCommitment.findMany({ include: { movements: true } }),
  ]);
  const contracts = await prisma.contract.findMany({
    select: { id: true, number: true, name: true, costCenterId: true },
  });
  return { orders, budgets, commitments, contracts };
}
type Base = Awaited<ReturnType<typeof loadBase>>;
type Order = Base['orders'][number];

const osNumber = (o: Order) => o.osNumber ?? o.displayNumber;
const finishedAt = (o: Order) => (FINISHED.includes(o.status) ? o.completedAt ?? o.closedAt ?? o.updatedAt : null);
const providerName = (o: Order) => (o.provider ? o.provider.tradeName || o.provider.name : null);

export function filterBase(base: Base, access: GestaoOsAccessContext, f: PainelFilters) {
  const commitmentContract = new Map(base.commitments.map((c) => [c.id, c.contractId]));
  const contractById = new Map(base.contracts.map((c) => [c.id, c]));
  const now = new Date();

  const orders = base.orders.filter((o) => {
    const own = base.budgets.filter((b) => b.workOrderId === o.id);
    const contractIds = [
      ...own.map((b) => b.contractId),
      o.commitmentId ? commitmentContract.get(o.commitmentId) : null,
    ].filter((v): v is string => !!v);
    const costCenters = [
      o.building?.costCenterId,
      ...own.map((b) => b.costCenterId),
      ...contractIds.map((id) => contractById.get(id)?.costCenterId),
    ];
    if (f.status === 'CANCELLED' ? o.status !== 'CANCELLED' : o.status === 'CANCELLED') return false;
    if (f.status === 'EM_ABERTO' && FINISHED.includes(o.status)) return false;
    if (f.status === 'ATRASADAS' && (FINISHED.includes(o.status) || !o.dueAt || o.dueAt >= now)) return false;
    if (f.status && !['EM_ABERTO', 'ATRASADAS'].includes(f.status) && o.status !== f.status) return false;
    if (f.unitId && o.building?.branchId !== f.unitId) return false;
    if (f.buildingId && o.buildingId !== f.buildingId) return false;
    if (f.providerId && o.providerId !== f.providerId) return false;
    if (f.costCenterId && !costCenters.includes(f.costCenterId)) return false;
    if (f.contractId && !contractIds.includes(f.contractId)) return false;
    return true;
  });
  const ids = new Set(orders.map((o) => o.id));
  const budgets = base.budgets.filter((b) => ids.has(b.workOrderId));

  // Filtros ligados à OS (ou abrangência restrita) limitam os empenhos aos que essas OS usam.
  const osBound = !!(f.unitId || f.buildingId || f.providerId || f.status) || (!access.isAdmin && !!access.scopeBuildingIds);
  const linked = new Set<string>();
  for (const o of orders) if (o.commitmentId) linked.add(o.commitmentId);
  for (const b of budgets) if (b.commitmentId) linked.add(b.commitmentId);
  for (const c of base.commitments) {
    if (c.movements.some((m) => m.workOrderId && ids.has(m.workOrderId))) linked.add(c.id);
  }
  const commitments = base.commitments.filter((c) => {
    const contract = contractById.get(c.contractId);
    if (f.contractId && c.contractId !== f.contractId) return false;
    if (f.costCenterId && contract?.costCenterId !== f.costCenterId) return false;
    return !osBound || linked.has(c.id);
  });
  return { orders, budgets, commitments, contractById, ids, osBound };
}

function compute(data: ReturnType<typeof filterBase>, from: Date, to: Date): Indicator[] {
  const { orders, budgets, commitments, contractById, ids, osBound } = data;
  const now = new Date();
  const byId = new Map(orders.map((o) => [o.id, o]));
  const record = (o: Order, detail: string, date: Date | null, value: number | null, key = o.id): PainelRecord => ({
    key,
    osId: o.id,
    os: osNumber(o),
    title: `${o.category} · ${o.description}`,
    detail,
    date,
    value,
  });
  const place = (o: Order) => [o.building?.name, providerName(o)].filter(Boolean).join(' · ') || 'Sem local';

  const opened = orders
    .filter((o) => inRange(o.openedAt, from, to))
    .map((o) => record(o, `${STATUS_LABEL[o.status] ?? o.status} · ${place(o)}`, o.openedAt, null));
  const done = orders.filter((o) => inRange(finishedAt(o), from, to));
  const concluded = done.map((o) => record(o, place(o), finishedAt(o), null));
  const pendingAtEnd = orders
    .filter((o) => {
      const end = finishedAt(o);
      return o.openedAt <= to && (!end || end > to) && (!o.cancelledAt || o.cancelledAt > to);
    })
    .map((o) => record(o, `${STATUS_LABEL[o.status] ?? o.status} · ${place(o)}`, o.openedAt, null));
  const late = orders
    .filter((o) => {
      if (!o.dueAt || !inRange(o.dueAt, from, to) || o.dueAt >= now) return false;
      const end = finishedAt(o);
      return !end || end > o.dueAt;
    })
    .map((o) => {
      const end = finishedAt(o);
      return record(o, end ? `Concluída com atraso em ${br(end)} · ${place(o)}` : `Ainda não concluída · ${place(o)}`, o.dueAt, null);
    });
  const withDue = done.filter((o) => o.dueAt);
  const onTime = withDue.map((o) => {
    const ok = finishedAt(o)! <= o.dueAt!;
    return record(o, `${ok ? 'No prazo' : 'Fora do prazo'} (prazo ${br(o.dueAt!)})`, finishedAt(o), ok ? 100 : 0);
  });
  const duration = done.map((o) =>
    record(o, place(o), finishedAt(o), round2((finishedAt(o)!.getTime() - o.openedAt.getTime()) / 3600000))
  );

  const nonconformities: Array<PainelRecord & { open: boolean }> = [];
  for (const o of orders) {
    const list = Array.isArray(o.inspections) ? (o.inspections as Array<Record<string, unknown>>) : [];
    for (const entry of list) {
      const at = new Date(String(entry.at ?? ''));
      if (entry.kind !== 'NONCONFORMITY' || !inRange(at, from, to)) continue;
      const open = entry.status !== 'RESOLVED';
      nonconformities.push({
        ...record(o, `${open ? 'Não resolvida' : 'Resolvida'}: ${String(entry.description ?? '')}`, at, null, `${o.id}-${String(entry.id)}`),
        open,
      });
    }
  }

  const budgetRecord = (b: (typeof budgets)[number], who: string | null, date: Date | null): PainelRecord => {
    const o = byId.get(b.workOrderId)!;
    return record(o, `Orçamento nº ${b.number}${who ? ` · ${who}` : ''}`, date, Number(b.total), b.id);
  };
  const current = new Map<string, (typeof budgets)[number]>();
  for (const b of budgets) {
    if (!['REJECTED', 'CANCELLED'].includes(b.status) && !current.has(b.workOrderId)) current.set(b.workOrderId, b);
  }
  const budgeted = [...current.values()]
    .filter((b) => inRange(b.createdAt, from, to))
    .map((b) => budgetRecord(b, b.createdByName, b.createdAt));
  const approved = budgets
    .filter((b) => b.status === 'APPROVED' && inRange(b.approvedAt, from, to))
    .map((b) => budgetRecord(b, b.approvedByName, b.approvedAt));

  const measured: PainelRecord[] = [];
  const waiting: PainelRecord[] = [];
  for (const o of orders) {
    for (const m of parseMeasurements(o.measurements)) {
      const decided = m.decidedAt ? new Date(m.decidedAt) : null;
      const created = new Date(m.createdAt);
      if (m.status === 'APPROVED' && inRange(decided, from, to)) {
        measured.push(record(o, `Medição nº ${m.number} · ${providerName(o) ?? 'sem executora'}`, decided, Number(m.total) || 0, `${o.id}-${m.id}`));
      }
      if (m.status === 'PENDING' && inRange(created, from, to)) {
        waiting.push(record(o, `Medição nº ${m.number} aguardando aprovação`, created, Number(m.total) || 0, `${o.id}-${m.id}`));
      }
    }
  }

  const committed: PainelRecord[] = [];
  const balance: PainelRecord[] = [];
  const consumed: PainelRecord[] = [];
  let usedTotal = 0;
  for (const c of commitments) {
    const contract = contractById.get(c.contractId);
    const label = `Empenho ${c.number} · contrato ${contract?.number ?? '—'}`;
    for (const m of c.movements) {
      if (m.kind !== 'CONSUMO' || !inRange(m.createdAt, from, to)) continue;
      if (osBound && !(m.workOrderId && ids.has(m.workOrderId))) continue;
      const o = m.workOrderId ? byId.get(m.workOrderId) : undefined;
      consumed.push({
        key: m.id,
        osId: o?.id ?? null,
        os: o ? osNumber(o) : null,
        title: label,
        detail: m.sourceLabel || m.reason || 'Consumo',
        date: m.createdAt,
        value: Number(m.amount),
      });
    }
    if (c.issueDate > to) continue;
    let value = Number(c.originalValue);
    let used = 0;
    for (const m of c.movements) {
      if (m.createdAt > to) continue;
      if (m.kind === 'REFORCO') value += Number(m.amount);
      else if (m.kind === 'ANULACAO') value -= Number(m.amount);
      else if (m.kind === 'CONSUMO') used += Number(m.amount);
    }
    usedTotal += used;
    const base = { osId: null, os: null, title: label, date: c.issueDate };
    committed.push({ ...base, key: c.id, detail: contract?.name ?? '', value: round2(value) });
    balance.push({ ...base, key: c.id, detail: `Usado até o fim do período: ${round2(used).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`, value: round2(value - used) });
  }
  const committedTotal = sum(committed);

  const ind = (
    id: string,
    group: Indicator['group'],
    label: string,
    format: Format,
    value: number | null,
    records: PainelRecord[],
    hint: string
  ): Indicator => ({ id, group, label, format, value, records: [...records].sort(byDate), hint });

  return [
    ind('abertas', 'OPERACIONAL', 'OS abertas', 'int', opened.length, opened, 'Abertas no período'),
    ind('concluidas', 'OPERACIONAL', 'OS concluídas', 'int', concluded.length, concluded, 'Concluídas no período'),
    ind('em_aberto', 'OPERACIONAL', 'OS em aberto', 'int', pendingAtEnd.length, pendingAtEnd, 'Sem conclusão no fim do período'),
    ind('atrasadas', 'OPERACIONAL', 'Prazo estourado', 'int', late.length, late, 'Prazo venceu no período sem ser cumprido'),
    ind('no_prazo', 'OPERACIONAL', 'Cumprimento de prazo', 'percent', avg(onTime), onTime, 'Concluídas no prazo, entre as que tinham prazo'),
    ind('tempo_medio', 'OPERACIONAL', 'Tempo médio de atendimento', 'hours', avg(duration), duration, 'Da abertura à conclusão'),
    ind('inconformidades', 'OPERACIONAL', 'Inconformidades', 'int', nonconformities.length, nonconformities, 'Registradas pela fiscalização no período'),
    ind('inconformidades_abertas', 'OPERACIONAL', 'Inconformidades não resolvidas', 'int', nonconformities.filter((n) => n.open).length, nonconformities.filter((n) => n.open), 'Do período, ainda sem solução'),
    ind('orcado', 'FINANCEIRO', 'Valor orçado', 'money', sum(budgeted), budgeted, 'Orçamentos válidos criados no período'),
    ind('aprovado', 'FINANCEIRO', 'Orçamentos aprovados', 'money', sum(approved), approved, 'Aprovados no período'),
    ind('medido', 'FINANCEIRO', 'Despesas (medições aprovadas)', 'money', sum(measured), measured, 'Medições aprovadas no período'),
    ind('medicoes_pendentes', 'FINANCEIRO', 'Medições a aprovar', 'money', sum(waiting), waiting, 'Lançadas no período e ainda pendentes'),
    ind('empenhado', 'FINANCEIRO', 'Empenhado', 'money', committedTotal, committed, 'Empenhos com reforços e anulações, no fim do período'),
    ind('consumido', 'FINANCEIRO', 'Consumo dos empenhos', 'money', sum(consumed), consumed, 'Baixado do saldo no período'),
    ind('saldo', 'FINANCEIRO', 'Saldo dos empenhos', 'money', sum(balance), balance, 'Saldo disponível no fim do período'),
    ind('utilizacao', 'FINANCEIRO', 'Utilização dos recursos', 'percent', committedTotal > 0 ? round2((usedTotal / committedTotal) * 100) : null, balance, 'Quanto do empenhado já foi usado'),
  ];
}

export async function buildPainel(access: GestaoOsAccessContext, filters: PainelFilters) {
  const base = await loadBase(access);
  const data = filterBase(base, access, filters);
  const length = filters.to.getTime() - filters.from.getTime() + 1;
  const prevTo = new Date(filters.from.getTime() - 1);
  const prevFrom = new Date(filters.from.getTime() - length);
  const current = compute(data, filters.from, filters.to);
  const previous = new Map(compute(data, prevFrom, prevTo).map((i) => [i.id, i.value]));

  const records = (id: string) => current.find((i) => i.id === id)!.records;

  // Série dos 6 meses que terminam na data final, pelo mesmo cálculo dos cartões.
  const lastDay = filters.to.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const [year, month] = lastDay.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, i) => {
    const first = new Date(Date.UTC(year, month - 6 + i, 1));
    const next = new Date(Date.UTC(year, month - 5 + i, 1));
    const key = first.toISOString().slice(0, 7);
    const monthFrom = new Date(`${key}-01T00:00:00.000-03:00`);
    const nextStart = new Date(`${next.toISOString().slice(0, 7)}-01T00:00:00.000-03:00`);
    const monthTo = new Date(Math.min(nextStart.getTime() - 1, filters.to.getTime()));
    const values = new Map(compute(data, monthFrom, monthTo).map((x) => [x.id, x.value ?? 0]));
    return {
      month: key,
      from: `${key}-01`,
      to: monthTo.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }),
      opened: values.get('abertas')!,
      concluded: values.get('concluidas')!,
      budgeted: values.get('orcado')!,
      measured: values.get('medido')!,
    };
  });
  const balances = new Map(records('saldo').map((r) => [r.key, r.value ?? 0]));
  const commitmentUse = records('empenhado').map((r) => ({ id: r.key, label: r.title, total: r.value ?? 0, balance: balances.get(r.key) ?? 0 }));
  const orderById = new Map(data.orders.map((o) => [o.id, o]));
  const breakdown = (keyOf: (o: Order) => [string, string] | null) => {
    const rows = new Map<string, { id: string; name: string; os: number; late: number; budgeted: number; measured: number }>();
    const add = (indicator: string, apply: (row: { os: number; late: number; budgeted: number; measured: number }, r: PainelRecord) => void) => {
      for (const r of records(indicator)) {
        const order = r.osId ? orderById.get(r.osId) : undefined;
        const key = order ? keyOf(order) : null;
        if (!key) continue;
        const row = rows.get(key[0]) ?? { id: key[0], name: key[1], os: 0, late: 0, budgeted: 0, measured: 0 };
        apply(row, r);
        rows.set(key[0], row);
      }
    };
    add('abertas', (row) => (row.os += 1));
    add('atrasadas', (row) => (row.late += 1));
    add('orcado', (row, r) => (row.budgeted = round2(row.budgeted + (r.value ?? 0))));
    add('medido', (row, r) => (row.measured = round2(row.measured + (r.value ?? 0))));
    return [...rows.values()].sort((a, b) => b.os - a.os || a.name.localeCompare(b.name));
  };

  const statusCounts = new Map<string, number>();
  for (const r of records('abertas')) {
    const status = orderById.get(r.osId!)!.status;
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  }

  // Opções dos filtros: só o que aparece nas OS visíveis e nos empenhos.
  const unique = (list: Array<[string | null | undefined, string | null | undefined]>) =>
    [...new Map(list.filter((x): x is [string, string] => !!x[0] && !!x[1])).entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const contractIds = new Set([
    ...base.budgets.map((b) => b.contractId),
    ...base.commitments.map((c) => c.contractId),
  ]);
  const costCenterIds = new Set(
    [
      ...base.orders.map((o) => o.building?.costCenterId),
      ...base.budgets.map((b) => b.costCenterId),
      ...base.contracts.filter((c) => contractIds.has(c.id)).map((c) => c.costCenterId),
    ].filter((v): v is string => !!v)
  );
  const costCenters = await prisma.costCenter.findMany({
    where: { id: { in: [...costCenterIds] } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  return {
    period: { from: filters.from, to: filters.to, previousFrom: prevFrom, previousTo: prevTo, days: Math.round(length / DAY) },
    options: {
      units: unique(base.orders.map((o) => [o.building?.branchId, o.building?.branch?.name])),
      buildings: unique(base.orders.map((o) => [o.buildingId, o.building?.name])),
      providers: unique(base.orders.map((o) => [o.providerId, providerName(o)])),
      contracts: unique(base.contracts.filter((c) => contractIds.has(c.id)).map((c) => [c.id, `${c.number} · ${c.name}`])),
      costCenters,
      statuses: [
        { id: 'EM_ABERTO', name: 'Em aberto' },
        { id: 'ATRASADAS', name: 'Atrasadas' },
        ...Object.entries(STATUS_LABEL).map(([id, name]) => ({ id, name })),
      ],
    },
    indicators: current.map((i) => ({ ...i, previous: previous.get(i.id) ?? null })),
    months,
    commitmentUse,
    byStatus: [...statusCounts.entries()].map(([id, count]) => ({ id, name: STATUS_LABEL[id] ?? id, count })).sort((a, b) => b.count - a.count),
    byProvider: breakdown((o) => (o.providerId ? [o.providerId, providerName(o)!] : null)),
    byBuilding: breakdown((o) => (o.buildingId ? [o.buildingId, o.building?.name ?? '—'] : null)),
  };
}
