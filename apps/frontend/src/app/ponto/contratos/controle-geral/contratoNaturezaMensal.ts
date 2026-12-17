import {
  gastosNaturezaTotalContribution,
  rowPaymentDateIntersectsGastosPeriod,
  type QueryGastosDetailRow,
  type QueryGastosNaturezaDetailRow
} from './buildQueryGastosRows';
import {
  normalizeGastosOperacionaisNaturezaKey,
  resolveGastosNaturezaModalEntry
} from './gastosOperacionaisAllowedNaturezas';

/**
 * Histórico de gastos de um contrato por mês × natureza orçamentária (modal do contrato e PDF).
 * Usa as mesmas linhas do TOTVS da tabela (sem chamada nova). Os gastos sem natureza — planilha até 2024
 * ou diferenças de arredondamento — entram numa linha à parte, para o total de cada mês bater com a tabela.
 */
export const LINHA_SEM_NATUREZA = 'Demais gastos (planilha até 2024 / sem natureza TOTVS)';
const GRUPO_SEM_BLOCO = 'Outras naturezas';

export type NaturezaMensalLinha = {
  natureza: string;
  porMes: Record<string, number>;
  total: number;
};

export type NaturezaMensalGrupo = {
  label: string;
  linhas: NaturezaMensalLinha[];
  subtotalPorMes: Record<string, number>;
  subtotal: number;
};

export type NaturezaMensal = {
  /** Meses (YYYY-MM) em ordem. */
  meses: string[];
  grupos: NaturezaMensalGrupo[];
  totalPorMes: Record<string, number>;
  total: number;
};

const chaveMes = (row: { year: number; month: number }) => `${row.year}-${String(row.month).padStart(2, '0')}`;

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const rotuloMesCurto = (ym: string) => `${MESES_CURTOS[Number(ym.slice(5, 7)) - 1] ?? ym}/${ym.slice(2, 4)}`;

export function buildNaturezaMensal(
  naturezaRows: readonly QueryGastosNaturezaDetailRow[],
  gastosRows: readonly QueryGastosDetailRow[],
  periodFrom: string,
  periodTo: string
): NaturezaMensal {
  type Acc = { natureza: string; grupo: string; porMes: Map<string, number> };
  const porNatureza = new Map<string, Acc>();
  const somaNaturezaMes = new Map<string, number>();

  for (const row of naturezaRows) {
    if (!rowPaymentDateIntersectsGastosPeriod(row, periodFrom, periodTo)) continue;
    const label = (row.natureza ?? '').trim();
    if (!label || label === '—' || label === '-') continue;
    const entry = resolveGastosNaturezaModalEntry(label);
    const chave = entry
      ? `${entry.leafBlockId}:${normalizeGastosOperacionaisNaturezaKey(entry.canonicalLabel)}`
      : normalizeGastosOperacionaisNaturezaKey(label) || label;
    const grupo = entry ? entry.pathLabels[entry.pathLabels.length - 1] ?? entry.leafBlockId : GRUPO_SEM_BLOCO;
    const valor = gastosNaturezaTotalContribution(label, row.total);
    const ym = chaveMes(row);
    let acc = porNatureza.get(chave);
    if (!acc) {
      acc = { natureza: entry?.canonicalLabel ?? label, grupo, porMes: new Map() };
      porNatureza.set(chave, acc);
    }
    acc.porMes.set(ym, (acc.porMes.get(ym) ?? 0) + valor);
    somaNaturezaMes.set(ym, (somaNaturezaMes.get(ym) ?? 0) + valor);
  }

  // Total de cada mês da tabela (mesmas linhas do gráfico); a diferença vira "Demais gastos".
  const totalTabelaMes = new Map<string, number>();
  for (const row of gastosRows) {
    const ym = chaveMes(row);
    totalTabelaMes.set(ym, (totalTabelaMes.get(ym) ?? 0) + row.total);
  }
  const semNatureza = new Map<string, number>();
  for (const [ym, total] of totalTabelaMes) {
    const residual = total - (somaNaturezaMes.get(ym) ?? 0);
    if (Math.abs(residual) >= 0.01) semNatureza.set(ym, residual);
  }

  const meses = [...new Set([...somaNaturezaMes.keys(), ...totalTabelaMes.keys()])].sort();
  const paraRecord = (m: Map<string, number>) => Object.fromEntries(m) as Record<string, number>;
  const somar = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

  const gruposMap = new Map<string, NaturezaMensalLinha[]>();
  for (const acc of porNatureza.values()) {
    const linha = { natureza: acc.natureza, porMes: paraRecord(acc.porMes), total: somar(acc.porMes) };
    if (Math.abs(linha.total) < 0.005 && [...acc.porMes.values()].every((v) => Math.abs(v) < 0.005)) continue;
    const lista = gruposMap.get(acc.grupo);
    if (lista) lista.push(linha);
    else gruposMap.set(acc.grupo, [linha]);
  }
  if (semNatureza.size > 0) {
    gruposMap.set(LINHA_SEM_NATUREZA, [
      { natureza: LINHA_SEM_NATUREZA, porMes: paraRecord(semNatureza), total: somar(semNatureza) }
    ]);
  }

  const grupos: NaturezaMensalGrupo[] = [...gruposMap.entries()]
    .map(([label, linhas]) => {
      linhas.sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
      const subtotalPorMes: Record<string, number> = {};
      for (const l of linhas) for (const [ym, v] of Object.entries(l.porMes)) subtotalPorMes[ym] = (subtotalPorMes[ym] ?? 0) + v;
      return { label, linhas, subtotalPorMes, subtotal: linhas.reduce((s, l) => s + l.total, 0) };
    })
    .sort((a, b) => {
      // Blocos do catálogo em ordem; "Outras naturezas" e "Demais gastos" no fim.
      const peso = (g: string) => (g === LINHA_SEM_NATUREZA ? 2 : g === GRUPO_SEM_BLOCO ? 1 : 0);
      return peso(a.label) - peso(b.label) || a.label.localeCompare(b.label, 'pt-BR', { numeric: true });
    });

  const totalPorMes: Record<string, number> = {};
  for (const g of grupos) for (const [ym, v] of Object.entries(g.subtotalPorMes)) totalPorMes[ym] = (totalPorMes[ym] ?? 0) + v;
  return { meses, grupos, totalPorMes, total: grupos.reduce((s, g) => s + g.subtotal, 0) };
}
