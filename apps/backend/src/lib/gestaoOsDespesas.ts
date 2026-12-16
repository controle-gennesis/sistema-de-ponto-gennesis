import { parseMeasurements, round2 } from './gestaoOsSchedule';
import type { GestaoOsAccessContext } from './gestaoOsAccess';
import { prisma } from './prisma';
import { buildPainel, filterBase, loadBase, type PainelFilters, type PainelRecord } from './gestaoOsPainel';

/**
 * Consolidação das despesas (POC, req 11). Reúne orçamentos aprovados, medições aprovadas e empenhos
 * por contrato, empenho, centro de custo ou imóvel. Cada registro cai em exatamente um grupo, então a
 * soma das linhas é sempre o total; o total ainda é conferido contra os cartões do painel (mesmos filtros).
 */

export type DespesaGroupBy = 'CONTRATO' | 'EMPENHO' | 'CENTRO_CUSTO' | 'IMOVEL';
export const DESPESA_GROUPS: DespesaGroupBy[] = ['CONTRATO', 'EMPENHO', 'CENTRO_CUSTO', 'IMOVEL'];

export type DespesaRecord = PainelRecord & { kind: 'ORCAMENTO' | 'MEDICAO' | 'MEDICAO_PENDENTE' | 'CONSUMO' | 'EMPENHO' };

type Row = {
  key: string;
  label: string;
  detail: string;
  aprovado: number;
  medido: number;
  pendente: number;
  /** Só para contrato e empenho: valor empenhado, consumo acumulado e saldo no fim do período. */
  empenhado: number | null;
  consumido: number | null;
  saldo: number | null;
  utilizacao: number | null;
  records: DespesaRecord[];
};

const NONE = '__none';
const inRange = (d: Date | null | undefined, from: Date, to: Date) => !!d && d >= from && d <= to;
const byDate = (a: DespesaRecord, b: DespesaRecord) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0);
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function buildDespesas(access: GestaoOsAccessContext, filters: PainelFilters, groupBy: DespesaGroupBy) {
  const base = await loadBase(access);
  const data = filterBase(base, access, filters);
  const { from, to } = filters;
  const { orders, budgets, commitments, contractById, ids, osBound } = data;

  const commitmentById = new Map(base.commitments.map((c) => [c.id, c]));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const costCenterIds = new Set<string>();
  for (const c of base.contracts) if (c.costCenterId) costCenterIds.add(c.costCenterId);
  for (const o of orders) if (o.building?.costCenterId) costCenterIds.add(o.building.costCenterId);
  for (const b of budgets) if (b.costCenterId) costCenterIds.add(b.costCenterId);
  const costCenters = new Map(
    (
      await prisma.costCenter.findMany({
        where: { id: { in: [...costCenterIds] } },
        select: { id: true, code: true, name: true },
      })
    ).map((c) => [c.id, `${c.code} - ${c.name}`])
  );

  // Orçamento aprovado mais recente de cada OS: dá o contrato, o empenho e o centro de custo da OS.
  const approvedOf = new Map<string, (typeof budgets)[number]>();
  for (const b of budgets) if (b.status === 'APPROVED' && !approvedOf.has(b.workOrderId)) approvedOf.set(b.workOrderId, b);

  type Order = (typeof orders)[number];
  type Budget = (typeof budgets)[number];
  const attribution = (o: Order, b?: Budget) => {
    const own = approvedOf.get(o.id);
    const commitmentId = b?.commitmentId ?? o.commitmentId ?? own?.commitmentId ?? null;
    const contractId =
      b?.contractId ?? (commitmentId ? commitmentById.get(commitmentId)?.contractId : null) ?? own?.contractId ?? null;
    const costCenterId =
      b?.costCenterId ?? own?.costCenterId ?? o.building?.costCenterId ?? (contractId ? contractById.get(contractId)?.costCenterId : null) ?? null;
    return { commitmentId, contractId, costCenterId, buildingId: o.buildingId };
  };

  const contractLabel = (id: string) => {
    const c = contractById.get(id);
    return c ? `${c.number} · ${c.name}` : 'Contrato não encontrado';
  };
  const commitmentLabel = (id: string) => {
    const c = commitmentById.get(id);
    return c ? `Empenho ${c.number} · contrato ${contractById.get(c.contractId)?.number ?? '—'}` : 'Empenho não encontrado';
  };
  const describe = (a: ReturnType<typeof attribution>, o: Order): [string, string, string] => {
    switch (groupBy) {
      case 'CONTRATO':
        return a.contractId ? [a.contractId, contractLabel(a.contractId), ''] : [NONE, 'Sem contrato vinculado', 'OS sem orçamento aprovado ou empenho'];
      case 'EMPENHO':
        return a.commitmentId ? [a.commitmentId, commitmentLabel(a.commitmentId), contractById.get(commitmentById.get(a.commitmentId)?.contractId ?? '')?.name ?? ''] : [NONE, 'Sem empenho vinculado', 'OS sem empenho'];
      case 'CENTRO_CUSTO':
        return a.costCenterId ? [a.costCenterId, costCenters.get(a.costCenterId) ?? a.costCenterId, ''] : [NONE, 'Sem centro de custo', ''];
      default:
        return o.buildingId ? [o.buildingId, o.building?.name ?? '—', o.building?.branch?.name ?? ''] : [NONE, 'Sem imóvel', ''];
    }
  };

  const rows = new Map<string, Row>();
  const rowFor = (key: string, label: string, detail: string): Row => {
    let r = rows.get(key);
    if (!r) {
      r = { key, label, detail, aprovado: 0, medido: 0, pendente: 0, empenhado: null, consumido: null, saldo: null, utilizacao: null, records: [] };
      rows.set(key, r);
    }
    return r;
  };
  const rec = (o: Order, kind: DespesaRecord['kind'], detail: string, date: Date | null, value: number, key: string): DespesaRecord => ({
    key,
    kind,
    osId: o.id,
    os: o.osNumber ?? o.displayNumber,
    title: `${o.category} · ${o.description}`,
    detail,
    date,
    value,
  });
  const providerName = (o: Order) => (o.provider ? o.provider.tradeName || o.provider.name : null);

  // Orçamentos aprovados no período.
  for (const b of budgets) {
    if (b.status !== 'APPROVED' || !inRange(b.approvedAt, from, to)) continue;
    const o = byId.get(b.workOrderId);
    if (!o) continue;
    const [key, label, detail] = describe(attribution(o, b), o);
    const row = rowFor(key, label, detail);
    const value = Number(b.total);
    row.aprovado = round2(row.aprovado + value);
    row.records.push(rec(o, 'ORCAMENTO', `Orçamento nº ${b.number}${b.approvedByName ? ` · ${b.approvedByName}` : ''}`, b.approvedAt, value, b.id));
  }

  // Medições (despesa executada) aprovadas e a aprovar no período.
  for (const o of orders) {
    const [key, label, detail] = describe(attribution(o), o);
    for (const m of parseMeasurements(o.measurements)) {
      const decided = m.decidedAt ? new Date(m.decidedAt) : null;
      const created = new Date(m.createdAt);
      const value = Number(m.total) || 0;
      if (m.status === 'APPROVED' && inRange(decided, from, to)) {
        const row = rowFor(key, label, detail);
        row.medido = round2(row.medido + value);
        row.records.push(rec(o, 'MEDICAO', `Medição nº ${m.number} · ${providerName(o) ?? 'sem executora'}`, decided, value, `${o.id}-${m.id}`));
      }
      if (m.status === 'PENDING' && inRange(created, from, to)) {
        const row = rowFor(key, label, detail);
        row.pendente = round2(row.pendente + value);
        row.records.push(rec(o, 'MEDICAO_PENDENTE', `Medição nº ${m.number} aguardando aprovação`, created, value, `${o.id}-${m.id}-p`));
      }
    }
  }

  // Empenhos: valor, consumo acumulado e saldo no fim do período (só quando se agrupa por contrato ou empenho).
  const withCommitments = groupBy === 'CONTRATO' || groupBy === 'EMPENHO';
  if (withCommitments) {
    for (const c of commitments) {
      if (c.issueDate > to) continue;
      let value = Number(c.originalValue);
      let used = 0;
      for (const m of c.movements) {
        if (m.createdAt > to) continue;
        if (m.kind === 'REFORCO') value += Number(m.amount);
        else if (m.kind === 'ANULACAO') value -= Number(m.amount);
        else if (m.kind === 'CONSUMO') used += Number(m.amount);
      }
      const [key, label, detail] =
        groupBy === 'EMPENHO'
          ? [c.id, commitmentLabel(c.id), contractById.get(c.contractId)?.name ?? '']
          : [c.contractId, contractLabel(c.contractId), ''];
      const row = rowFor(key, label, detail);
      row.empenhado = round2((row.empenhado ?? 0) + value);
      row.consumido = round2((row.consumido ?? 0) + used);
      row.saldo = round2((row.saldo ?? 0) + value - used);
      row.records.push({
        key: c.id,
        kind: 'EMPENHO',
        osId: null,
        os: null,
        title: commitmentLabel(c.id),
        detail: `Saldo ${brl(round2(value - used))} · consumido ${brl(round2(used))}`,
        date: c.issueDate,
        value: round2(value),
      });
      for (const m of c.movements) {
        if (m.kind !== 'CONSUMO' || !inRange(m.createdAt, from, to)) continue;
        if (osBound && !(m.workOrderId && ids.has(m.workOrderId))) continue;
        const o = m.workOrderId ? byId.get(m.workOrderId) : undefined;
        row.records.push({
          key: m.id,
          kind: 'CONSUMO',
          osId: o?.id ?? null,
          os: o ? o.osNumber ?? o.displayNumber : null,
          title: commitmentLabel(c.id),
          detail: m.sourceLabel || m.reason || 'Consumo do empenho',
          date: m.createdAt,
          value: Number(m.amount),
        });
      }
    }
    for (const r of rows.values()) {
      if (r.empenhado != null) r.utilizacao = r.empenhado > 0 ? round2(((r.consumido ?? 0) / r.empenhado) * 100) : null;
    }
  }

  const list = [...rows.values()]
    .map((r) => ({ ...r, records: r.records.sort(byDate) }))
    .sort((a, b) => (a.key === NONE ? 1 : b.key === NONE ? -1 : b.aprovado + b.medido - (a.aprovado + a.medido) || a.label.localeCompare(b.label)));

  const total = (pick: (r: Row) => number | null) => round2(list.reduce((s, r) => s + (pick(r) ?? 0), 0));
  const totals = {
    aprovado: total((r) => r.aprovado),
    medido: total((r) => r.medido),
    pendente: total((r) => r.pendente),
    empenhado: withCommitments ? total((r) => r.empenhado) : null,
    consumido: withCommitments ? total((r) => r.consumido) : null,
    saldo: withCommitments ? total((r) => r.saldo) : null,
  };

  // Conferência: o total das linhas contra os cartões do painel, com os mesmos filtros.
  const painel = await buildPainel(access, filters);
  const card = (id: string) => painel.indicators.find((i) => i.id === id)?.value ?? 0;
  const checks: Array<{ label: string; linhas: number; painel: number }> = [
    { label: 'Orçamentos aprovados', linhas: totals.aprovado, painel: round2(card('aprovado')) },
    { label: 'Despesas (medições aprovadas)', linhas: totals.medido, painel: round2(card('medido')) },
    { label: 'Medições a aprovar', linhas: totals.pendente, painel: round2(card('medicoes_pendentes')) },
  ];
  if (withCommitments) {
    checks.push(
      { label: 'Empenhado', linhas: totals.empenhado ?? 0, painel: round2(card('empenhado')) },
      { label: 'Saldo dos empenhos', linhas: totals.saldo ?? 0, painel: round2(card('saldo')) }
    );
  }

  return {
    groupBy,
    period: { from, to },
    rows: list,
    totals,
    conferencia: checks.map((c) => ({ ...c, ok: Math.abs(c.linhas - c.painel) < 0.005 })),
  };
}
