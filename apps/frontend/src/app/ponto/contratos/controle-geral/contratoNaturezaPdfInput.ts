import type { ExportContratoNaturezaMensalPdfInput } from '@/lib/exportContratoNaturezaMensalPdf';
import type { QueryGastosDetailRow, QueryGastosNaturezaDetailRow } from './buildQueryGastosRows';
import type { NfsContractTotals } from './buildFaturamentoByContractLookup';
import type {
  FaturadoMensalByGastosContractEntry,
  RecebidoMensalByGastosContractEntry
} from './recebidoMensalTypes';
import { buildNaturezaMensal, rotuloMesCurto, type NaturezaMensal } from './contratoNaturezaMensal';
import {
  buildControleGeralFluxoMensalPeriodoSeries,
  buildControleGeralFluxoMensalSeries,
  summarizeControleGeralGastosFluxo,
  type ControleGeralFluxoRowSnapshot
} from './controleGeralGastosFluxo';

/** Dados de um contrato, os mesmos que o modal do contrato recebe. */
export type ContratoFluxoDados = {
  gastosRows: QueryGastosDetailRow[];
  naturezaRows: QueryGastosNaturezaDetailRow[];
  recebidoMensal: RecebidoMensalByGastosContractEntry[];
  faturadoMensal?: FaturadoMensalByGastosContractEntry[];
  totalFaturado?: number;
  nfsTotals?: NfsContractTotals;
  rowSnapshot?: ControleGeralFluxoRowSnapshot;
};

export function totalFaturadoDoCard(
  faturadoMensal: FaturadoMensalByGastosContractEntry[] | undefined,
  totalFaturado: number | undefined
): number | undefined {
  if (!faturadoMensal) return undefined;
  return totalFaturado ?? faturadoMensal.reduce((soma, e) => soma + e.faturado, 0);
}

/**
 * Meses do período selecionado (inclusive), para a média do resumo. Sem período, vai do
 * primeiro ao último mês com gasto.
 */
export function contarMesesPeriodo(periodFrom: string, periodTo: string, meses: string[]): number {
  const ym = (v: string) => {
    const m = /^(\d{4})-(\d{2})/.exec((v ?? '').trim());
    return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
  };
  const inicio = ym(periodFrom) ?? (meses.length ? ym(meses[0]) : null);
  const fim = ym(periodTo) ?? (meses.length ? ym(meses[meses.length - 1]) : null);
  if (inicio == null || fim == null || fim < inicio) return Math.max(1, meses.length);
  return fim - inicio + 1;
}

/**
 * Monta a entrada do PDF de um contrato (quadros, gráficos e tabela por natureza).
 * O modal do contrato e o PDF de vários contratos usam esta mesma conta.
 */
export function buildContratoNaturezaPdfInput(params: {
  contrato: string;
  dados: ContratoFluxoDados;
  periodFrom: string;
  periodTo: string;
  periodoLabel?: string;
  somenteGastos?: boolean;
  /** Já calculado pelo modal; sem ele, é calculado aqui. */
  naturezaMensal?: NaturezaMensal;
}): ExportContratoNaturezaMensalPdfInput {
  const { contrato, dados, periodFrom, periodTo, somenteGastos } = params;
  const naturezaMensal =
    params.naturezaMensal ?? buildNaturezaMensal(dados.naturezaRows, dados.gastosRows, periodFrom, periodTo);
  const fluxoInput = {
    gastosRows: dados.gastosRows,
    recebidoMensal: dados.recebidoMensal,
    faturadoMensal: dados.faturadoMensal
  };
  const stats = summarizeControleGeralGastosFluxo(fluxoInput, dados.nfsTotals, dados.rowSnapshot);
  const meses = naturezaMensal.meses;
  return {
    contrato,
    mesesPeriodo: contarMesesPeriodo(periodFrom, periodTo, meses),
    periodoLabel:
      params.periodoLabel ??
      (meses.length
        ? `Período: ${rotuloMesCurto(meses[0])} a ${rotuloMesCurto(meses[meses.length - 1])}`
        : 'Sem período'),
    dados: naturezaMensal,
    resumo: somenteGastos
      ? undefined
      : {
          faturado: totalFaturadoDoCard(dados.faturadoMensal, dados.totalFaturado),
          gastos: stats.totalSaida,
          recebido: stats.totalEntrada,
          lucro: stats.totalValor
        },
    graficos: {
      acumulado: buildControleGeralFluxoMensalSeries(fluxoInput),
      mensal: buildControleGeralFluxoMensalPeriodoSeries(fluxoInput)
    }
  };
}
