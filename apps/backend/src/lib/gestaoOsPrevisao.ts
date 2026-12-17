import { prisma } from './prisma';
import type { GestaoOsAccessContext } from './gestaoOsAccess';
import { ordersWhere } from './gestaoOsBi';

/**
 * Análise preditiva (POC E2, req 45, entrega B). Roda na hora, sobre o histórico das OS que o usuário enxerga.
 * Método: tendência linear + índice sazonal por mês do ano (modelo multiplicativo), margem de erro de 95% pela
 * dispersão do ajuste e conferência retroativa (o modelo "prevê" os últimos meses já conhecidos e é medido).
 * Sem inteligência artificial: é estatística simples e explicável. A previsão é só apoio ao planejamento.
 */

export type Medida = 'qtd' | 'custo' | 'material';
export type Agrupar = 'geral' | 'tipo' | 'imovel';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MIN_POINTS = 6;
const MIN_SEASONAL = 24;
const round2 = (n: number) => Math.round(n * 100) / 100;
const monthKey = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5)) - 1]}/${key.slice(2, 4)}`;
const addMonths = (y: number, m: number, k: number) => {
  const t = y * 12 + m + k;
  return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
};

type Model = {
  a: number;
  b: number;
  s: number[];
  seasonal: boolean;
  sigma: number;
  n: number;
  tbar: number;
  sxx: number;
  startMonth: number;
  fitted: number[];
};

function ols(z: number[]) {
  const n = z.length;
  const tbar = (n - 1) / 2;
  const zbar = z.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  z.forEach((v, t) => {
    sxy += (t - tbar) * (v - zbar);
    sxx += (t - tbar) ** 2;
  });
  const b = sxx ? sxy / sxx : 0;
  return { a: zbar - b * tbar, b, tbar, sxx };
}

function fit(y: number[], startMonth: number, seasonal: boolean): Model {
  const n = y.length;
  let s = new Array(12).fill(1);
  let line = ols(y);
  if (seasonal) {
    for (let it = 0; it < 4; it++) {
      const z = y.map((v, t) => v / (s[(startMonth + t) % 12] || 1));
      line = ols(z);
      const sums = new Array(12).fill(0);
      const cnt = new Array(12).fill(0);
      y.forEach((v, t) => {
        const trend = Math.max(line.a + line.b * t, 1e-6);
        const m = (startMonth + t) % 12;
        sums[m] += Math.min(Math.max(v / trend, 0), 5);
        cnt[m] += 1;
      });
      const raw = sums.map((v, m) => (cnt[m] ? v / cnt[m] : 1));
      const mean = raw.reduce((x, v) => x + v, 0) / 12 || 1;
      s = raw.map((v) => v / mean);
    }
  }
  const fitted = y.map((_, t) => Math.max(0, (line.a + line.b * t) * (seasonal ? s[(startMonth + t) % 12] : 1)));
  const df = Math.max(1, n - (seasonal ? 13 : 2));
  const sse = y.reduce((acc, v, t) => acc + (v - fitted[t]) ** 2, 0);
  return { a: line.a, b: line.b, s, seasonal, sigma: Math.sqrt(sse / df), n, tbar: line.tbar, sxx: line.sxx, startMonth, fitted };
}

function predict(model: Model, t: number) {
  const base = model.a + model.b * t;
  const value = Math.max(0, base * (model.seasonal ? model.s[(model.startMonth + t) % 12] : 1));
  const h = Math.sqrt(1 + 1 / model.n + (model.sxx ? (t - model.tbar) ** 2 / model.sxx : 0));
  const margin = 1.96 * model.sigma * h;
  return { value, min: Math.max(0, value - margin), max: value + margin };
}

function pearson(x: number[], y: number[]) {
  const n = x.length;
  if (n < 3) return null;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Conferência retroativa: ajusta com o passado, "prevê" os últimos meses e mede o erro (WAPE). */
function backtest(y: number[], startMonth: number) {
  const hold = Math.min(6, Math.floor(y.length / 4));
  if (hold < 3 || y.length - hold < MIN_POINTS) return null;
  const train = y.slice(0, y.length - hold);
  const model = fit(train, startMonth, train.length >= MIN_SEASONAL);
  let err = 0;
  let tot = 0;
  for (let i = 0; i < hold; i++) {
    const real = y[train.length + i];
    err += Math.abs(real - predict(model, train.length + i).value);
    tot += real;
  }
  return { months: hold, wape: tot > 0 ? err / tot : null };
}

type OrderLite = {
  id: string;
  category: string;
  buildingId: string | null;
  buildingName: string | null;
  openedAt: Date;
  dueAt: Date | null;
  completedAt: Date | null;
  closedAt: Date | null;
  status: string;
};

export async function buildPrevisao(
  access: GestaoOsAccessContext,
  input: { medida: Medida; agrupar: Agrupar; alvo?: string | null; horizonte: number }
) {
  const raw = await prisma.gestaoOsWorkOrder.findMany({
    where: { AND: [ordersWhere(access), { status: { not: 'CANCELLED' } }] },
    select: {
      id: true,
      category: true,
      buildingId: true,
      openedAt: true,
      dueAt: true,
      completedAt: true,
      closedAt: true,
      status: true,
      building: { select: { name: true } }
    },
    orderBy: { openedAt: 'asc' },
    take: 50000
  });
  const orders: OrderLite[] = raw.map((o) => ({ ...o, buildingName: o.building?.name ?? null }));
  const budgets = orders.length
    ? await prisma.gestaoOsBudget.findMany({
        where: { workOrderId: { in: orders.map((o) => o.id) }, status: 'APPROVED' },
        select: {
          workOrderId: true,
          total: true,
          approvedAt: true,
          createdAt: true,
          items: { where: { kind: 'MATERIAL' }, select: { description: true, unit: true, quantity: true, total: true } }
        }
      })
    : [];
  const orderById = new Map(orders.map((o) => [o.id, o]));

  const types = [...new Set(orders.map((o) => o.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const buildings = [...new Map(orders.filter((o) => o.buildingId).map((o) => [o.buildingId!, o.buildingName ?? ''])).entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  const options = { tipos: types.map((t) => ({ value: t, label: t })), imoveis: buildings };

  const match = (o: OrderLite) =>
    input.agrupar === 'geral' || !input.alvo ? true : input.agrupar === 'tipo' ? o.category === input.alvo : o.buildingId === input.alvo;
  const scoped = orders.filter(match);
  const scopedIds = new Set(scoped.map((o) => o.id));
  const objeto =
    input.agrupar === 'geral' || !input.alvo
      ? 'Todas as OS'
      : input.agrupar === 'tipo'
        ? `Tipo de serviço: ${input.alvo}`
        : `Imóvel: ${buildings.find((b) => b.value === input.alvo)?.label ?? input.alvo}`;

  // Séries mensais (só meses completos, do primeiro com dados até o último mês fechado).
  const now = new Date();
  const lastClosed = addMonths(now.getFullYear(), now.getMonth(), -1);
  const qtyByMonth = new Map<string, number>();
  const costByMonth = new Map<string, number>();
  const matByMonth = new Map<string, number>();
  const matAgg = new Map<string, { descricao: string; unidade: string; quantidade: number; valor: number }>();
  let first: { y: number; m: number } | null = null;
  const touch = (d: Date) => {
    const y = d.getFullYear();
    const m = d.getMonth();
    if (!first || y * 12 + m < first.y * 12 + first.m) first = { y, m };
  };
  for (const o of scoped) {
    touch(o.openedAt);
    const k = monthKey(o.openedAt.getFullYear(), o.openedAt.getMonth());
    qtyByMonth.set(k, (qtyByMonth.get(k) ?? 0) + 1);
  }
  for (const b of budgets) {
    if (!scopedIds.has(b.workOrderId)) continue;
    const d = b.approvedAt ?? b.createdAt;
    touch(d);
    const k = monthKey(d.getFullYear(), d.getMonth());
    costByMonth.set(k, (costByMonth.get(k) ?? 0) + Number(b.total));
    for (const it of b.items) {
      matByMonth.set(k, (matByMonth.get(k) ?? 0) + Number(it.total));
      const mk = `${it.description.trim().toLowerCase()}|${it.unit}`;
      const cur = matAgg.get(mk) ?? { descricao: it.description.trim(), unidade: it.unit, quantidade: 0, valor: 0 };
      cur.quantidade += Number(it.quantity);
      cur.valor += Number(it.total);
      matAgg.set(mk, cur);
    }
  }

  const warnings: string[] = [];
  const generatedAt = new Date().toISOString();
  const base = { generatedAt, objeto, medida: input.medida, agrupar: input.agrupar, options, warnings };

  if (!first) return { ...base, ok: false as const, reason: 'Não há OS no histórico para este recorte.' };
  const f = first as { y: number; m: number };
  const keys: string[] = [];
  for (let k = 0; ; k++) {
    const p = addMonths(f.y, f.m, k);
    if (p.y * 12 + p.m > lastClosed.y * 12 + lastClosed.m) break;
    keys.push(monthKey(p.y, p.m));
  }
  const qty = keys.map((k) => qtyByMonth.get(k) ?? 0);
  const cost = keys.map((k) => round2(costByMonth.get(k) ?? 0));
  const mat = keys.map((k) => round2(matByMonth.get(k) ?? 0));
  const y = input.medida === 'qtd' ? qty : input.medida === 'custo' ? cost : mat;
  const n = y.length;
  if (n < MIN_POINTS) {
    return {
      ...base,
      ok: false as const,
      reason: `Histórico curto: há ${n} mês(es) completo(s) e são necessários ao menos ${MIN_POINTS} para projetar.`
    };
  }

  const startMonth = f.m;
  const seasonal = n >= MIN_SEASONAL;
  if (!seasonal) warnings.push(`Histórico de ${n} meses: sem 24 meses completos não dá para medir sazonalidade. A projeção usa só a tendência.`);
  const model = fit(y, startMonth, seasonal);
  const horizonte = Math.min(12, Math.max(1, input.horizonte));
  const forecast = Array.from({ length: horizonte }, (_, i) => {
    const t = n + i;
    const p = predict(model, t);
    const pos = addMonths(f.y, f.m, t);
    const key = monthKey(pos.y, pos.m);
    return {
      mes: key,
      label: monthLabel(key),
      previsto: round2(p.value),
      minimo: round2(p.min),
      maximo: round2(p.max)
    };
  });

  const bt = backtest(y, startMonth);
  const wape = bt?.wape ?? null;
  let confianca: 'alta' | 'media' | 'baixa' = 'baixa';
  if (wape !== null && n >= 18) confianca = wape < 0.15 ? 'alta' : wape < 0.3 ? 'media' : 'baixa';
  if (n < 12) warnings.push('Menos de 12 meses de histórico: a margem de incerteza é grande e a confiança é baixa.');
  if (wape === null) warnings.push('Não foi possível conferir o modelo com os meses recentes (histórico curto).');
  const total = y.reduce((s, v) => s + v, 0);
  if (total === 0) warnings.push('Não houve valor nesta medida no histórico do recorte.');

  const indices = seasonal ? model.s.map((v, m) => ({ mes: MONTHS[m], indice: round2(v) })) : null;
  const peak = indices ? [...indices].sort((a, b) => b.indice - a.indice)[0] : null;
  const low = indices ? [...indices].sort((a, b) => a.indice - b.indice)[0] : null;
  const corr = pearson(qty, cost);
  const materiais = [...matAgg.values()]
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 10)
    .map((m) => ({ ...m, quantidade: Math.round(m.quantidade * 100) / 100, valor: round2(m.valor) }));

  // Recorrência: mesmo tipo no mesmo imóvel.
  const groups = new Map<string, OrderLite[]>();
  for (const o of scoped) {
    if (!o.buildingId) continue;
    const k = `${o.buildingId}|${o.category}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(o);
  }
  const recorrencias = [...groups.values()]
    .filter((g) => g.length >= 3)
    .map((g) => {
      const dates = g.map((o) => o.openedAt.getTime()).sort((a, b) => a - b);
      const gaps = dates.slice(1).map((d, i) => (d - dates[i]) / 86400000);
      const media = gaps.reduce((s, v) => s + v, 0) / gaps.length;
      const last = dates[dates.length - 1];
      const next = last + media * 86400000;
      return {
        imovel: g[0].buildingName ?? '—',
        tipo: g[0].category,
        ocorrencias: g.length,
        intervaloMedioDias: Math.round(media),
        ultima: new Date(last).toISOString(),
        proximaEstimada: new Date(next).toISOString(),
        vencida: next < Date.now()
      };
    })
    .sort((a, b) => b.ocorrencias - a.ocorrencias)
    .slice(0, 15);

  // Prazos por tipo (OS concluídas): tempo médio e % dentro do prazo.
  const prazoBy = new Map<string, { dias: number[]; dentro: number; total: number }>();
  for (const o of scoped) {
    const end = o.completedAt ?? o.closedAt;
    if (!end) continue;
    const cur = prazoBy.get(o.category) ?? { dias: [], dentro: 0, total: 0 };
    cur.dias.push((end.getTime() - o.openedAt.getTime()) / 86400000);
    cur.total += 1;
    if (o.dueAt && end.getTime() <= o.dueAt.getTime()) cur.dentro += 1;
    prazoBy.set(o.category, cur);
  }
  const prazos = [...prazoBy.entries()]
    .map(([tipo, v]) => ({
      tipo,
      concluidas: v.total,
      diasMedios: Math.round((v.dias.reduce((s, d) => s + d, 0) / v.dias.length) * 10) / 10,
      dentroDoPrazo: v.total ? Math.round((v.dentro / v.total) * 100) : null
    }))
    .sort((a, b) => b.concluidas - a.concluidas)
    .slice(0, 10);

  return {
    ...base,
    ok: true as const,
    periodoProjetado: { de: forecast[0].mes, ate: forecast[forecast.length - 1].mes },
    dadosUsados: {
      meses: n,
      de: keys[0],
      ate: keys[n - 1],
      ordens: scoped.length,
      orcamentosAprovados: budgets.filter((b) => scopedIds.has(b.workOrderId)).length
    },
    metodo: {
      nome: seasonal ? 'Tendência linear com sazonalidade mensal' : 'Tendência linear',
      descricao: seasonal
        ? 'Ajusta uma reta de tendência e um índice para cada mês do ano (1,00 = mês médio). A previsão é a tendência multiplicada pelo índice do mês. A margem é de 95%.'
        : 'Ajusta uma reta de tendência ao histórico mensal. A margem é de 95%.',
      tendenciaPorMes: round2(model.b),
      sazonalidade: indices,
      mesPico: peak,
      mesVale: low
    },
    confianca: {
      nivel: confianca,
      erroConferencia: wape === null ? null : round2(wape * 100),
      mesesConferidos: bt?.months ?? 0
    },
    correlacaoQtdCusto: corr === null ? null : round2(corr),
    historico: keys.map((k, i) => ({ mes: k, label: monthLabel(k), valor: y[i], ajustado: round2(model.fitted[i]) })),
    previsao: forecast,
    totalPrevisto: round2(forecast.reduce((s, p) => s + p.previsto, 0)),
    recorrencias,
    prazos,
    materiais,
    aviso:
      'Resultado instrumental, sujeito à avaliação da Administração. A plataforma não gera autorizações, compras ou ordens de serviço a partir desta previsão.'
  };
}
