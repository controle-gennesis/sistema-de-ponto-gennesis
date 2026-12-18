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
