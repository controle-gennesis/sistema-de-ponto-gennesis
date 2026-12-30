'use client';

import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, Loader2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import type { QueryGastosDetailRow, QueryGastosNaturezaDetailRow } from './buildQueryGastosRows';
import { buildNaturezaMensal, LINHA_SEM_NATUREZA, rotuloMesCurto, type NaturezaMensal } from './contratoNaturezaMensal';
import type { NfsContractTotals } from './buildFaturamentoByContractLookup';
import type {
  FaturadoMensalByGastosContractEntry,
  RecebidoMensalByGastosContractEntry
} from './recebidoMensalTypes';
import { ControleGeralGastosFluxoCharts } from './ControleGeralGastosFluxoCharts';
import { buildContratoNaturezaPdfInput, totalFaturadoDoCard } from './contratoNaturezaPdfInput';
import type { BoletosEmAbertoResumo } from '@/lib/exportContratoNaturezaMensalPdf';
import {
  calcularMeioAMeio,
  calcularMetasCusto,
  calcularMetasEntrada,
  formatarMeioAMeio,
  formatarPctMeta,
  formatarPctMetaCusto,
  type MetaLucro
} from './metaEntrada';
import {
  summarizeControleGeralGastosFluxo,
  type ControleGeralFluxoRowSnapshot
} from './controleGeralGastosFluxo';

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function FluxoStatCards({
  totalSaida,
  totalEntrada,
  totalValor,
  totalFaturado
}: {
  totalSaida: number;
  totalEntrada: number;
  totalValor: number;
  /** Quando informado, aparece o card Faturado antes de Gastos. */
  totalFaturado?: number;
}) {
  return (
    <div className="mb-4 overflow-hidden rounded-lg border border-gray-200 bg-gray-50/50 dark:border-gray-700 dark:bg-gray-900/30">
      <div
        className={`grid grid-cols-1 divide-y divide-gray-200 dark:divide-gray-700 sm:divide-x sm:divide-y-0 ${
          totalFaturado != null ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        {totalFaturado != null ? (
          <div className="min-w-0 px-4 py-3.5 sm:px-5">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Faturado</p>
            <p className="mt-1 truncate text-base font-semibold tabular-nums text-amber-600 sm:text-lg dark:text-amber-400">
              {formatCurrency(totalFaturado)}
            </p>
          </div>
        ) : null}
        <div className="min-w-0 px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Gastos</p>
          <p className="mt-1 truncate text-base font-semibold tabular-nums text-red-600 sm:text-lg dark:text-red-400">
            {formatCurrency(totalSaida)}
          </p>
        </div>
        <div className="min-w-0 px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Recebido</p>
          <p className="mt-1 truncate text-base font-semibold tabular-nums text-green-600 sm:text-lg dark:text-green-400">
            {formatCurrency(totalEntrada)}
          </p>
        </div>
        <div className="min-w-0 px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Lucro líquido</p>
          <p
            className={`mt-1 truncate text-base font-semibold tabular-nums sm:text-lg ${
              totalValor >= 0
                ? 'text-green-600 dark:text-green-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatCurrency(totalValor)}
          </p>
        </div>
      </div>
    </div>
  );
}


type QuadroMeta = {
  meta: MetaLucro;
  atingida: boolean;
  semBase: boolean;
  principal: string;
  detalhe: string;
  meioAMeio: string | null;
};

/** Uma linha de metas (entrada ou custo): 4 quadros com a cor de cada meta, verde quando atingida. */
function LinhaMetas({ titulo, descricao, quadros }: { titulo: string; descricao: string; quadros: QuadroMeta[] }) {
  return (
    <div className="mb-4 overflow-hidden rounded-lg border border-gray-200 bg-gray-50/50 dark:border-gray-700 dark:bg-gray-900/30">
      <div className="border-b border-gray-200 px-4 py-2.5 dark:border-gray-700 sm:px-5">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{titulo}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{descricao}</p>
      </div>
      <div className="grid grid-cols-1 divide-y divide-gray-200 dark:divide-gray-700 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {quadros.map(({ meta, atingida, semBase, principal, detalhe, meioAMeio }) => (
          <div key={meta.rotulo} className="relative min-w-0 px-4 py-3 sm:px-5">
            <span className={`absolute inset-x-0 top-0 h-1 ${atingida ? 'bg-green-500' : meta.barra}`} aria-hidden />
            <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
              <span className={`h-2 w-2 shrink-0 rounded-full ${atingida ? 'bg-green-500' : meta.barra}`} aria-hidden />
              {meta.rotulo}
            </p>
            <p
              className={`mt-1 truncate text-base font-semibold tabular-nums sm:text-lg ${
                atingida ? 'text-green-600 dark:text-green-400' : meta.valor
              }`}
              title={semBase ? 'Sem recebimentos: não há base para calcular o percentual.' : undefined}
            >
              {principal}
            </p>
            <p className="truncate text-xs tabular-nums text-gray-500 dark:text-gray-400">{detalhe}</p>
            {meioAMeio ? (
              <p className="mt-0.5 text-[11px] leading-snug tabular-nums text-gray-400 dark:text-gray-500" title={meioAMeio}>
                {meioAMeio}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Meta de entrada (quanto o recebido precisa crescer) e Meta de custo (quanto o gasto precisa
 * baixar) para o lucro líquido chegar a cada meta; cada quadro traz também o meio a meio.
 */
function MetasContrato({ totalSaida, totalEntrada }: { totalSaida: number; totalEntrada: number }) {
  const meio = (meta: MetaLucro) => {
    const mm = calcularMeioAMeio(totalSaida, totalEntrada, meta);
    return mm ? formatarMeioAMeio(mm) : null;
  };
  const entrada: QuadroMeta[] = calcularMetasEntrada(totalSaida, totalEntrada).map((r) => ({
    meta: r.meta,
    atingida: r.atingida,
    semBase: r.semBase,
    principal: formatarPctMeta(r),
    detalhe: r.atingida ? 'Meta já atingida' : `Recebido necessário: ${formatCurrency(r.necessario)}`,
    meioAMeio: r.atingida ? null : meio(r.meta)
  }));
  const custo: QuadroMeta[] = calcularMetasCusto(totalSaida, totalEntrada).map((r) => ({
    meta: r.meta,
    atingida: r.atingida,
    semBase: r.semBase,
    principal: formatarPctMetaCusto(r),
    detalhe: r.atingida ? 'Meta já atingida' : `Gasto máximo: ${formatCurrency(r.gastoMaximo)}`,
    meioAMeio: r.atingida ? null : meio(r.meta)
  }));
  return (
    <>
      <LinhaMetas
        titulo="Meta de entrada"
        descricao="Porcentagem necessária de aumento nos orçamentos para atingir as metas abaixo"
        quadros={entrada}
      />
      <LinhaMetas
        titulo="Meta de custo"
        descricao="Porcentagem necessária de redução nos gastos para atingir as metas abaixo"
        quadros={custo}
      />
    </>
  );
}

/** Histórico do contrato por mês × natureza orçamentária, com subtotal por grupo e total de cada mês. */
function TabelaNaturezaMensal({ dados }: { dados: NaturezaMensal }) {
  const fmt = (v: number | undefined) =>
    v == null || Math.abs(v) < 0.005
      ? '—'
      : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const celulas = (valores: Record<string, number>, total: number, classe: string) => (
    <>
      {dados.meses.map((ym) => (
        <td key={ym} className={`whitespace-nowrap px-3 py-1.5 text-right tabular-nums ${classe}`}>
          {fmt(valores[ym])}
        </td>
      ))}
      <td className={`whitespace-nowrap px-3 py-1.5 text-right font-semibold tabular-nums ${classe}`}>{fmt(total)}</td>
    </>
  );
  const colunaFixa = 'sticky left-0 z-10 min-w-[16rem] max-w-[22rem] px-3 py-1.5 text-left';
  return (
    <div className="max-h-[60vh] overflow-auto rounded-lg border border-gray-200 dark:border-gray-700">
      <table className="min-w-full text-xs">
        <thead className="sticky top-0 z-20 bg-gray-100 text-gray-600 dark:bg-gray-900 dark:text-gray-300">
          <tr>
            <th className={`${colunaFixa} bg-gray-100 font-semibold dark:bg-gray-900`}>Natureza orçamentária</th>
            {dados.meses.map((ym) => (
              <th key={ym} className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                {rotuloMesCurto(ym)}
              </th>
            ))}
            <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {dados.grupos.map((g) => {
            const unica = g.linhas.length === 1 && g.linhas[0].natureza === g.label;
            return (
              <React.Fragment key={g.label}>
                <tr className="bg-gray-50 font-semibold text-gray-900 dark:bg-gray-800/80 dark:text-gray-100">
                  <td className={`${colunaFixa} bg-gray-50 dark:bg-gray-800`} title={g.label}>
                    {g.label === LINHA_SEM_NATUREZA ? <span className="italic">{g.label}</span> : g.label}
                  </td>
                  {celulas(g.subtotalPorMes, g.subtotal, '')}
                </tr>
                {unica
                  ? null
                  : g.linhas.map((l) => (
                      <tr key={`${g.label}:${l.natureza}`} className="text-gray-700 dark:text-gray-300">
                        <td className={`${colunaFixa} bg-white pl-7 dark:bg-gray-800`} title={l.natureza}>
                          <span className="line-clamp-1">{l.natureza}</span>
                        </td>
                        {celulas(l.porMes, l.total, '')}
                      </tr>
                    ))}
              </React.Fragment>
            );
          })}
        </tbody>
        <tfoot className="sticky bottom-0 z-20 bg-gray-200 font-bold text-gray-900 dark:bg-gray-900 dark:text-gray-100">
          <tr>
            <td className={`${colunaFixa} bg-gray-200 dark:bg-gray-900`}>Total do mês</td>
            {celulas(dados.totalPorMes, dados.total, '')}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type ControleGeralFluxoDetalheModalProps = {
  /** Boletos em aberto do contrato (Controle de Boletos), para o Resumo dos contratos do PDF. */
  boletosEmAberto?: BoletosEmAbertoResumo;
  isOpen: boolean;
  onClose: () => void;
  title: string;
  contractName: string | null;
  rows: QueryGastosDetailRow[];
  recebidoMensal?: RecebidoMensalByGastosContractEntry[];
  /** Faturado (Valor Bruto das NF's) por mês de emissão; com ele o modal mostra a linha e o card Faturado. */
  faturadoMensal?: FaturadoMensalByGastosContractEntry[];
  /** Total faturado do card (o mesmo da tabela). Sem ele, soma o faturado mensal. */
  totalFaturado?: number;
  nfsTotals?: NfsContractTotals;
  /** Totais da linha selecionada na tabela (prioridade sobre recálculo da série). */
  rowSnapshot?: ControleGeralFluxoRowSnapshot;
  titleSuffix?: string;
  loadingRecebido?: boolean;
  /** Linhas do TOTVS por natureza deste contrato: com elas o modal mostra o histórico mês × natureza. */
  naturezaRows?: QueryGastosNaturezaDetailRow[];
  periodFrom?: string;
  periodTo?: string;
  /** Texto do período no PDF (ex.: "Período: 01/2025 a 12/2026"). */
  periodoLabel?: string;
  /** Telas sem faturamento (Gastos Operacionais): mostra só o card de Gastos. */
  somenteGastos?: boolean;
};

export function ControleGeralFluxoDetalheModal({
  isOpen,
  onClose,
  title,
  rows,
  recebidoMensal = [],
  faturadoMensal,
  totalFaturado,
  nfsTotals,
  rowSnapshot,
  titleSuffix,
  loadingRecebido = false,
  contractName,
  naturezaRows,
  periodFrom = '',
  periodTo = '',
  periodoLabel,
  somenteGastos = false,
  boletosEmAberto
}: ControleGeralFluxoDetalheModalProps) {
  const [exportando, setExportando] = useState(false);
  const naturezaMensal = useMemo(
    () => (naturezaRows ? buildNaturezaMensal(naturezaRows, rows, periodFrom, periodTo) : null),
    [naturezaRows, rows, periodFrom, periodTo]
  );
  const exportarPdf = async () => {
    if (!naturezaMensal) return;
    setExportando(true);
    try {
      const { exportContratoNaturezaMensalPdf } = await import('@/lib/exportContratoNaturezaMensalPdf');
      await exportContratoNaturezaMensalPdf({
        ...buildContratoNaturezaPdfInput({
          contrato: contractName ?? title,
          dados: {
            gastosRows: rows,
            naturezaRows: naturezaRows ?? [],
            recebidoMensal,
            faturadoMensal,
            totalFaturado,
            nfsTotals,
            rowSnapshot
          },
          periodFrom,
          periodTo,
          periodoLabel,
          somenteGastos,
          naturezaMensal
        }),
        boletos: boletosEmAberto
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível gerar o PDF.');
    } finally {
      setExportando(false);
    }
  };

  const fluxoInput = useMemo(
    () => ({ gastosRows: rows, recebidoMensal, faturadoMensal }),
    [rows, recebidoMensal, faturadoMensal]
  );

  const stats = useMemo(
    () => summarizeControleGeralGastosFluxo(fluxoInput, nfsTotals, rowSnapshot),
    [fluxoInput, nfsTotals, rowSnapshot]
  );

  const gastosMonthCount = useMemo(() => {
    const keys = new Set<string>();
    for (const row of rows) {
      keys.add(`${row.year}-${String(row.month).padStart(2, '0')}`);
    }
    return keys.size;
  }, [rows]);

  if (!isOpen) return null;

  const hasData = rows.length > 0 || recebidoMensal.length > 0 || (faturadoMensal?.length ?? 0) > 0;
  const faturadoCard = totalFaturadoDoCard(faturadoMensal, totalFaturado);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} size={naturezaMensal ? 'full' : 'xl'} closeOnOverlayClick>
      {somenteGastos ? (
        <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50/50 px-4 py-3.5 dark:border-gray-700 dark:bg-gray-900/30 sm:px-5">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Gastos</p>
          <p className="mt-1 text-base font-semibold tabular-nums text-red-600 sm:text-lg dark:text-red-400">
            {formatCurrency(stats.totalSaida)}
          </p>
        </div>
      ) : (
        <>
        <MetasContrato totalSaida={stats.totalSaida} totalEntrada={stats.totalEntrada} />
        <h3 className="mb-2 mt-8 text-sm font-semibold text-gray-900 dark:text-gray-100">Indicadores</h3>
        <FluxoStatCards
          totalSaida={stats.totalSaida}
          totalEntrada={stats.totalEntrada}
          totalValor={stats.totalValor}
          totalFaturado={faturadoCard}
        />
        </>
      )}

      {loadingRecebido ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500 dark:text-gray-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando faturamento e recebidos das NF&apos;s...
        </div>
      ) : !hasData ? (
        <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
          Nenhum dado encontrado para este contrato e filtros selecionados.
        </p>
      ) : (
        <>
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
            {gastosMonthCount} mês(es) de apuração com gastos
            {faturadoMensal ? ` · ${faturadoMensal.length} mês(es) com faturamento (emissão das NF's)` : ''} ·{' '}
            {recebidoMensal.length} mês(es) com recebimentos na coluna Recebido das NF&apos;s.
          </p>
          <ControleGeralGastosFluxoCharts input={fluxoInput} titleSuffix={titleSuffix} />
          {naturezaMensal ? (
            <section className="mt-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                    Gastos por natureza orçamentária
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Cada mês do período, com subtotal por grupo e o total do mês (igual ao da tabela).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void exportarPdf()}
                  disabled={exportando || naturezaMensal.meses.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {exportando ? 'Gerando PDF…' : 'Exportar PDF'}
                </button>
              </div>
              {naturezaMensal.meses.length === 0 ? (
                <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
                  Nenhum gasto por natureza no período.
                </p>
              ) : (
                <TabelaNaturezaMensal dados={naturezaMensal} />
              )}
            </section>
          ) : null}
        </>
      )}
    </Modal>
  );
}
