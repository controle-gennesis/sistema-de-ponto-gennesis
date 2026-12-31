'use client';

import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  ExternalLink,
  EyeOff,
  Filter,
  Gauge,
  Loader2,
  Plus,
  PiggyBank,
  RefreshCw,
  RotateCcw,
  Settings2,
  Tags,
  Wallet,
  X
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { exportGastosOperacionaisPdf } from '@/lib/exportGastosOperacionaisPdf';
import {
  exportControleGeralContratosPdf,
  type ExportControleGeralContratosPdfInput
} from '@/lib/exportControleGeralContratosPdf';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { Modal } from '@/components/ui/Modal';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { ResizableTh } from './ColumnResizeHandle';
import {
  useControleGeralColumnWidths,
  type ControleGeralColumnWidth
} from './useControleGeralColumnWidths';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import {
  formatCurrencyInputBrFromNumber,
  maskCurrencyInputBrOrEmpty,
  parseCurrencyInputBr
} from '@/lib/maskCurrencyBr';
import {
  aggregateGastosDetailRows,
  aggregateGastosNaturezaRows,
  getGastosNaturezaAggRowKey,
  groupGastosNaturezaModalRows,
  gastosNaturezaTotalContribution,
  EMPTY_GASTOS_OPERACIONAIS_FILTERS,
  createControleGeralDefaultPeriodFilters,
  getCurrentCalendarMonthPeriodBounds,
  parseGastosPeriodYmd,
  filterGastosDetailRows,
  filterGastosDetailRowsByPolo,
  filterRowsByAllowedContracts,
  formatGastosPeriodFilterLabel,
  getGastosFilterOptions,
  getGastosPoloFilterOptions,
  getSingleCalendarMonthFromPeriod,
  getSingleYearFromPeriod,
  mergeCatalogContractsIntoGastosRows,
  type GastosOperacionaisPoloFilterOptions,
  groupGastosRowsByLocality,
  groupGastosRowsByPolo,
  type GastosOperacionaisFilters,
  type QueryGastosDetailRow,
  type QueryGastosNaturezaDetailRow,
  type GastosNaturezaAggRow
} from './buildQueryGastosRows';
import {
  GastosNaturezaSolicitacoesBreakdown,
  formatGastosNaturezaSolicitacaoDataLabel,
  resolveGastosNaturezaSolicitacaoTitulo,
  type GastosNaturezaSolicitacaoRow
} from './gastosNaturezaSolicitacoesBreakdown';
import {
  getAllCatalogContractKeys,
  getContractLocality,
  getGastosContractAggregateKey,
  getLocalityLabel,
  GASTOS_OPERACIONAIS_CONTRACT_ORDER,
  inferContractLocalityFromHints,
  normalizeContractOrderKey,
  normalizeGastosOperacionaisContractName,
  resolveVisibleLocalityItems
} from './gastosOperacionaisContractOrder';
import {
  findNewSpreadsheetContracts,
  loadKnownSpreadsheetContracts,
  markSpreadsheetContractsAsKnown,
  saveKnownSpreadsheetContracts
} from './controleGeralKnownSpreadsheetContracts';
import {
  applyContractLocalityOverride,
  contractMatchesLocalitiesWithOverrides,
  getEffectiveContractLocality,
  loadGastosLocalityOverridesWithCatalogSeed,
  saveGastosLocalityOverrides,
  SEM_LOCALIDADE_KEY,
  SEM_LOCALIDADE_LABEL,
  type EffectiveContractLocality,
  type GastosOperacionaisLocalityOverrideMap
} from './gastosOperacionaisLocalityOverrides';
import {
  loadGastosLocalitiesCatalog,
  type GastosLocalityItem
} from './gastosOperacionaisLocalitiesStore';
import { GastosLocalitiesManageModal } from './GastosLocalitiesManageModal';
import {
  GastosNaturezasManageModal,
  type GastosTotvsNaturezaCatalogRow
} from './GastosNaturezasManageModal';
import {
  countNewTotvsNaturezas,
  loadGastosNaturezasConfigStore
} from './gastosOperacionaisNaturezasStore';
import {
  addControleGeralExcludedContracts,
  clearControleGeralExcludedContracts,
  isContractExcludedFromControleGeralView,
  loadControleGeralExcludedContracts,
  removeControleGeralExcludedContract
} from './controleGeralExcludedContracts';
import {
  buildFaturamentoByContractLookup,
  resolveContractContaVinculada,
  resolveContractFaturamento,
  resolveContractLiquido,
  resolveContractNfsLoadError,
  resolveContractNfsTotals,
  resolveContractRecebido,
  type FaturamentoByGastosContractEntry
} from './buildFaturamentoByContractLookup';
import {
  buildGastosContractDetailLookup,
  resolveGastosContractDetailPath,
  type ContractDetailLookupSource
} from './buildGastosContractDetailLookup';
import { buildContratoNaturezaPdfInput, type ContratoFluxoDados } from './contratoNaturezaPdfInput';
import type { BoletosEmAbertoResumo } from '@/lib/exportContratoNaturezaMensalPdf';
import { ControleGeralFluxoDetalheModal } from './ControleGeralFluxoDetalheModal';
import { IndicadoresMetasSelecaoModal } from './IndicadoresMetasSelecaoModal';
import { chaveContratoIndicadores } from './indicadoresMetasRetirados';
import {
  alignRecebidoMensalSeriesToTotal,
  filterGastosDetailRowsForContract,
  filterRecebidoMensalForContractExact,
  filterFaturadoMensalForContractExact,
  clipMensalToPeriod,
  type ControleGeralFluxoRowSnapshot
} from './controleGeralGastosFluxo';
import type {
  FaturadoMensalByGastosContractEntry,
  RecebidoMensalByGastosContractEntry
} from './recebidoMensalTypes';
import {
  ControleGeralTetoOrcamentarioModal,
  type TetoOrcamentarioFormPrefill
} from './ControleGeralTetoOrcamentarioModal';
import { ControleGeralPrevisaoGastosMensalPanel } from './ControleGeralPrevisaoGastosMensalPanel';
import {
  buildTetoOrcamentarioLookup,
  resolveContractTetoOrcamentario,
  type ControleGeralTetoOrcamentarioEntry
} from './tetoOrcamentario';

export type GastosOperacionaisRow = {
  rowKey: string;
  contract: string;
  mesesApuracao: number;
  anoMin: number;
  anoMax: number;
  totalAcumulado: number;
  polo?: string | null;
  faturamentoAcumulado?: number;
  liquidoAcumulado?: number;
  recebidoAcumulado?: number;
  /** Erro de captura NFS — não tratar totais como zero real. */
  nfsLoadError?: string;
  /** null = contrato sem coluna Conta Vinculada na planilha de NF's. */
  contaVinculadaAcumulado?: number | null;
  tetoOrcamentario?: number;
};

function formatMonthNavigatorLabel(periodFrom: string): string {
  const parsed = parseGastosPeriodYmd(periodFrom) ?? new Date();
  return parsed.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

function shiftCalendarMonthPeriod(periodFrom: string, delta: -1 | 1): { from: string; to: string } {
  const parsed = parseGastosPeriodYmd(periodFrom) ?? new Date();
  const target = new Date(parsed.getFullYear(), parsed.getMonth() + delta, 1);
  return getCurrentCalendarMonthPeriodBounds(target);
}

function MonthPeriodNavigator({
  periodFrom,
  onShift
}: {
  periodFrom: string;
  onShift: (delta: -1 | 1) => void;
}) {
  return (
    <div className="inline-flex items-center rounded-full border border-gray-200 bg-white p-0.5 shadow-sm dark:border-gray-600 dark:bg-gray-800">
      <button
        type="button"
        onClick={() => onShift(-1)}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
        aria-label="Mês anterior"
        title="Mês anterior"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
      </button>
      <span className="min-w-[9.25rem] px-1 text-center text-sm font-semibold text-gray-900 dark:text-gray-100">
        {formatMonthNavigatorLabel(periodFrom)}
      </span>
      <button
        type="button"
        onClick={() => onShift(1)}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
        aria-label="Próximo mês"
        title="Próximo mês"
      >
        <ChevronRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

const MONTH_OPTIONS = [
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' }
];

type ControleGeralGastosOperacionaisPanelProps = {
  detailRows: QueryGastosDetailRow[];
  /** Detalhe por natureza (TOTVS RM) para drill-down ao clicar na linha. */
  naturezaDetailRows?: QueryGastosNaturezaDetailRow[];
  /** Catálogo bruto de naturezas vindas do TOTVS RM (mapeadas ou não). */
  totvsNaturezaCatalog?: readonly GastosTotvsNaturezaCatalogRow[];
  isLoading: boolean;
  /** Gastos ainda estão sendo buscados; o cache não deve parecer definitivo. */
  isDataRefreshing?: boolean;
  fetchedAt?: string;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  /** Quando definido, limita grupos às keys informadas (ainda respeitando o catálogo dinâmico). */
  visibleLocalities?: readonly string[];
  /** Exibe botão de exportação em PDF (módulo Gastos Operacionais). */
  showPdfExport?: boolean;
  /** Exibe botão para gerenciar o catálogo de naturezas (módulo Gastos Operacionais). */
  showNaturezasCatalogButton?: boolean;
  /** Após alterar naturezas no servidor, refetch dos gastos. */
  onNaturezasTotalsRefresh?: () => void;
  /** Permite ocultar linhas da visualização (somente Custo e Faturamento). */
  enableRowExclusion?: boolean;
  /** Oculta a coluna de localidade na tabela. */
  hideLocalityColumn?: boolean;
  /** Oculta o filtro de contrato (mantém allowlist / dados). */
  hideContractFilter?: boolean;
  /** Oculta o filtro de localidade/polo. */
  hideLocalityFilter?: boolean;
  /** Exibe polo vindo da API (somente leitura) em vez de localidade editável. */
  readOnlyPoloColumn?: boolean;
  panelTitle?: string;
  /** Título do PDF exportado (padrão: Controle de Contratos). */
  pdfTitle?: string;
  /**
   * Só consulta (Controladoria Gennesis): esconde o botão de filtro, o cadastro de teto e os controles
   * de ocultar contratos — os contratos já ocultos no módulo continuam fora da conta.
   */
  readOnly?: boolean;
  /** Filtros vindos de fora (período, contratos); substituem os do painel quando mudam. */
  externalFilters?: Partial<GastosOperacionaisFilters>;
  /** Recebe a função que monta os dados do PDF com o que está na tela (para exportar junto com outros relatórios). */
  onPdfInputBuilderChange?: (builder: (() => ExportControleGeralContratosPdfInput | null) | null) => void;
  panelDescription?: string;
  totalColumnLabel?: string;
  /** Exibe faturamento bruto (NF's) por contrato — somente Custo e Faturamento. */
  showFaturamentoColumn?: boolean;
  /** Exibe teto orçamentário mensal e formulário de cadastro — Controle Geral. */
  showTetoOrcamentarioColumn?: boolean;
  /** Gastos Operacionais: boletos em aberto (Controle de Boletos) e Total + boletos. */
  showPrevisaoBoletosColumn?: boolean;
  /** Incrementa para forçar atualização dos dados da planilha e das NF's. */
  dataRefreshNonce?: number;
  /** Permite abrir a página de detalhes do contrato cadastrado. */
  showContractDetails?: boolean;
  contractsForDetailLookup?: readonly ContractDetailLookupSource[];
  /** Oculta "Atualizado em" e botão "Atualizar planilha" no cabeçalho. */
  hideDataRefreshControls?: boolean;
  /** Filtros em linha (padrão histórico OS / contratos), sem caixa cinza. */
  inlineFilters?: boolean;
  /** @deprecated Exportação no cabeçalho usa estilo outline quando inlineFilters está ativo. */
  primaryExportButton?: boolean;
  /** Habilita modal de detalhes/gráficos ao clicar no contrato (Controle Geral). */
  enableContractFluxoModal?: boolean;
  /** Checkboxes nas linhas e botão para gerar um PDF com o histórico de todos os contratos marcados. */
  enableBatchContractPdf?: boolean;
  /** Abre com Data inicial e Data final no mês atual (Gastos Operacionais). */
  defaultCurrentMonthPeriod?: boolean;
  /** Polos já marcados ao abrir a tela (Gastos Operacionais). */
  defaultPolos?: string[];
  /** Cada contrato pode ser aberto para mostrar linhas de detalhe (ex.: prédios) com valores digitados, por mês e ano. */
  enableContractBreakdown?: boolean;
  /** Exibe o quadrante Previsão de Gastos Mensal (mesmos CC / filtros / ocultos). */
  showPrevisaoGastosMensal?: boolean;
  /**
   * Quando definido, restringe o painel a esses contratos (allowlist).
   * Usado no módulo de sócios para não expor os demais CCs.
   */
  allowedContracts?: readonly string[];
  /** Contratos adicionais sempre incluídos (ex.: MAPA no Controle Geral). */
  extraContracts?: readonly string[];
  /** Dados da seção "Controle geral" para incluir no PDF completo. */
  overviewForExport?: {
    contracts: Array<{
      name: string;
      number: string;
      costCenter?: { code?: string; name?: string } | null;
      faturamentoAcumulado: number;
      faturamentoAnual: number;
      faturamentoAnualAplica?: boolean;
      totalProducaoSemanal: number;
      valorOrcado: number;
      pendenteFaturamento: number;
    }>;
    filterYear?: number | null;
    searchTerm?: string;
  };
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function ValueLoadingMark() {
  return (
    <span
      className="inline-flex items-center justify-center text-gray-400 dark:text-gray-500"
      role="status"
      aria-label="Carregando"
      title="Carregando"
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
    </span>
  );
}

function renderPendingValue(pending: boolean, value: React.ReactNode) {
  return pending ? <ValueLoadingMark /> : value;
}

function renderNfsAmountOrError(
  value: number | undefined,
  loadError: string | undefined,
  onRetry?: () => void
) {
  if (loadError) {
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRetry?.();
        }}
        title={`${loadError} Clique para recarregar.`}
        className="mx-auto block max-w-[9.5rem] rounded-md px-1 py-0.5 text-left text-[11px] font-semibold leading-snug text-amber-700 underline-offset-2 hover:underline dark:text-amber-300"
      >
        Erro na captura — recarregue
      </button>
    );
  }
  return formatCurrency(value ?? 0);
}

function formatGastosNaturezaDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function gastosNaturezaModalValueClassName(value: number): string {
  if (value > 0) return 'text-green-600 dark:text-green-400';
  if (value < 0) return 'text-red-600 dark:text-red-400';
  return 'text-gray-600 dark:text-gray-400';
}

function calcGastoFaturamentoPercent(gastos: number, faturamento: number): number | null {
  if (!Number.isFinite(faturamento) || faturamento <= 0) return null;
  return (Math.abs(gastos) / faturamento) * 100;
}

function formatGastoFaturamentoPercent(gastos: number, faturamento: number): string {
  const percent = calcGastoFaturamentoPercent(gastos, faturamento);
  if (percent == null) return '—';
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(percent)}%`;
}

function gastoFaturamentoPercentClassName(gastos: number, faturamento: number): string {
  const percent = calcGastoFaturamentoPercent(gastos, faturamento);
  if (percent == null) return 'text-gray-500 dark:text-gray-400';
  if (percent >= 70) return 'text-red-600 dark:text-red-400';
  return 'text-green-600 dark:text-green-400';
}

function calcGastoRecebidoPercent(gastos: number, recebido: number): number | null {
  if (!Number.isFinite(recebido) || recebido <= 0) return null;
  return (Math.abs(gastos) / recebido) * 100;
}

function formatGastoRecebidoPercent(gastos: number, recebido: number): string {
  const percent = calcGastoRecebidoPercent(gastos, recebido);
  if (percent == null) return '—';
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(percent)}%`;
}

function gastoRecebidoPercentClassName(gastos: number, recebido: number): string {
  const percent = calcGastoRecebidoPercent(gastos, recebido);
  if (percent == null) return 'text-gray-500 dark:text-gray-400';
  if (percent >= 85) return 'text-red-600 dark:text-red-400';
  return 'text-green-600 dark:text-green-400';
}

/** Vermelho se gasto > teto; laranja se ≥ 90%; roxo se < 90%. */
function tetoOrcamentarioClassName(gastos: number, teto: number): string {
  if (!Number.isFinite(teto) || teto <= 0) {
    return 'text-gray-500 dark:text-gray-400';
  }
  const gastoAbs = Math.abs(gastos);
  if (gastoAbs > teto) return 'text-red-600 dark:text-red-400';
  if (gastoAbs >= teto * 0.9) return 'text-orange-500 dark:text-orange-400';
  return 'text-violet-700 dark:text-violet-300';
}

/** Teto − |gasto|; null quando não há teto cadastrado. */
function calcTetoMinusGasto(teto: number, gastos: number): number | null {
  if (!Number.isFinite(teto) || teto <= 0) return null;
  return teto - Math.abs(gastos);
}

function formatTetoMinusGasto(teto: number, gastos: number): string {
  const value = calcTetoMinusGasto(teto, gastos);
  if (value == null) return '—';
  return formatCurrency(value);
}

function tetoMinusGastoClassName(teto: number, gastos: number): string {
  const value = calcTetoMinusGasto(teto, gastos);
  if (value == null) return 'text-gray-500 dark:text-gray-400';
  if (value > 0) return 'text-green-600 dark:text-green-400';
  if (value < 0) return 'text-red-600 dark:text-red-400';
  return 'text-gray-600 dark:text-gray-300';
}

/** (|gasto| / teto) × 100; null sem teto cadastrado. */
function calcGastoSobreTetoPercent(teto: number, gastos: number): number | null {
  if (!Number.isFinite(teto) || teto <= 0) return null;
  return (Math.abs(gastos) / teto) * 100;
}

function formatGastoSobreTetoPercent(teto: number, gastos: number): string {
  const percent = calcGastoSobreTetoPercent(teto, gastos);
  if (percent == null) return '—';
  return `${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(percent)}%`;
}

/** Mesma lógica do teto: vermelho se gasto > teto; laranja ≥ 90%; roxo < 90%. */
function gastoSobreTetoPercentClassName(teto: number, gastos: number): string {
  if (calcGastoSobreTetoPercent(teto, gastos) == null) {
    return 'text-gray-500 dark:text-gray-400';
  }
  return tetoOrcamentarioClassName(gastos, teto);
}

function calcLucroLiquido(recebido: number, gastos: number): number {
  return recebido - Math.abs(gastos);
}

function HiddenContractsPanel({
  contracts,
  minimized,
  onToggleMinimized,
  onRestoreAll,
  onRestoreOne
}: {
  contracts: Array<{ key: string; label: string }>;
  minimized: boolean;
  onToggleMinimized: () => void;
  onRestoreAll: () => void;
  onRestoreOne: (key: string, label: string) => void;
}) {
  if (contracts.length === 0) return null;

  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-3 dark:border-amber-900/40 dark:bg-amber-950/20">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${minimized ? '' : 'mb-2'}`}
      >
        <p className="text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-300">
          {contracts.length}{' '}
          {contracts.length === 1 ? 'contrato oculto' : 'contratos ocultos'}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onToggleMinimized}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
            aria-expanded={!minimized}
          >
            {minimized ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                Expandir
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                Minimizar
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onRestoreAll}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            Restaurar todos
          </button>
        </div>
      </div>
      {!minimized ? (
        <div className="flex flex-wrap gap-2">
          {contracts.map((contract) => (
            <button
              key={contract.key}
              type="button"
              onClick={() => onRestoreOne(contract.key, contract.label)}
              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-white px-2.5 py-1 text-xs text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
              title="Restaurar na visualização"
            >
              {contract.label}
              <RotateCcw className="h-3 w-3 shrink-0" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function lucroLiquidoClassName(value: number): string {
  if (value > 0) return 'text-green-600 dark:text-green-400';
  if (value < 0) return 'text-red-600 dark:text-red-400';
  return 'text-gray-600 dark:text-gray-300';
}

type GastosPanelFinancialSummary = {
  faturamento: number;
  liquido: number;
  recebido: number;
  contaVinculada: number | null;
  gastos: number;
  tetoOrcamentario: number;
  lucroLiquido: number;
};

function summarizeGastosPanelRows(rows: readonly GastosOperacionaisRow[]): GastosPanelFinancialSummary {
  const faturamento = rows.reduce((sum, row) => sum + (row.faturamentoAcumulado ?? 0), 0);
  const liquido = rows.reduce((sum, row) => sum + (row.liquidoAcumulado ?? 0), 0);
  const recebido = rows.reduce((sum, row) => sum + (row.recebidoAcumulado ?? 0), 0);
  const gastos = Math.abs(rows.reduce((sum, row) => sum + row.totalAcumulado, 0));
  const tetoOrcamentario = rows.reduce((sum, row) => sum + (row.tetoOrcamentario ?? 0), 0);

  let contaVinculadaSum = 0;
  let hasContaVinculada = false;
  for (const row of rows) {
    if (row.contaVinculadaAcumulado == null) continue;
    hasContaVinculada = true;
    contaVinculadaSum += row.contaVinculadaAcumulado;
  }

  return {
    faturamento,
    liquido,
    recebido,
    contaVinculada: hasContaVinculada ? contaVinculadaSum : null,
    gastos,
    tetoOrcamentario,
    lucroLiquido: calcLucroLiquido(recebido, gastos)
  };
}

/** Evita quebra do sinal negativo em valores monetários longos (ex.: -R$ 1.554.904,49). */
const amountCurrencyCellClassName =
  'overflow-hidden px-2.5 py-2 text-center tabular-nums whitespace-nowrap min-w-[9.25rem] font-medium';
const amountCurrencyTotalCellClassName =
  'px-2.5 py-2 text-center tabular-nums whitespace-nowrap min-w-[9.25rem] font-semibold';
const amountGrandTotalCellClassName =
  'px-2.5 py-2.5 text-center tabular-nums whitespace-nowrap min-w-[9.25rem] font-semibold';
const amountPercentCellClassName =
  'px-2 py-2 text-center tabular-nums whitespace-nowrap min-w-[4.75rem] font-medium';
const amountPercentTotalCellClassName =
  'px-2 py-2 text-center tabular-nums whitespace-nowrap min-w-[4.75rem] font-semibold';
const amountCurrencyThClassName =
  'px-2.5 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[9.25rem]';
const amountPercentThClassName =
  'px-2 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 whitespace-nowrap min-w-[4.75rem]';
const dataCenterThClassName =
  'px-1.5 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';
const dataCenterCellClassName =
  'overflow-hidden px-1.5 py-2 text-center text-sm tabular-nums text-gray-600 dark:text-gray-300 whitespace-nowrap';
const contractThClassName =
  'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';
const contractCellClassName =
  'overflow-hidden px-3 py-2 text-left font-medium text-gray-900 dark:text-gray-100';

function FinancialTotalsTableRow({
  title,
  contractCount,
  summary,
  showNfsMetrics,
  showTetoOrcamentario,
  tableLabelColSpan,
  variant = 'locality',
  nfsValuesPending = false,
  tetoValuesPending = false,
  gastosValuesPending = false,
  boletos,
  boletosValuesPending = false,
  trailingCells = 0
}: {
  title: string;
  contractCount: number;
  summary: GastosPanelFinancialSummary;
  showNfsMetrics: boolean;
  showTetoOrcamentario: boolean;
  tableLabelColSpan: number;
  variant?: 'locality' | 'grand';
  nfsValuesPending?: boolean;
  tetoValuesPending?: boolean;
  gastosValuesPending?: boolean;
  /** Soma dos boletos em aberto (com as colunas de boletos ligadas). */
  boletos?: number;
  boletosValuesPending?: boolean;
  /** Colunas extras vazias no fim da linha (ex.: coluna Ação). */
  trailingCells?: number;
}) {
  const isGrand = variant === 'grand';
  const rowClassName = isGrand
    ? 'border-t-2 border-amber-300 bg-amber-50/80 font-semibold dark:border-amber-700 dark:bg-amber-950/30'
    : 'border-t border-gray-200 bg-gray-50/90 font-semibold dark:border-gray-600 dark:bg-gray-800/70';
  const labelClassName = isGrand
    ? 'px-3 py-3 text-amber-900 dark:text-amber-200'
    : 'px-3 py-2.5 text-gray-700 dark:text-gray-300';
  const currencyCellClassName = isGrand ? amountGrandTotalCellClassName : amountCurrencyTotalCellClassName;
  const percentCellClassName = amountPercentTotalCellClassName;

  return (
    <tr className={rowClassName}>
      <td colSpan={tableLabelColSpan} className={labelClassName}>
        {title}
        <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">
          ({contractCount} {contractCount === 1 ? 'contrato' : 'contratos'})
        </span>
      </td>
      {showNfsMetrics ? (
        <td className={`${currencyCellClassName} text-green-600 dark:text-green-400`}>
          {renderPendingValue(nfsValuesPending, formatCurrency(summary.faturamento))}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td className={`${currencyCellClassName} text-blue-600 dark:text-blue-400`}>
          {renderPendingValue(nfsValuesPending, formatCurrency(summary.liquido))}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td className={`${currencyCellClassName} text-sky-600 dark:text-sky-400`}>
          {renderPendingValue(nfsValuesPending, formatCurrency(summary.recebido))}
        </td>
      ) : null}
      {showTetoOrcamentario ? (
        <td
          className={`${currencyCellClassName} ${tetoOrcamentarioClassName(
            summary.gastos,
            summary.tetoOrcamentario
          )}`}
        >
          {renderPendingValue(
            tetoValuesPending,
            summary.tetoOrcamentario > 0 ? formatCurrency(summary.tetoOrcamentario) : '—'
          )}
        </td>
      ) : null}
      <td className={`${currencyCellClassName} text-red-600 dark:text-red-400`}>
        {renderPendingValue(gastosValuesPending, formatCurrency(summary.gastos))}
      </td>
      {boletos != null ? (
        <td className={`${currencyCellClassName} text-orange-600 dark:text-orange-400`}>
          {renderPendingValue(boletosValuesPending, boletos > 0 ? formatCurrency(boletos) : '—')}
        </td>
      ) : null}
      {boletos != null ? (
        <td className={`${currencyCellClassName} text-red-700 dark:text-red-300`}>
          {renderPendingValue(
            boletosValuesPending || gastosValuesPending,
            formatCurrency(Math.abs(summary.gastos) + boletos)
          )}
        </td>
      ) : null}
      {showTetoOrcamentario ? (
        <td
          className={`${currencyCellClassName} ${tetoMinusGastoClassName(
            summary.tetoOrcamentario,
            summary.gastos
          )}`}
        >
          {renderPendingValue(
            tetoValuesPending || gastosValuesPending,
            formatTetoMinusGasto(summary.tetoOrcamentario, summary.gastos)
          )}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td className={`${currencyCellClassName} ${lucroLiquidoClassName(summary.lucroLiquido)}`}>
          {renderPendingValue(
            nfsValuesPending || gastosValuesPending,
            formatCurrency(summary.lucroLiquido)
          )}
        </td>
      ) : null}
      {showTetoOrcamentario ? (
        <td
          className={`${percentCellClassName} ${gastoSobreTetoPercentClassName(
            summary.tetoOrcamentario,
            summary.gastos
          )}`}
        >
          {renderPendingValue(
            tetoValuesPending || gastosValuesPending,
            formatGastoSobreTetoPercent(summary.tetoOrcamentario, summary.gastos)
          )}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td
          className={`${percentCellClassName} ${gastoFaturamentoPercentClassName(
            summary.gastos,
            summary.faturamento
          )}`}
        >
          {renderPendingValue(
            nfsValuesPending || gastosValuesPending,
            formatGastoFaturamentoPercent(summary.gastos, summary.faturamento)
          )}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td
          className={`${percentCellClassName} ${gastoRecebidoPercentClassName(
            summary.gastos,
            summary.recebido
          )}`}
        >
          {renderPendingValue(
            nfsValuesPending || gastosValuesPending,
            formatGastoRecebidoPercent(summary.gastos, summary.recebido)
          )}
        </td>
      ) : null}
      {showNfsMetrics ? (
        <td className={`${currencyCellClassName} text-indigo-600 dark:text-indigo-400`}>
          {renderPendingValue(
            nfsValuesPending,
            summary.contaVinculada == null ? '—' : formatCurrency(summary.contaVinculada)
          )}
        </td>
      ) : null}
      {Array.from({ length: trailingCells }).map((_, i) => (
        <td key={`trailing-${i}`} className={currencyCellClassName} />
      ))}
    </tr>
  );
}

function formatAnoApuracao(anoMin: number, anoMax: number) {
  if (!anoMin && !anoMax) return '—';
  if (anoMin === anoMax) return String(anoMin);
  return `${anoMin}–${anoMax}`;
}

const filterLabelClassName =
  'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';

const filterFieldLabelClassName =
  'mb-1.5 block text-xs font-medium text-gray-500 dark:text-gray-400';

const filterPeriodCardClassName =
  'rounded-xl border border-gray-200 bg-gray-50/80 p-4 dark:border-gray-700 dark:bg-gray-900/40';

const localitySelectWrapperClassName = 'mx-auto flex w-full min-w-0 max-w-full justify-center';

const localitySelectTriggerClassName =
  'flex w-full min-w-0 items-center justify-center rounded-md border-0 bg-transparent px-0.5 py-0.5 text-center text-sm font-medium text-gray-800 outline-none transition-colors hover:bg-gray-100 focus:bg-gray-100 focus:ring-0 dark:text-gray-100 dark:hover:bg-gray-700/60 dark:focus:bg-gray-700/60 [&_span]:block [&_span]:min-w-0 [&_span]:truncate';

const FILTER_DROPDOWN_LIST_MAX_HEIGHT = 320;

const rowCheckboxClassName =
  'h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500 dark:border-gray-600 dark:bg-gray-800 dark:focus:ring-amber-400';

function RowSelectCheckbox({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  const ref = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={ariaLabel}
      className={rowCheckboxClassName}
    />
  );
}

// Referência estável para o valor padrão: evitar `= []` inline, que cria um novo array
// a cada render e faz memos/efeitos derivados dispararem re-render em loop.
const EMPTY_NATUREZA_DETAIL_ROWS: QueryGastosNaturezaDetailRow[] = [];
const EMPTY_TOTVS_NATUREZA_CATALOG: GastosTotvsNaturezaCatalogRow[] = [];

type ContratoSubitem = {
  id: string;
  contrato: string;
  ano: number;
  mes: number;
  nome: string;
  faturamento: number | null;
  liquido: number | null;
  recebido: number | null;
  tetoOrcamentario: number | null;
  gastos: number | null;
};

type SubitemDraft = {
  id?: string;
  contrato: string;
  nome: string;
  mes: string;
  ano: string;
  faturamento: string;
  liquido: string;
  recebido: string;
  gastos: string;
};

const EMPTY_SUBITENS: ContratoSubitem[] = [];
/**
 * Listas vazias fixas: um `[]` novo a cada render muda as dependências dos useMemo e
 * refaz toda a tabela a cada clique (ex.: checkbox em Gastos Operacionais, sem NF's carregadas).
 */
const EMPTY_CONTRACT_LOOKUP: readonly ContractDetailLookupSource[] = [];
const EMPTY_LIST: readonly never[] = [];
const MESES_SUBITEM = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];
const CAMPOS_VALOR_SUBITEM = [
  { key: 'faturamento', label: 'Faturamento' },
  { key: 'liquido', label: 'Líquido' },
  { key: 'recebido', label: 'Recebido' },
  { key: 'gastos', label: 'Gastos' }
] as const;

export function ControleGeralGastosOperacionaisPanel({
  detailRows,
  naturezaDetailRows = EMPTY_NATUREZA_DETAIL_ROWS,
  totvsNaturezaCatalog = EMPTY_TOTVS_NATUREZA_CATALOG,
  isLoading,
  isDataRefreshing = false,
  fetchedAt,
  isError = false,
  errorMessage,
  onRetry,
  visibleLocalities,
  showPdfExport = false,
  showNaturezasCatalogButton = false,
  onNaturezasTotalsRefresh,
  enableRowExclusion = false,
  hideLocalityColumn = false,
  hideContractFilter = false,
  hideLocalityFilter = false,
  readOnlyPoloColumn = false,
  panelTitle = 'Gastos operacionais por contrato',
  pdfTitle,
  readOnly = false,
  externalFilters,
  onPdfInputBuilderChange,
  panelDescription = 'QUERY BASE DE GASTOS — mês, ano, contrato e total (somatório por contrato)',
  totalColumnLabel = 'Total',
  showFaturamentoColumn = false,
  showTetoOrcamentarioColumn = false,
  showPrevisaoBoletosColumn = false,
  dataRefreshNonce = 0,
  showContractDetails = false,
  contractsForDetailLookup = EMPTY_CONTRACT_LOOKUP,
  hideDataRefreshControls = false,
  inlineFilters = false,
  primaryExportButton = false,
  enableContractFluxoModal = false,
  enableBatchContractPdf = false,
  defaultCurrentMonthPeriod = false,
  defaultPolos,
  enableContractBreakdown = false,
  showPrevisaoGastosMensal = false,
  allowedContracts,
  extraContracts,
  overviewForExport
}: ControleGeralGastosOperacionaisPanelProps) {
  /** Controles de ocultar contratos (a lista de ocultos vale mesmo sem eles). */
  const rowExclusionUi = enableRowExclusion && !readOnly;
  /** Marcar contratos para gerar um PDF só com todos eles. */
  const batchPdfUi = enableBatchContractPdf && enableContractFluxoModal;
  /** PDF de indicadores e metas: liga a leitura das NF's e gera quando chegarem. */
  const [metasPdfPedido, setMetasPdfPedido] = useState(false);
  /** Janela para escolher os contratos do PDF (já começa a ler as NF's). */
  const [metasSelecaoAberta, setMetasSelecaoAberta] = useState(false);
  const metasRetiradosRef = useRef<Set<string>>(new Set());
  /** Coluna de checkboxes: para ocultar contratos e/ou gerar o PDF dos selecionados. */
  const rowSelectionUi = rowExclusionUi || batchPdfUi;
  const nfsMetricColumnCount = showFaturamentoColumn ? 4 : 0;
  const lucroLiquidoColumnCount = showFaturamentoColumn ? 1 : 0;
  const gastoRatioColumnCount = showFaturamentoColumn ? 2 : 0;
  /** Teto orçamentário + Saldo a gastar + GASTO / TETO (%). */
  const tetoOrcamentarioColumnCount = showTetoOrcamentarioColumn ? 3 : 0;
  /** Previsão em boletos + Total com boletos. */
  const boletosColumnCount = showPrevisaoBoletosColumn ? 2 : 0;
  const tableColumnCount =
    4 +
    boletosColumnCount +
    nfsMetricColumnCount +
    lucroLiquidoColumnCount +
    gastoRatioColumnCount +
    tetoOrcamentarioColumnCount +
    (hideLocalityColumn ? 0 : 1) +
    (rowSelectionUi ? 1 : 0) +
    (enableContractBreakdown ? 1 : 0);
  const tableAmountColumnCount =
    1 +
    boletosColumnCount +
    nfsMetricColumnCount +
    lucroLiquidoColumnCount +
    gastoRatioColumnCount +
    tetoOrcamentarioColumnCount;
  const tableLabelColSpan =
    tableColumnCount - tableAmountColumnCount - (enableContractBreakdown ? 1 : 0);
  const resizableColumns = useMemo((): ControleGeralColumnWidth[] => {
    const columns: ControleGeralColumnWidth[] = [];
    if (rowSelectionUi) columns.push({ key: 'select', defaultWidth: 56, minWidth: 48 });
    columns.push({ key: 'contrato', defaultWidth: 260, minWidth: 140 });
    columns.push(
      { key: 'mes', defaultWidth: 118, minWidth: 104 },
      { key: 'ano', defaultWidth: 118, minWidth: 104 }
    );
    if (!hideLocalityColumn) {
      columns.push({ key: 'localidade', defaultWidth: 118, minWidth: 84 });
    }
    if (showFaturamentoColumn) {
      columns.push(
        { key: 'faturamento', defaultWidth: 156, minWidth: 110 },
        { key: 'liquido', defaultWidth: 140, minWidth: 110 },
        { key: 'recebido', defaultWidth: 140, minWidth: 110 }
      );
    }
    if (showTetoOrcamentarioColumn) {
      columns.push({ key: 'teto', defaultWidth: 168, minWidth: 120 });
    }
    columns.push({ key: 'gastos', defaultWidth: 188, minWidth: 168 });
    if (showPrevisaoBoletosColumn) {
      columns.push(
        { key: 'boletos', defaultWidth: 176, minWidth: 130 },
        { key: 'gastos-boletos', defaultWidth: 188, minWidth: 150 }
      );
    }
    if (showTetoOrcamentarioColumn) {
      columns.push({ key: 'saldo-gastar', defaultWidth: 156, minWidth: 120 });
    }
    if (showFaturamentoColumn) columns.push({ key: 'lucro', defaultWidth: 150, minWidth: 110 });
    if (showTetoOrcamentarioColumn) {
      columns.push({ key: 'gasto-teto', defaultWidth: 130, minWidth: 96 });
    }
    if (showFaturamentoColumn) {
      columns.push(
        { key: 'gasto-fat', defaultWidth: 130, minWidth: 96 },
        { key: 'gasto-rec', defaultWidth: 130, minWidth: 96 },
        { key: 'saldo-cv', defaultWidth: 156, minWidth: 110 }
      );
    }
    return columns;
  }, [
    rowSelectionUi,
    hideLocalityColumn,
    showFaturamentoColumn,
    showTetoOrcamentarioColumn,
    showPrevisaoBoletosColumn
  ]);
  const { widths: columnWidths, totalWidth: tableWidth, setColumnWidth } =
    useControleGeralColumnWidths(
      readOnlyPoloColumn
        ? 'gastos-operacionais:column-widths:v1'
        : 'controle-geral:gastos-column-widths:v2',
      resizableColumns
    );
  const columnMinWidth = useCallback(
    (key: string) => resizableColumns.find((column) => column.key === key)?.minWidth ?? 60,
    [resizableColumns]
  );
  const [filters, setFilters] = useState<GastosOperacionaisFilters>(() => {
    if (showFaturamentoColumn) return createControleGeralDefaultPeriodFilters();
    const inicial: GastosOperacionaisFilters = { ...EMPTY_GASTOS_OPERACIONAIS_FILTERS };
    if (defaultCurrentMonthPeriod) {
      const { from, to } = getCurrentCalendarMonthPeriodBounds();
      inicial.periodFrom = from;
      inicial.periodTo = to;
    }
    if (defaultPolos?.length) inicial.polos = [...defaultPolos];
    return inicial;
  });
  const externalFiltersKey = externalFilters ? JSON.stringify(externalFilters) : '';
  useEffect(() => {
    if (!externalFiltersKey) return;
    const next = JSON.parse(externalFiltersKey) as Partial<GastosOperacionaisFilters>;
    setFilters((prev) => ({ ...prev, ...next }));
  }, [externalFiltersKey]);
  /** Vencimento máximo dos boletos em aberto; vazio = fim do período dos gastos. */
  const [boletosVencimentoAte, setBoletosVencimentoAte] = useState('');
  const boletosAte = (boletosVencimentoAte || filters.periodTo || '').trim();
  const [exportingPdf, setExportingPdf] = useState(false);
  const [localityOverrides, setLocalityOverrides] = useState<GastosOperacionaisLocalityOverrideMap>(
    () => loadGastosLocalityOverridesWithCatalogSeed()
  );
  const [localitiesCatalog, setLocalitiesCatalog] = useState<GastosLocalityItem[]>(() =>
    loadGastosLocalitiesCatalog()
  );
  const [localitiesModalOpen, setLocalitiesModalOpen] = useState(false);
  const [naturezasModalOpen, setNaturezasModalOpen] = useState(false);
  // --- Detalhamento por contrato (ex.: os prédios do CONFEA), por mês e ano ---
  const queryClient = useQueryClient();
  const { data: subitensData } = useQuery({
    queryKey: ['contrato-socio-subitens'],
    queryFn: async () => {
      const res = await api.get('/contracts/socios-subitens');
      return (res.data?.data ?? []) as ContratoSubitem[];
    },
    enabled: enableContractBreakdown,
    staleTime: 30_000
  });
  const subitens = subitensData ?? EMPTY_SUBITENS;
  const [subitensAbertos, setSubitensAbertos] = useState<Set<string>>(() => new Set());
  const [subitemModal, setSubitemModal] = useState<SubitemDraft | null>(null);
  const [salvandoSubitem, setSalvandoSubitem] = useState(false);
  const [subitemTetoModal, setSubitemTetoModal] = useState<{ item: ContratoSubitem; valor: string } | null>(null);
  const [salvandoSubitemTeto, setSalvandoSubitemTeto] = useState(false);
  const {
    rowActionMenu: subitemMenu,
    rowForActionMenu: subitemParaMenu,
    toggleRowActionMenu: toggleSubitemMenu,
    closeRowActionMenu: closeSubitemMenu,
    isRowMenuOpen: isSubitemMenuOpen
  } = useRowActionMenu(subitens);

  const alternarSubitens = (rowKey: string) =>
    setSubitensAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });

  const subitensDoContrato = (contract: string): ContratoSubitem[] => {
    const alvo = normalizeGastosOperacionaisContractName(contract);
    const de = filters.periodFrom.slice(0, 7);
    const ate = filters.periodTo.slice(0, 7);
    return subitens.filter((item) => {
      if (normalizeGastosOperacionaisContractName(item.contrato) !== alvo) return false;
      const ym = `${item.ano}-${String(item.mes).padStart(2, '0')}`;
      return ym >= de && ym <= ate;
    });
  };

  const abrirSubitem = (contrato: string, existente?: ContratoSubitem) => {
    const [anoPeriodo, mesPeriodo] = filters.periodTo.slice(0, 7).split('-');
    const money = (v: number | null) => (v == null ? '' : formatCurrencyInputBrFromNumber(v));
    setSubitemModal({
      id: existente?.id,
      contrato,
      nome: existente?.nome ?? '',
      mes: String(existente?.mes ?? Number(mesPeriodo) ?? 1),
      ano: String(existente?.ano ?? anoPeriodo ?? new Date().getFullYear()),
      faturamento: money(existente?.faturamento ?? null),
      liquido: money(existente?.liquido ?? null),
      recebido: money(existente?.recebido ?? null),
      gastos: money(existente?.gastos ?? null)
    });
  };

  const salvarSubitem = async () => {
    if (!subitemModal) return;
    const nome = subitemModal.nome.trim();
    if (!nome) {
      toast.error('Informe o nome (ex.: o prédio).');
      return;
    }
    const payload: Record<string, unknown> = {
      contrato: subitemModal.contrato,
      nome,
      mes: Number(subitemModal.mes),
      ano: Number(subitemModal.ano)
    };
    for (const { key } of CAMPOS_VALOR_SUBITEM) {
      const texto = subitemModal[key].trim();
      payload[key] = texto ? parseCurrencyInputBr(texto) : null;
    }
    setSalvandoSubitem(true);
    try {
      if (subitemModal.id) await api.patch(`/contracts/socios-subitens/${subitemModal.id}`, payload);
      else await api.post('/contracts/socios-subitens', payload);
      await queryClient.invalidateQueries({ queryKey: ['contrato-socio-subitens'] });
      setSubitemModal(null);
      toast.success('Linha salva.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Não foi possível salvar a linha.');
    } finally {
      setSalvandoSubitem(false);
    }
  };

  const salvarTetoSubitem = async () => {
    if (!subitemTetoModal) return;
    const texto = subitemTetoModal.valor.trim();
    setSalvandoSubitemTeto(true);
    try {
      await api.patch(`/contracts/socios-subitens/${subitemTetoModal.item.id}`, {
        tetoOrcamentario: texto ? parseCurrencyInputBr(texto) : null
      });
      await queryClient.invalidateQueries({ queryKey: ['contrato-socio-subitens'] });
      setSubitemTetoModal(null);
      toast.success('Teto salvo.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Não foi possível salvar o teto.');
    } finally {
      setSalvandoSubitemTeto(false);
    }
  };

  const removerSubitem = async (item: ContratoSubitem) => {
    if (!window.confirm(`Remover "${item.nome}"?`)) return;
    try {
      await api.delete(`/contracts/socios-subitens/${item.id}`);
      await queryClient.invalidateQueries({ queryKey: ['contrato-socio-subitens'] });
      toast.success('Linha removida.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Não foi possível remover a linha.');
    }
  };

  const [naturezasConfigVersion, setNaturezasConfigVersion] = useState(0);

  const refreshNaturezasConfig = useCallback(() => {
    setNaturezasConfigVersion((value) => value + 1);
  }, []);

  const newTotvsNaturezasCount = useMemo(() => {
    void naturezasConfigVersion;
    return countNewTotvsNaturezas(totvsNaturezaCatalog, loadGastosNaturezasConfigStore());
  }, [totvsNaturezaCatalog, naturezasConfigVersion]);

  const refreshLocalitiesCatalog = useCallback(() => {
    const nextCatalog = loadGastosLocalitiesCatalog();
    setLocalitiesCatalog(nextCatalog);
    setLocalityOverrides(loadGastosLocalityOverridesWithCatalogSeed());
    setFilters((prev) => {
      const validKeys = new Set([
        ...nextCatalog.map((item) => item.key),
        SEM_LOCALIDADE_KEY
      ]);
      const localities = prev.localities.filter((key) => validKeys.has(key));
      if (localities.length === prev.localities.length) return prev;
      return { ...prev, localities };
    });
  }, []);

  useEffect(() => {
    setLocalitiesCatalog(loadGastosLocalitiesCatalog());
  }, []);
  const inferredLocalityOverrides = useMemo(() => {
    const merged: GastosOperacionaisLocalityOverrideMap = { ...localityOverrides };
    const sources = [
      ...contractsForDetailLookup.map((contract) => ({
        name: contract.name,
        costCenter: contract.costCenter
      })),
      ...detailRows.map((row) => ({ name: row.contract, costCenter: null }))
    ];

    for (const source of sources) {
      const name = source.name?.trim();
      if (!name) continue;
      const key = normalizeContractOrderKey(name);
      if (Object.prototype.hasOwnProperty.call(merged, key)) continue;
      if (getContractLocality(name)) continue;
      const inferred = inferContractLocalityFromHints(name, source.costCenter ?? undefined);
      if (inferred) merged[key] = inferred;
    }
    return merged;
  }, [contractsForDetailLookup, detailRows, localityOverrides]);
  const [excludedContracts, setExcludedContracts] = useState<Set<string>>(() =>
    enableRowExclusion ? loadControleGeralExcludedContracts() : new Set()
  );

  const allSpreadsheetContracts = useMemo(
    () => Array.from(new Set(detailRows.map((row) => row.contract.trim()).filter(Boolean))),
    [detailRows]
  );

  const catalogContractKeys = useMemo(() => getAllCatalogContractKeys(), []);

  useEffect(() => {
    if (!enableRowExclusion || allSpreadsheetContracts.length === 0) return;

    const known = loadKnownSpreadsheetContracts();
    const newcomers = findNewSpreadsheetContracts(allSpreadsheetContracts, known).filter(
      (contract) => !catalogContractKeys.has(normalizeContractOrderKey(contract))
    );

    if (newcomers.length > 0) {
      const nextKnown = markSpreadsheetContractsAsKnown(allSpreadsheetContracts, known);
      saveKnownSpreadsheetContracts(nextKnown);
      setExcludedContracts((prev) => addControleGeralExcludedContracts(newcomers, prev));
    }
  }, [allSpreadsheetContracts, catalogContractKeys, enableRowExclusion]);

  useEffect(() => {
    if (!enableRowExclusion || allSpreadsheetContracts.length === 0) return;
    if (typeof window === 'undefined') return;
    if (window.localStorage.getItem('controle-geral-pb-hidden-seeded-v1')) return;

    const pbKeys = new Set(
      ['JP - ADM LOCAL', 'SEECT PB GENNESIS - ITEM 1', 'SEECT PB GENNESIS - ITEM 3'].map((name) =>
        normalizeContractOrderKey(name)
      )
    );
    const toHide = allSpreadsheetContracts.filter((contract) =>
      pbKeys.has(normalizeContractOrderKey(contract))
    );

    if (toHide.length > 0) {
      setExcludedContracts((prev) => addControleGeralExcludedContracts(toHide, prev));
    }
    window.localStorage.setItem('controle-geral-pb-hidden-seeded-v1', '1');
  }, [allSpreadsheetContracts, enableRowExclusion]);

  // Restaura contratos recém-incluídos no catálogo que tinham sido auto-ocultados.
  useEffect(() => {
    if (!enableRowExclusion) return;
    if (typeof window === 'undefined') return;
    if (window.localStorage.getItem('controle-geral-mapa-jequie-restored-v1')) return;

    setExcludedContracts((prev) =>
      removeControleGeralExcludedContract('MAPA - UMIPI DE JEQUIE', prev)
    );
    window.localStorage.setItem('controle-geral-mapa-jequie-restored-v1', '1');
  }, [enableRowExclusion]);

  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(() => new Set());
  const [hiddenContractsListMinimized, setHiddenContractsListMinimized] = useState(true);
  const [isFiltersModalOpen, setIsFiltersModalOpen] = useState(false);
  const [tetoModalOpen, setTetoModalOpen] = useState(false);
  const [tetoModalPrefill, setTetoModalPrefill] = useState<TetoOrcamentarioFormPrefill | null>(null);
  const [naturezaModalContract, setNaturezaModalContract] = useState<GastosOperacionaisRow | null>(
    null
  );
  /** Evita 1º paint com a árvore DFC toda expandida (causa da travada no clique). */
  const [naturezaModalBodyReady, setNaturezaModalBodyReady] = useState(false);
  const [collapsedNaturezaSections, setCollapsedNaturezaSections] = useState<Set<string>>(
    () => new Set()
  );
  const [expandedNaturezaBreakdownKey, setExpandedNaturezaBreakdownKey] = useState<string | null>(
    null
  );
  const [selectedNaturezaSolicitacao, setSelectedNaturezaSolicitacao] =
    useState<GastosNaturezaSolicitacaoRow | null>(null);
  const lastInitializedNaturezaContractRef = useRef<string | null>(null);
  const [fluxoModalContract, setFluxoModalContract] = useState<string | null>(null);

  const openNaturezaModal = useCallback((row: GastosOperacionaisRow) => {
    setNaturezaModalBodyReady(false);
    setExpandedNaturezaBreakdownKey(null);
    setSelectedNaturezaSolicitacao(null);
    lastInitializedNaturezaContractRef.current = null;
    startTransition(() => {
      setNaturezaModalContract(row);
    });
  }, []);

  const closeNaturezaModal = useCallback(() => {
    setNaturezaModalContract(null);
    setNaturezaModalBodyReady(false);
  }, []);

  const toggleNaturezaBreakdown = useCallback((rowKey: string) => {
    setExpandedNaturezaBreakdownKey((prev) => (prev === rowKey ? null : rowKey));
  }, []);

  const toggleNaturezaSection = useCallback((sectionKey: string) => {
    setCollapsedNaturezaSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionKey)) next.delete(sectionKey);
      else next.add(sectionKey);
      return next;
    });
  }, []);

  const areDfcBranchLeafGroupsVisible = useCallback(
    (rootKey: string, branchKey: string) => {
      if (collapsedNaturezaSections.has(`dfc:root:${rootKey}`)) return false;
      if (collapsedNaturezaSections.has(`dfc:branch:${rootKey}:${branchKey}`)) return false;
      return true;
    },
    [collapsedNaturezaSections]
  );

  const areDfcLeafRowsVisible = useCallback(
    (rootKey: string, branchKey: string, leafBlockId: string) => {
      if (!areDfcBranchLeafGroupsVisible(rootKey, branchKey)) return false;
      if (collapsedNaturezaSections.has(`dfc:leaf:${leafBlockId}`)) return false;
      return true;
    },
    [areDfcBranchLeafGroupsVisible, collapsedNaturezaSections]
  );

  const emissaoFilter = useMemo(
    () => ({
      emissaoPeriodFrom: filters.emissaoPeriodFrom,
      emissaoPeriodTo: filters.emissaoPeriodTo,
      recebimentoPeriodFrom: filters.recebimentoPeriodFrom,
      recebimentoPeriodTo: filters.recebimentoPeriodTo
    }),
    [
      filters.emissaoPeriodFrom,
      filters.emissaoPeriodTo,
      filters.recebimentoPeriodFrom,
      filters.recebimentoPeriodTo
    ]
  );

  const {
    data: faturamentoQueryData,
    isFetching: fetchingFaturamento,
    isLoading: loadingFaturamento,
    isError: erroFaturamento
  } = useQuery({
    // Sem a coluna de faturamento (Gastos Operacionais), as NF's só são lidas quando o modal do contrato abre.
    enabled:
      showFaturamentoColumn ||
      (enableContractFluxoModal && fluxoModalContract !== null) ||
      (batchPdfUi && selectedRowKeys.size > 0) ||
      metasPdfPedido ||
      metasSelecaoAberta,
    queryKey: [
      'controle-geral-faturamento-by-contract-v33-load-error-not-zero',
      emissaoFilter.emissaoPeriodFrom,
      emissaoFilter.emissaoPeriodTo,
      emissaoFilter.recebimentoPeriodFrom,
      emissaoFilter.recebimentoPeriodTo,
      dataRefreshNonce
    ],
    queryFn: async () => {
      const params: Record<string, string | number> = { refresh: 1 };
      if (emissaoFilter.emissaoPeriodFrom) {
        params.emissaoDateFrom = emissaoFilter.emissaoPeriodFrom;
      }
      if (emissaoFilter.emissaoPeriodTo) {
        params.emissaoDateTo = emissaoFilter.emissaoPeriodTo;
      }
      if (emissaoFilter.recebimentoPeriodFrom) {
        params.recebimentoDateFrom = emissaoFilter.recebimentoPeriodFrom;
      }
      if (emissaoFilter.recebimentoPeriodTo) {
        params.recebimentoDateTo = emissaoFilter.recebimentoPeriodTo;
      }

      const res = await api.get<{
        success: boolean;
        data?: {
          entries?: FaturamentoByGastosContractEntry[];
          recebidoMensalEntries?: RecebidoMensalByGastosContractEntry[];
          faturadoMensalEntries?: FaturadoMensalByGastosContractEntry[];
          loadErrors?: Array<{ tabKey: string; sheetName: string; message: string }>;
        };
      }>('/controle-nfs/summary/faturamento-by-gastos-contract', {
        params,
        timeout: 120_000
      });

      return {
        entries: res.data?.data?.entries ?? [],
        recebidoMensal: res.data?.data?.recebidoMensalEntries ?? [],
        faturadoMensal: res.data?.data?.faturadoMensalEntries ?? [],
        loadErrors: res.data?.data?.loadErrors ?? []
      };
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
    // Mantém os totais anteriores enquanto busca o novo período (evita flash em R$ 0,00).
    placeholderData: (previousData) => previousData
  });

  const { data: tetoOrcamentarioEntries = [], isFetching: fetchingTetoOrcamentario } = useQuery({
    enabled: showTetoOrcamentarioColumn,
    queryKey: ['controle-geral-teto-orcamentario', dataRefreshNonce],
    queryFn: async () => {
      const res = await api.get<{
        success: boolean;
        data?: ControleGeralTetoOrcamentarioEntry[];
      }>('/controle-geral/teto-orcamentario');
      return (res.data?.data ?? []) as ControleGeralTetoOrcamentarioEntry[];
    },
    staleTime: 60_000
  });

  const { data: boletosEmAberto = EMPTY_LIST, isLoading: loadingBoletos } = useQuery({
    enabled: showPrevisaoBoletosColumn,
    queryKey: ['gastos-operacionais-boletos-em-aberto', dataRefreshNonce],
    queryFn: async () => {
      const res = await api.get<{
        success: boolean;
        data?: Array<{ centroCusto: string; vencimento: string | null; valor: number }>;
      }>('/contracts/gastos-operacionais/boletos-em-aberto');
      return res.data?.data ?? [];
    },
    staleTime: 60_000
  });
  const boletosValuesPending = showPrevisaoBoletosColumn && loadingBoletos;

  /**
   * Boletos em aberto por contrato (chave do nome do centro de custo), com vencimento até a data
   * do filtro de boletos (vazio: fim do período dos gastos) — inclui os vencidos que seguem em
   * aberto. Sem vencimento: entra sempre.
   */
  const boletosPorContrato = useMemo(() => {
    const mapa = new Map<
      string,
      { valor: number; vencidos: number; aVencer: number; quantidade: number; nome: string }
    >();
    if (!showPrevisaoBoletosColumn) return mapa;
    const ate = boletosAte;
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    for (const b of boletosEmAberto) {
      if (ate && b.vencimento && b.vencimento > ate) continue;
      const nome = (b.centroCusto ?? '').trim();
      const chave = nome ? getGastosContractAggregateKey(nome) : '';
      const atual = mapa.get(chave) ?? {
        valor: 0,
        vencidos: 0,
        aVencer: 0,
        quantidade: 0,
        nome: nome || '(sem centro de custo)'
      };
      const valor = Number.isFinite(b.valor) ? b.valor : 0;
      atual.valor += valor;
      if (b.vencimento && b.vencimento < hoje) atual.vencidos += valor;
      else atual.aVencer += valor;
      atual.quantidade += 1;
      mapa.set(chave, atual);
    }
    return mapa;
  }, [showPrevisaoBoletosColumn, boletosEmAberto, boletosAte]);

  const boletosDoContrato = useCallback(
    (contract: string) => boletosPorContrato.get(getGastosContractAggregateKey(contract))?.valor ?? 0,
    [boletosPorContrato]
  );

  /** Vencidos e a vencer do contrato, para o Resumo dos contratos do PDF (só com a coluna ligada). */
  const boletosResumoDoContrato = useCallback(
    (contract: string): BoletosEmAbertoResumo | undefined => {
      if (!showPrevisaoBoletosColumn) return undefined;
      const b = boletosPorContrato.get(getGastosContractAggregateKey(contract));
      return { vencidos: b?.vencidos ?? 0, aVencer: b?.aVencer ?? 0 };
    },
    [showPrevisaoBoletosColumn, boletosPorContrato]
  );

  /** Boletos cujo centro de custo não corresponde a nenhum contrato da base de gastos. */
  const boletosSemContrato = useMemo(() => {
    if (!showPrevisaoBoletosColumn || boletosPorContrato.size === 0) return [];
    const conhecidos = new Set(detailRows.map((row) => getGastosContractAggregateKey(row.contract)));
    return Array.from(boletosPorContrato.entries())
      .filter(([chave]) => !chave || !conhecidos.has(chave))
      .map(([, v]) => v)
      .sort((a, b) => b.valor - a.valor);
  }, [showPrevisaoBoletosColumn, boletosPorContrato, detailRows]);

  const tetoOrcamentarioLookup = useMemo(
    () => buildTetoOrcamentarioLookup(tetoOrcamentarioEntries),
    [tetoOrcamentarioEntries]
  );

  // A tabela só usa as NF's quando mostra a coluna de faturamento; o modal usa sempre que tiver.
  const faturamentoByContract =
    (showFaturamentoColumn ? faturamentoQueryData?.entries : undefined) ?? EMPTY_LIST;
  const recebidoMensalByContract = faturamentoQueryData?.recebidoMensal ?? EMPTY_LIST;
  const faturadoMensalByContract = faturamentoQueryData?.faturadoMensal ?? EMPTY_LIST;
  const nfsLoadErrors = (showFaturamentoColumn ? faturamentoQueryData?.loadErrors : undefined) ?? EMPTY_LIST;
  const nfsLoadErrorCount = useMemo(
    () => faturamentoByContract.filter((entry) => Boolean(entry.loadError)).length,
    [faturamentoByContract]
  );

  const isPanelLoading = isLoading;
  const gastosValuesPending = isDataRefreshing;
  const nfsValuesPending = showFaturamentoColumn && (loadingFaturamento || fetchingFaturamento);
  const tetoValuesPending = showTetoOrcamentarioColumn && fetchingTetoOrcamentario;
  const anyValuesPending = gastosValuesPending || nfsValuesPending || tetoValuesPending;

  const visibleLocalityItems = useMemo(
    () => resolveVisibleLocalityItems(visibleLocalities, localitiesCatalog),
    [visibleLocalities, localitiesCatalog]
  );

  const scopedDetailRows = useMemo(
    () => filterRowsByAllowedContracts(detailRows, allowedContracts),
    [detailRows, allowedContracts]
  );

  const scopedNaturezaDetailRows = useMemo(
    () => filterRowsByAllowedContracts(naturezaDetailRows, allowedContracts),
    [naturezaDetailRows, allowedContracts]
  );

  const naturezaRowsByContractKey = useMemo(() => {
    const map = new Map<string, QueryGastosNaturezaDetailRow[]>();
    for (const row of scopedNaturezaDetailRows) {
      const key = normalizeContractOrderKey(
        normalizeGastosOperacionaisContractName(row.contract)
      );
      const bucket = map.get(key);
      if (bucket) bucket.push(row);
      else map.set(key, [row]);
    }
    return map;
  }, [scopedNaturezaDetailRows]);

  const enableNaturezaBreakdown = scopedNaturezaDetailRows.length > 0;

  const filterOptions = useMemo(
    () =>
      readOnlyPoloColumn
        ? getGastosPoloFilterOptions(scopedDetailRows, { polos: filters.polos })
        : getGastosFilterOptions(
            scopedDetailRows,
            { localities: filters.localities },
            inferredLocalityOverrides,
            visibleLocalities
          ),
    [
      scopedDetailRows,
      filters.localities,
      filters.polos,
      inferredLocalityOverrides,
      readOnlyPoloColumn,
      visibleLocalities
    ]
  );

  const localityFilterOptions = useMemo(
    () => [
      ...visibleLocalityItems.map((locality) => ({
        value: locality.key,
        label: locality.label
      })),
      { value: SEM_LOCALIDADE_KEY, label: SEM_LOCALIDADE_LABEL }
    ],
    [visibleLocalityItems]
  );

  const localityTableSelectOptions = useMemo(
    () => labeledToSelectOptions(localityFilterOptions),
    [localityFilterOptions]
  );

  const poloFilterOptions = useMemo(
    () =>
      (readOnlyPoloColumn
        ? (filterOptions as GastosOperacionaisPoloFilterOptions).polos
        : []
      ).map((polo) => ({
        value: polo,
        label: polo === '—' ? 'Sem polo' : polo
      })),
    [filterOptions, readOnlyPoloColumn]
  );

  const contractFilterOptions = useMemo(() => {
    const source =
      allowedContracts?.length
        ? Array.from(
            new Set([
              ...allowedContracts.map((name) => name.trim()).filter(Boolean),
              ...filterOptions.contracts
            ])
          ).sort((a, b) => a.localeCompare(b, 'pt-BR'))
        : filterOptions.contracts;
    return source.map((contract) => ({
      value: contract,
      label: contract,
      searchText: contract
    }));
  }, [allowedContracts, filterOptions.contracts]);

  const hasActiveFilters =
    (readOnlyPoloColumn ? filters.polos.length > 0 : filters.localities.length > 0) ||
    Boolean(
      filters.periodFrom ||
        filters.periodTo ||
        filters.emissaoPeriodFrom ||
        filters.emissaoPeriodTo ||
        filters.recebimentoPeriodFrom ||
        filters.recebimentoPeriodTo
    ) ||
    filters.contracts.length > 0;

  const contractLabelByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of detailRows) {
      const name = row.contract?.trim();
      if (!name) continue;
      map.set(normalizeContractOrderKey(name), name);
    }
    for (const name of GASTOS_OPERACIONAIS_CONTRACT_ORDER) {
      map.set(normalizeContractOrderKey(name), name);
    }
    for (const entry of faturamentoByContract) {
      map.set(normalizeContractOrderKey(entry.contract), entry.contract);
    }
    for (const contract of contractsForDetailLookup) {
      const name = contract.name?.trim();
      if (!name) continue;
      map.set(normalizeContractOrderKey(name), name);
      const costCenterName = contract.costCenter?.name?.trim();
      if (costCenterName) {
        map.set(normalizeContractOrderKey(costCenterName), name);
      }
      const costCenterCode = contract.costCenter?.code?.trim();
      if (costCenterCode) {
        map.set(normalizeContractOrderKey(costCenterCode), name);
      }
    }
    return map;
  }, [detailRows, faturamentoByContract, contractsForDetailLookup]);

  const displayRows = useMemo(() => {
    const filtered = readOnlyPoloColumn
      ? filterGastosDetailRowsByPolo(scopedDetailRows, filters)
      : filterGastosDetailRows(
          scopedDetailRows,
          filters,
          inferredLocalityOverrides,
          visibleLocalities,
          allowedContracts?.length ? undefined : extraContracts
        );
    const aggregated = aggregateGastosDetailRows(filtered);
    const merged = mergeCatalogContractsIntoGastosRows(aggregated, visibleLocalities, {
      spreadsheetContracts: allSpreadsheetContracts,
      excludedContractKeys: enableRowExclusion ? Array.from(excludedContracts) : [],
      resolveExcludedLabel: (key) =>
        contractLabelByKey.get(key) ?? contractLabelByKey.get(normalizeContractOrderKey(key)) ?? key,
      localityOverrides: inferredLocalityOverrides,
      localitiesCatalog,
      allowedContracts,
      extraContracts: allowedContracts?.length ? undefined : extraContracts
    });
    const selectedContractKeys = new Set(
      filters.contracts.map((name) => getGastosContractAggregateKey(name))
    );
    return merged.filter((row) => {
      if (
        selectedContractKeys.size > 0 &&
        !selectedContractKeys.has(getGastosContractAggregateKey(row.contract))
      ) {
        return false;
      }
      if (readOnlyPoloColumn) {
        if (filters.polos.length && !filters.polos.includes((row.polo ?? '').trim() || '—')) {
          return false;
        }
      } else if (
        filters.localities.length &&
        !contractMatchesLocalitiesWithOverrides(
          row.contract,
          filters.localities,
          inferredLocalityOverrides
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    scopedDetailRows,
    filters,
    inferredLocalityOverrides,
    readOnlyPoloColumn,
    visibleLocalities,
    allSpreadsheetContracts,
    enableRowExclusion,
    excludedContracts,
    contractLabelByKey,
    localitiesCatalog,
    allowedContracts,
    extraContracts
  ]);

  const visibleRows = useMemo(() => {
    if (!enableRowExclusion) return displayRows;
    return displayRows.filter(
      (row) => !isContractExcludedFromControleGeralView(row.contract, excludedContracts)
    );
  }, [displayRows, excludedContracts, enableRowExclusion]);

  const faturamentoLookup = useMemo(
    () => buildFaturamentoByContractLookup(faturamentoByContract),
    [faturamentoByContract]
  );

  const contractDetailLookup = useMemo(
    () => buildGastosContractDetailLookup(contractsForDetailLookup),
    [contractsForDetailLookup]
  );

  const resolveContractDetailPath = useCallback(
    (contract: string) => {
      if (!showContractDetails) return null;
      return resolveGastosContractDetailPath(contract, contractDetailLookup, contractsForDetailLookup);
    },
    [showContractDetails, contractDetailLookup, contractsForDetailLookup]
  );

  const visibleRowsWithFaturamento = useMemo(
    () =>
      visibleRows.map((row) => ({
        ...row,
        faturamentoAcumulado: showFaturamentoColumn
          ? resolveContractFaturamento(row.contract, faturamentoLookup)
          : undefined,
        liquidoAcumulado: showFaturamentoColumn
          ? resolveContractLiquido(row.contract, faturamentoLookup)
          : undefined,
        recebidoAcumulado: showFaturamentoColumn
          ? resolveContractRecebido(row.contract, faturamentoLookup)
          : undefined,
        contaVinculadaAcumulado: showFaturamentoColumn
          ? resolveContractContaVinculada(row.contract, faturamentoLookup)
          : undefined,
        nfsLoadError: showFaturamentoColumn
          ? resolveContractNfsLoadError(row.contract, faturamentoLookup)
          : undefined,
        tetoOrcamentario: showTetoOrcamentarioColumn
          ? resolveContractTetoOrcamentario(
              row.contract,
              tetoOrcamentarioLookup,
              filters.periodFrom,
              filters.periodTo
            )
          : undefined
      })),
    [
      visibleRows,
      faturamentoLookup,
      showFaturamentoColumn,
      showTetoOrcamentarioColumn,
      tetoOrcamentarioLookup,
      filters.periodFrom,
      filters.periodTo
    ]
  );

  const tetoContractOptions = useMemo(() => {
    const names = new Set<string>();
    for (const row of visibleRows) {
      if (row.contract.trim()) names.add(row.contract.trim());
    }
    for (const entry of tetoOrcamentarioEntries) {
      if (entry.contractName.trim()) names.add(entry.contractName.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [visibleRows, tetoOrcamentarioEntries]);

  /** Gastos já filtrados (período, polo, localidade), base dos dados por contrato. */
  const fluxoFilteredDetailRows = useMemo(
    () =>
      readOnlyPoloColumn
        ? filterGastosDetailRowsByPolo(scopedDetailRows, filters)
        : filterGastosDetailRows(
            scopedDetailRows,
            filters,
            inferredLocalityOverrides,
            visibleLocalities,
            allowedContracts?.length ? undefined : extraContracts
          ),
    [
      scopedDetailRows,
      filters,
      inferredLocalityOverrides,
      readOnlyPoloColumn,
      visibleLocalities,
      allowedContracts,
      extraContracts
    ]
  );

  /**
   * Dados de um contrato (gastos, naturezas, faturado e recebido), os mesmos para o modal
   * do contrato e para o PDF de vários contratos.
   */
  const buildContratoFluxoDados = useCallback(
    (contract: string): ContratoFluxoDados => {
      void naturezasConfigVersion;
      const gastosRows = filterGastosDetailRowsForContract(fluxoFilteredDetailRows, contract);
      const contractKey = normalizeContractOrderKey(normalizeGastosOperacionaisContractName(contract));
      const naturezaRows = naturezaRowsByContractKey.get(contractKey) ?? [];
      const nfsTotals = resolveContractNfsTotals(contract, faturamentoLookup);

      // Gastos Operacionais: faturado e recebido ficam no mesmo período dos gastos.
      const recebidoEntries = filterRecebidoMensalForContractExact(recebidoMensalByContract, contract);
      const recebidoBruto = showFaturamentoColumn
        ? recebidoEntries
        : clipMensalToPeriod(recebidoEntries, filters.periodFrom, filters.periodTo);

      let faturadoMensal: ContratoFluxoDados['faturadoMensal'];
      if (faturamentoQueryData) {
        const entries = filterFaturadoMensalForContractExact(faturadoMensalByContract, contract);
        faturadoMensal = showFaturamentoColumn
          ? entries
          : clipMensalToPeriod(entries, filters.periodFrom, filters.periodTo);
      }

      const row = visibleRowsWithFaturamento.find((item) => item.contract === contract);
      let rowSnapshot: ControleGeralFluxoRowSnapshot | undefined;
      if (row) {
        const recebido = showFaturamentoColumn
          ? row.recebidoAcumulado ?? 0
          : recebidoBruto.reduce((soma, e) => soma + e.recebido, 0);
        rowSnapshot = {
          gastos: Math.abs(row.totalAcumulado),
          recebido,
          lucroLiquido: calcLucroLiquido(recebido, row.totalAcumulado)
        };
      }

      const totalFaturado = showFaturamentoColumn
        ? row?.faturamentoAcumulado ?? nfsTotals?.faturamento
        : undefined;

      let recebidoMensal = recebidoBruto;
      if (showFaturamentoColumn) {
        const targetRecebido = rowSnapshot?.recebido ?? nfsTotals?.recebido ?? 0;
        if (targetRecebido > 0) recebidoMensal = alignRecebidoMensalSeriesToTotal(recebidoBruto, targetRecebido);
      }

      return { gastosRows, naturezaRows, recebidoMensal, faturadoMensal, totalFaturado, nfsTotals, rowSnapshot };
    },
    [
      naturezasConfigVersion,
      fluxoFilteredDetailRows,
      naturezaRowsByContractKey,
      faturamentoLookup,
      recebidoMensalByContract,
      faturadoMensalByContract,
      faturamentoQueryData,
      showFaturamentoColumn,
      filters.periodFrom,
      filters.periodTo,
      visibleRowsWithFaturamento
    ]
  );

  const fluxoModalDados = useMemo(
    () => (fluxoModalContract ? buildContratoFluxoDados(fluxoModalContract) : null),
    [fluxoModalContract, buildContratoFluxoDados]
  );

  /**
   * Lista de ocultos: cada item guarda a chave salva (para restaurar exatamente ela)
   * e mostra o mesmo nome da tabela. O nome do catálogo vem antes do nome do cadastro
   * de Contratos, senão "SEDES NORTE" (centro de custo) aparecia como "SEDES - LOTE 02".
   */
  const excludedContractLabels = useMemo(() => {
    if (!enableRowExclusion || excludedContracts.size === 0) return [];
    const catalogLabelByKey = new Map<string, string>(
      GASTOS_OPERACIONAIS_CONTRACT_ORDER.map((name) => [normalizeContractOrderKey(name), name])
    );
    return Array.from(excludedContracts)
      .map((key) => {
        const normalized = normalizeContractOrderKey(key);
        const label =
          catalogLabelByKey.get(key) ??
          catalogLabelByKey.get(normalized) ??
          contractLabelByKey.get(key) ??
          contractLabelByKey.get(normalized) ??
          key;
        return { key, label };
      })
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [contractLabelByKey, excludedContracts, enableRowExclusion]);

  const localityGroups = useMemo(() => {
    if (readOnlyPoloColumn) {
      return groupGastosRowsByPolo(visibleRowsWithFaturamento).map((group) => ({
        localityKey: group.poloKey,
        localityLabel: group.poloLabel,
        rows: group.rows,
        subtotal: group.subtotal
      }));
    }
    return groupGastosRowsByLocality(
      visibleRowsWithFaturamento,
      inferredLocalityOverrides,
      visibleLocalities,
      localitiesCatalog
    );
  }, [
    visibleRowsWithFaturamento,
    inferredLocalityOverrides,
    readOnlyPoloColumn,
    visibleLocalities,
    localitiesCatalog
  ]);

  const grandSummary = useMemo(
    () => summarizeGastosPanelRows(visibleRowsWithFaturamento),
    [visibleRowsWithFaturamento]
  );

  const naturezaModalRows = useMemo(() => {
    if (!naturezaModalContract) return [];
    void naturezasConfigVersion;
    const contractKey = normalizeContractOrderKey(
      normalizeGastosOperacionaisContractName(naturezaModalContract.contract)
    );
    const bucket = naturezaRowsByContractKey.get(contractKey) ?? [];
    return aggregateGastosNaturezaRows(bucket, filters.periodFrom, filters.periodTo);
  }, [
    naturezaRowsByContractKey,
    naturezaModalContract,
    filters.periodFrom,
    filters.periodTo,
    naturezasConfigVersion
  ]);

  const naturezaModalTotal = useMemo(
    () => naturezaModalRows.reduce((sum, row) => sum + row.total, 0),
    [naturezaModalRows]
  );

  const naturezaModalTableTotal = naturezaModalContract?.totalAcumulado ?? naturezaModalTotal;
  const naturezaModalResidual = naturezaModalTableTotal - naturezaModalTotal;
  const hasNaturezaModalResidual = Math.abs(naturezaModalResidual) > 0.009;

  const naturezaModalGrouped = useMemo(
    () => groupGastosNaturezaModalRows(naturezaModalRows),
    [naturezaModalRows]
  );

  const allNaturezaSectionKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const tree of naturezaModalGrouped.dfcTrees) {
      keys.add(`dfc:root:${tree.rootKey}`);
      for (const branch of tree.branches) {
        keys.add(`dfc:branch:${tree.rootKey}:${branch.branchKey}`);
        for (const group of branch.leafGroups) {
          keys.add(`dfc:leaf:${group.leafBlockId}`);
        }
      }
    }
    if (naturezaModalGrouped.ungrouped.length > 0) {
      keys.add('dfc:ungrouped');
    }
    return keys;
  }, [naturezaModalGrouped]);

  useLayoutEffect(() => {
    if (!naturezaModalContract) {
      lastInitializedNaturezaContractRef.current = null;
      setNaturezaModalBodyReady(false);
      setCollapsedNaturezaSections((prev) => (prev.size === 0 ? prev : new Set()));
      setExpandedNaturezaBreakdownKey((prev) => (prev === null ? prev : null));
      setSelectedNaturezaSolicitacao((prev) => (prev === null ? prev : null));
      return;
    }

    const contractKey = naturezaModalContract.contract;
    if (lastInitializedNaturezaContractRef.current !== contractKey) {
      lastInitializedNaturezaContractRef.current = contractKey;
      setExpandedNaturezaBreakdownKey(null);
      setSelectedNaturezaSolicitacao(null);
    }

    setCollapsedNaturezaSections((prev) => {
      if (
        prev.size === allNaturezaSectionKeys.size &&
        [...allNaturezaSectionKeys].every((key) => prev.has(key))
      ) {
        return prev;
      }
      return new Set(allNaturezaSectionKeys);
    });
    setNaturezaModalBodyReady(true);
  }, [naturezaModalContract, allNaturezaSectionKeys]);

  const renderNaturezaModalRow = useCallback(
    (row: GastosNaturezaAggRow, paddingLeft: number) => {
      const rowKey = getGastosNaturezaAggRowKey(row);
      const isExpanded = expandedNaturezaBreakdownKey === rowKey;

      return (
        <React.Fragment key={rowKey}>
          <tr className="hover:bg-gray-50/80 dark:hover:bg-gray-800/30">
            <td
              className="px-4 py-2 text-sm text-gray-800 dark:text-gray-200"
              style={{ paddingLeft }}
            >
              <button
                type="button"
                onClick={() => toggleNaturezaBreakdown(rowKey)}
                className="inline-flex w-full items-center gap-1.5 text-left hover:opacity-80"
                aria-expanded={isExpanded}
              >
                {isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />
                )}
                <span>{row.natureza}</span>
              </button>
            </td>
            <td
              className={`px-4 py-2 text-right text-sm tabular-nums font-medium whitespace-nowrap ${gastosNaturezaModalValueClassName(row.total)}`}
            >
              {formatCurrency(row.total)}
            </td>
          </tr>
          {isExpanded && naturezaModalContract ? (
            <GastosNaturezaSolicitacoesBreakdown
              row={row}
              contract={naturezaModalContract.contract}
              periodFrom={filters.periodFrom}
              periodTo={filters.periodTo}
              paddingLeft={paddingLeft}
              valueClassName={gastosNaturezaModalValueClassName(row.total)}
              formatCurrency={formatCurrency}
              formatDate={formatGastosNaturezaDate}
              onOpenSolicitacao={setSelectedNaturezaSolicitacao}
            />
          ) : null}
        </React.Fragment>
      );
    },
    [
      expandedNaturezaBreakdownKey,
      naturezaModalContract,
      filters.periodFrom,
      filters.periodTo,
      toggleNaturezaBreakdown
    ]
  );

  const totalGastos = grandSummary.gastos;

  const selectedRows = useMemo(
    () => visibleRowsWithFaturamento.filter((row) => selectedRowKeys.has(row.rowKey)),
    [visibleRowsWithFaturamento, selectedRowKeys]
  );

  const allVisibleSelected =
    visibleRowsWithFaturamento.length > 0 &&
    visibleRowsWithFaturamento.every((row) => selectedRowKeys.has(row.rowKey));
  const someVisibleSelected = visibleRowsWithFaturamento.some((row) =>
    selectedRowKeys.has(row.rowKey)
  );

  useEffect(() => {
    setSelectedRowKeys((prev) => {
      const visibleKeys = new Set(visibleRowsWithFaturamento.map((row) => row.rowKey));
      const next = new Set(Array.from(prev).filter((key) => visibleKeys.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [visibleRowsWithFaturamento]);

  const clearFilters = () => {
    setFilters(EMPTY_GASTOS_OPERACIONAIS_FILTERS);
  };

  const toggleRowSelection = (rowKey: string) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const row of visibleRowsWithFaturamento) next.delete(row.rowKey);
      } else {
        for (const row of visibleRowsWithFaturamento) next.add(row.rowKey);
      }
      return next;
    });
  };

  const clearRowSelection = () => {
    setSelectedRowKeys(new Set());
  };

  const handleExcludeSelected = () => {
    if (!selectedRows.length) return;

    const contracts = selectedRows.map((row) => row.contract);
    setExcludedContracts((prev) => addControleGeralExcludedContracts(contracts, prev));
    setSelectedRowKeys(new Set());
    setHiddenContractsListMinimized(true);

    toast.success(
      contracts.length === 1
        ? `"${contracts[0]}" ocultado da visualização.`
        : `${contracts.length} contratos ocultados da visualização.`
    );
  };

  const [batchPdfGerando, setBatchPdfGerando] = useState(false);
  /** Sem a coluna de faturamento, as NF's são lidas quando há contrato marcado; o PDF espera por elas. */
  const batchPdfAguardando =
    anyValuesPending ||
    boletosValuesPending ||
    (!showFaturamentoColumn && !faturamentoQueryData && fetchingFaturamento);
  const batchPdfDisabled =
    batchPdfGerando || batchPdfAguardando || !enableNaturezaBreakdown || selectedRows.length === 0;

  const handleBatchContractPdf = async () => {
    if (batchPdfDisabled) return;
    setBatchPdfGerando(true);
    try {
      const inputs = selectedRows.map((row) => ({
        ...buildContratoNaturezaPdfInput({
          contrato: row.contract,
          dados: buildContratoFluxoDados(row.contract),
          periodFrom: filters.periodFrom,
          periodTo: filters.periodTo
        }),
        boletos: boletosResumoDoContrato(row.contract)
      }));
      const { exportContratosNaturezaMensalPdf } = await import('@/lib/exportContratoNaturezaMensalPdf');
      await exportContratosNaturezaMensalPdf(inputs);
      toast.success(
        inputs.length === 1 ? 'PDF do contrato gerado.' : `PDF com ${inputs.length} contratos gerado.`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível gerar o PDF.');
    } finally {
      setBatchPdfGerando(false);
    }
  };

  const gerarPdfIndicadoresMetas = useCallback(async () => {
    try {
      const retirados = metasRetiradosRef.current;
      const grupos = localityGroups.map((group) => ({
        polo: group.localityLabel,
        contratos: group.rows
          .filter((row) => !retirados.has(chaveContratoIndicadores(row.contract)))
          .map((row) => {
          const resumo = buildContratoNaturezaPdfInput({
            contrato: row.contract,
            dados: buildContratoFluxoDados(row.contract),
            periodFrom: filters.periodFrom,
            periodTo: filters.periodTo
          }).resumo;
          return {
            contrato: row.contract,
            faturado: resumo?.faturado,
            gastos: resumo?.gastos ?? Math.abs(row.totalAcumulado),
            recebido: resumo?.recebido ?? 0,
            lucro: resumo?.lucro ?? 0
          };
        })
      }));
      const total = grupos.reduce((soma, g) => soma + g.contratos.length, 0);
      if (total === 0) {
        toast.error('Nenhum contrato selecionado para o PDF.');
        return;
      }
      const data = (ymd: string) => parseGastosPeriodYmd(ymd)?.toLocaleDateString('pt-BR') ?? ymd;
      const periodoLabel =
        filters.periodFrom || filters.periodTo
          ? `Período: ${data(filters.periodFrom)} a ${data(filters.periodTo)}`
          : 'Todo o período';
      const { exportIndicadoresMetasPdf } = await import('@/lib/exportIndicadoresMetasPdf');
      await exportIndicadoresMetasPdf({ periodoLabel, grupos });
      toast.success(`PDF de indicadores e metas gerado (${total} contrato${total === 1 ? '' : 's'}).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível gerar o PDF.');
    } finally {
      setMetasPdfPedido(false);
    }
  }, [localityGroups, buildContratoFluxoDados, filters.periodFrom, filters.periodTo]);

  // Gera assim que as NF's (faturado e recebido) e os gastos estiverem prontos.
  useEffect(() => {
    if (!metasPdfPedido) return;
    if (erroFaturamento && !fetchingFaturamento) {
      toast.error("Não foi possível ler o faturamento e o recebido das NF's.");
      setMetasPdfPedido(false);
      return;
    }
    if (!faturamentoQueryData || fetchingFaturamento || anyValuesPending) return;
    void gerarPdfIndicadoresMetas();
  }, [
    metasPdfPedido,
    erroFaturamento,
    faturamentoQueryData,
    fetchingFaturamento,
    anyValuesPending,
    gerarPdfIndicadoresMetas
  ]);

  const handleRestoreExcluded = (key: string, label: string = key) => {
    setExcludedContracts((prev) => removeControleGeralExcludedContract(key, prev));
    toast.success(`"${label}" restaurado na visualização.`);
  };

  const handleRestoreAllExcluded = () => {
    setExcludedContracts(clearControleGeralExcludedContracts());
    toast.success('Contratos ocultos restaurados.');
  };

  const handleLocalitiesChange = (selected: string[]) => {
    const localities = selected;
    setFilters((prev) => ({
      ...prev,
      localities,
      contracts:
        localities.length > 0
          ? prev.contracts.filter((contract) =>
              contractMatchesLocalitiesWithOverrides(contract, localities, localityOverrides)
            )
          : prev.contracts
    }));
  };

  const handlePolosChange = (selected: string[]) => {
    const polos = selected;
    const poloByContract = new Map<string, string>();
    for (const row of detailRows) {
      if (!poloByContract.has(row.contract)) {
        poloByContract.set(row.contract, (row.polo ?? '').trim() || '—');
      }
    }
    setFilters((prev) => ({
      ...prev,
      polos,
      contracts:
        polos.length > 0
          ? prev.contracts.filter((contract) => polos.includes(poloByContract.get(contract) ?? '—'))
          : prev.contracts
    }));
  };

  const handleContractLocalityChange = (contract: string, value: string) => {
    const locality = (value || 'OUTROS') as EffectiveContractLocality;
    setLocalityOverrides((prev) => {
      const next = applyContractLocalityOverride(contract, locality, prev);
      saveGastosLocalityOverrides(next);
      return next;
    });
  };

  const clampPeriodPair = (from: string, to: string): { from: string; to: string } => {
    if (from && to && from > to) return { from, to: from };
    return { from, to };
  };

  const handlePeriodFromChange = (value: string) => {
    setFilters((prev) => {
      const { from: periodFrom, to: periodTo } = clampPeriodPair(value, prev.periodTo);
      return { ...prev, periodFrom, periodTo };
    });
  };

  const handlePeriodToChange = (value: string) => {
    setFilters((prev) => {
      const { from: periodFrom, to: periodTo } = clampPeriodPair(prev.periodFrom, value);
      return { ...prev, periodFrom, periodTo };
    });
  };

  const handleEmissaoPeriodFromChange = (value: string) => {
    setFilters((prev) => {
      const { from, to } = clampPeriodPair(value, prev.emissaoPeriodTo);
      return {
        ...prev,
        emissaoPeriodFrom: from,
        emissaoPeriodTo: to,
        // Gastos acompanham a apuração por emissão.
        periodFrom: from,
        periodTo: to
      };
    });
  };

  const handleEmissaoPeriodToChange = (value: string) => {
    setFilters((prev) => {
      const { from, to } = clampPeriodPair(prev.emissaoPeriodFrom, value);
      return {
        ...prev,
        emissaoPeriodFrom: from,
        emissaoPeriodTo: to,
        periodFrom: from,
        periodTo: to
      };
    });
  };

  const handleRecebimentoPeriodFromChange = (value: string) => {
    setFilters((prev) => {
      const { from, to } = clampPeriodPair(value, prev.recebimentoPeriodTo);
      return { ...prev, recebimentoPeriodFrom: from, recebimentoPeriodTo: to };
    });
  };

  const handleRecebimentoPeriodToChange = (value: string) => {
    setFilters((prev) => {
      const { from, to } = clampPeriodPair(prev.recebimentoPeriodFrom, value);
      return { ...prev, recebimentoPeriodFrom: from, recebimentoPeriodTo: to };
    });
  };

  const handleEmissaoMonthShift = (delta: -1 | 1) => {
    setFilters((prev) => {
      const { from, to } = shiftCalendarMonthPeriod(
        prev.emissaoPeriodFrom || prev.emissaoPeriodTo,
        delta
      );
      return {
        ...prev,
        emissaoPeriodFrom: from,
        emissaoPeriodTo: to,
        periodFrom: from,
        periodTo: to
      };
    });
  };

  const handleRecebimentoMonthShift = (delta: -1 | 1) => {
    setFilters((prev) => {
      const { from, to } = shiftCalendarMonthPeriod(
        prev.recebimentoPeriodFrom || prev.recebimentoPeriodTo,
        delta
      );
      return { ...prev, recebimentoPeriodFrom: from, recebimentoPeriodTo: to };
    });
  };

  const dualNfsPeriodFilters = showFaturamentoColumn;

  const gastosFiltersFields = (
    <div className="space-y-3">
      {!hideContractFilter || !hideLocalityFilter ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!hideContractFilter ? (
            <div>
              <span className={filterLabelClassName}>Contrato</span>
              <MultiSelectSearchDropdown
                options={contractFilterOptions}
                selected={filters.contracts}
                onChange={(contracts) => setFilters((prev) => ({ ...prev, contracts }))}
                placeholder="Todos os contratos"
                searchPlaceholder="Pesquisar contrato..."
                emptyOptionsMessage="Nenhum contrato disponível."
                emptySearchMessage="Nenhum contrato encontrado."
                listMaxHeight={FILTER_DROPDOWN_LIST_MAX_HEIGHT}
                menuOverlapContent
                noFocusRing
              />
            </div>
          ) : null}

          {!hideLocalityFilter ? (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className={`${filterLabelClassName} !mb-0`}>
                  {readOnlyPoloColumn ? 'Polo' : 'Localidade'}
                </span>
                {!readOnlyPoloColumn ? (
                  <button
                    type="button"
                    onClick={() => setLocalitiesModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                    title="Gerenciar localidades"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Gerenciar
                  </button>
                ) : null}
              </div>
              <MultiSelectSearchDropdown
                options={readOnlyPoloColumn ? poloFilterOptions : localityFilterOptions}
                selected={readOnlyPoloColumn ? filters.polos : filters.localities}
                onChange={readOnlyPoloColumn ? handlePolosChange : handleLocalitiesChange}
                placeholder={readOnlyPoloColumn ? 'Todos os polos' : 'Todas as localidades'}
                searchPlaceholder={
                  readOnlyPoloColumn ? 'Pesquisar polo...' : 'Pesquisar localidade...'
                }
                emptyOptionsMessage={
                  readOnlyPoloColumn ? 'Nenhum polo disponível.' : 'Nenhuma localidade disponível.'
                }
                emptySearchMessage={
                  readOnlyPoloColumn ? 'Nenhum polo encontrado.' : 'Nenhuma localidade encontrada.'
                }
                listMaxHeight={FILTER_DROPDOWN_LIST_MAX_HEIGHT}
                menuOverlapContent
                noFocusRing
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {dualNfsPeriodFilters ? (
        <>
          <div className={filterPeriodCardClassName}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Período de emissão
              </p>
              <MonthPeriodNavigator
                periodFrom={filters.emissaoPeriodFrom || filters.emissaoPeriodTo}
                onShift={handleEmissaoMonthShift}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={filterFieldLabelClassName}>Data inicial</label>
                <DatePickerField
                  value={filters.emissaoPeriodFrom}
                  onChange={handleEmissaoPeriodFromChange}
                  placeholder="dd/mm/aaaa"
                  noFocusRing
                  aria-label="Data inicial de emissão"
                />
              </div>
              <div>
                <label className={filterFieldLabelClassName}>Data final</label>
                <DatePickerField
                  value={filters.emissaoPeriodTo}
                  onChange={handleEmissaoPeriodToChange}
                  placeholder="dd/mm/aaaa"
                  noFocusRing
                  aria-label="Data final de emissão"
                />
              </div>
            </div>
          </div>

          <div className={filterPeriodCardClassName}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Período de recebimento
              </p>
              <MonthPeriodNavigator
                periodFrom={filters.recebimentoPeriodFrom || filters.recebimentoPeriodTo}
                onShift={handleRecebimentoMonthShift}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={filterFieldLabelClassName}>Data inicial</label>
                <DatePickerField
                  value={filters.recebimentoPeriodFrom}
                  onChange={handleRecebimentoPeriodFromChange}
                  placeholder="dd/mm/aaaa"
                  noFocusRing
                  aria-label="Data inicial de recebimento"
                />
              </div>
              <div>
                <label className={filterFieldLabelClassName}>Data final</label>
                <DatePickerField
                  value={filters.recebimentoPeriodTo}
                  onChange={handleRecebimentoPeriodToChange}
                  placeholder="dd/mm/aaaa"
                  noFocusRing
                  aria-label="Data final de recebimento"
                />
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className={`${filterPeriodCardClassName} grid grid-cols-1 gap-3 sm:grid-cols-2`}>
          <div>
            <label className={filterFieldLabelClassName}>Data inicial</label>
            <DatePickerField
              value={filters.periodFrom}
              onChange={handlePeriodFromChange}
              placeholder="dd/mm/aaaa"
              noFocusRing
              aria-label="Data inicial"
            />
          </div>
          <div>
            <label className={filterFieldLabelClassName}>Data final</label>
            <DatePickerField
              value={filters.periodTo}
              onChange={handlePeriodToChange}
              placeholder="dd/mm/aaaa"
              noFocusRing
              aria-label="Data final"
            />
          </div>
        </div>
      )}

      {showPrevisaoBoletosColumn ? (
        <div className={filterPeriodCardClassName}>
          <p className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
            Boletos em aberto
          </p>
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Vencimento até esta data, separado do período dos gastos. Os vencidos em aberto entram
            sempre. Vazio: usa a data final dos gastos.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={filterFieldLabelClassName}>Vencimento até</label>
              <DatePickerField
                value={boletosVencimentoAte}
                onChange={setBoletosVencimentoAte}
                placeholder="dd/mm/aaaa"
                noFocusRing
                aria-label="Vencimento máximo dos boletos"
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  const buildMesesLabel = useCallback(
    (row: GastosOperacionaisRow) => {
      const singleMonth = getSingleCalendarMonthFromPeriod(filters.periodFrom, filters.periodTo);
      if (singleMonth) {
        return (
          MONTH_OPTIONS.find((month) => month.value === singleMonth.month)?.label ??
          String(singleMonth.month)
        );
      }
      return `${row.mesesApuracao} ${row.mesesApuracao === 1 ? 'mês' : 'meses'}`;
    },
    [filters.periodFrom, filters.periodTo]
  );

  const buildAnoLabel = useCallback(
    (row: GastosOperacionaisRow) => {
      const singleYear = getSingleYearFromPeriod(filters.periodFrom, filters.periodTo);
      if (singleYear != null) {
        return String(singleYear);
      }
      return formatAnoApuracao(row.anoMin, row.anoMax);
    },
    [filters.periodFrom, filters.periodTo]
  );

  const buildPdfFilterLines = useCallback((): string[] => {
    const lines: string[] = [];

    if (readOnlyPoloColumn) {
      if (filters.polos.length) {
        lines.push(`Polos: ${filters.polos.join(', ')}`);
      }
    } else if (filters.localities.length) {
      lines.push(
        `Localidades: ${filters.localities
          .map((key) => getLocalityLabel(key, localitiesCatalog))
          .join(', ')}`
      );
    }
    const periodLabel = formatGastosPeriodFilterLabel(filters.periodFrom, filters.periodTo);
    if (periodLabel && !showFaturamentoColumn) {
      lines.push(`Período: ${periodLabel}`);
    }
    const emissaoLabel = formatGastosPeriodFilterLabel(
      filters.emissaoPeriodFrom,
      filters.emissaoPeriodTo
    );
    if (emissaoLabel && showFaturamentoColumn) {
      lines.push(`Período emissão: ${emissaoLabel}`);
    }
    const recebimentoLabel = formatGastosPeriodFilterLabel(
      filters.recebimentoPeriodFrom,
      filters.recebimentoPeriodTo
    );
    if (recebimentoLabel) {
      lines.push(`Período recebimento: ${recebimentoLabel}`);
    }
    if (filters.contracts.length) {
      lines.push(`Contratos: ${filters.contracts.join(', ')}`);
    }
    if (showPrevisaoBoletosColumn && boletosAte) {
      lines.push(`Boletos em aberto (vencimento): ${formatGastosPeriodFilterLabel('', boletosAte)}`);
    }
    if (hasActiveFilters) {
      lines.push(`Total filtrado: ${formatCurrency(totalGastos)}`);
    }

    return lines;
  }, [
    filters,
    hasActiveFilters,
    totalGastos,
    readOnlyPoloColumn,
    showFaturamentoColumn,
    localitiesCatalog,
    showPrevisaoBoletosColumn,
    boletosAte
  ]);

  const canExportPdf =
    visibleRows.length > 0 || (overviewForExport?.contracts.length ?? 0) > 0;

  /** Dados do PDF (por localidade + total geral) com o que está na tela. */
  const buildFaturamentoPdfInput = useCallback((): ExportControleGeralContratosPdfInput => {
    const buildPdfSummary = (rows: readonly GastosOperacionaisRow[]) => {
      const summary = summarizeGastosPanelRows(rows);
      return {
        ...summary,
        tetoMinusGasto: calcTetoMinusGasto(summary.tetoOrcamentario, summary.gastos),
        gastoTetoPercent: formatGastoSobreTetoPercent(summary.tetoOrcamentario, summary.gastos),
        gastoFatPercent: formatGastoFaturamentoPercent(summary.gastos, summary.faturamento),
        gastoRecPercent: formatGastoRecebidoPercent(summary.gastos, summary.recebido)
      };
    };

    return {
      contractCount: visibleRowsWithFaturamento.length,
      groups: localityGroups.map((group) => ({
        localityLabel: group.localityLabel,
        contractCount: group.rows.length,
        summary: buildPdfSummary(group.rows),
        rows: group.rows.map((row) => {
          const gastos = Math.abs(row.totalAcumulado);
          const faturamento = row.faturamentoAcumulado ?? 0;
          const recebido = row.recebidoAcumulado ?? 0;
          const tetoOrcamentario = row.tetoOrcamentario ?? 0;
          return {
            contract: row.contract,
            mesesLabel: buildMesesLabel(row),
            anoLabel: buildAnoLabel(row),
            faturamento,
            liquido: row.liquidoAcumulado ?? 0,
            recebido,
            contaVinculada: row.contaVinculadaAcumulado ?? null,
            tetoOrcamentario,
            gastos,
            tetoMinusGasto: calcTetoMinusGasto(tetoOrcamentario, gastos),
            gastoTetoPercent: formatGastoSobreTetoPercent(tetoOrcamentario, gastos),
            lucroLiquido: calcLucroLiquido(recebido, row.totalAcumulado),
            gastoFatPercent: formatGastoFaturamentoPercent(row.totalAcumulado, faturamento),
            gastoRecPercent: formatGastoRecebidoPercent(row.totalAcumulado, recebido)
          };
        })
      })),
      grandSummary: buildPdfSummary(visibleRowsWithFaturamento)
    };
  }, [buildAnoLabel, buildMesesLabel, localityGroups, visibleRowsWithFaturamento]);

  const fetchedAtLabel = fetchedAt
    ? new Date(fetchedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : undefined;
  const pdfBuilderReady = showFaturamentoColumn && !isLoading && !isError && !anyValuesPending;
  useEffect(() => {
    if (!onPdfInputBuilderChange) return;
    onPdfInputBuilderChange(
      pdfBuilderReady ? () => ({ ...buildFaturamentoPdfInput(), sheetUpdatedAt: fetchedAtLabel }) : null
    );
  }, [onPdfInputBuilderChange, pdfBuilderReady, buildFaturamentoPdfInput, fetchedAtLabel]);

  const handleExportPdf = useCallback(async () => {
    const hasGastosData = visibleRows.length > 0;
    const hasOverviewData = (overviewForExport?.contracts.length ?? 0) > 0;

    if (!hasGastosData && !hasOverviewData) {
      toast.error('Nenhum dado para exportar com os filtros atuais.');
      return;
    }

    setExportingPdf(true);
    try {
      const sheetUpdatedAt = fetchedAt
        ? new Date(fetchedAt).toLocaleString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : undefined;

      const buildOverviewSection = () => {
        if (!overviewForExport?.contracts.length) return undefined;

        const rows = overviewForExport.contracts.map((contract) => ({
          name: contract.name,
          number: contract.number,
          costCenter: contract.costCenter?.name || contract.costCenter?.code || '—',
          faturamentoAcumulado: contract.faturamentoAcumulado,
          faturamentoAnual:
            contract.faturamentoAnualAplica === false ? null : contract.faturamentoAnual,
          totalProducaoSemanal: contract.totalProducaoSemanal,
          valorOrcado: contract.valorOrcado,
          pendenteFaturamento: contract.pendenteFaturamento
        }));

        const totals = rows.reduce(
          (acc, row) => ({
            faturamentoAcumulado: acc.faturamentoAcumulado + row.faturamentoAcumulado,
            faturamentoAnual:
              row.faturamentoAnual == null
                ? acc.faturamentoAnual
                : acc.faturamentoAnual + row.faturamentoAnual,
            totalProducaoSemanal: acc.totalProducaoSemanal + row.totalProducaoSemanal,
            valorOrcado: acc.valorOrcado + row.valorOrcado,
            pendenteFaturamento: acc.pendenteFaturamento + row.pendenteFaturamento
          }),
          {
            faturamentoAcumulado: 0,
            faturamentoAnual: 0,
            totalProducaoSemanal: 0,
            valorOrcado: 0,
            pendenteFaturamento: 0
          }
        );

        const hasAnnualFilter = overviewForExport.filterYear != null;

        return {
          searchTerm: overviewForExport.searchTerm,
          filterYear: overviewForExport.filterYear,
          rows,
          totals: {
            contractCount: rows.length,
            faturamentoAcumulado: totals.faturamentoAcumulado,
            faturamentoAnual: hasAnnualFilter ? totals.faturamentoAnual : null,
            totalProducaoSemanal: totals.totalProducaoSemanal,
            valorOrcado: totals.valorOrcado,
            pendenteFaturamento: totals.pendenteFaturamento
          }
        };
      };

      if (showFaturamentoColumn) {
        await exportControleGeralContratosPdf({
          ...buildFaturamentoPdfInput(),
          title: pdfTitle,
          sheetUpdatedAt,
          overviewSection: buildOverviewSection()
        });
      } else {
        await exportGastosOperacionaisPdf({
          filterLines: buildPdfFilterLines(),
          totalGastos,
          contractCount: visibleRows.length,
          localityCount: localityGroups.length,
          groups: localityGroups.map((group) => ({
            localityLabel: group.localityLabel,
            contractCount: group.rows.length,
            subtotal: group.subtotal,
            rows: group.rows.map((row) => ({
              contract: row.contract,
              mesesLabel: buildMesesLabel(row),
              anoLabel: buildAnoLabel(row),
              total: row.totalAcumulado
            }))
          })),
          sheetUpdatedAt
        });
      }

      toast.success('PDF exportado com sucesso.');
    } catch {
      toast.error('Erro ao gerar o PDF. Tente novamente.');
    } finally {
      setExportingPdf(false);
    }
  }, [
    buildAnoLabel,
    buildFaturamentoPdfInput,
    buildMesesLabel,
    buildPdfFilterLines,
    fetchedAt,
    localityGroups,
    overviewForExport,
    pdfTitle,
    showFaturamentoColumn,
    totalGastos,
    visibleRows.length,
    visibleRowsWithFaturamento
  ]);

  return (
    <>
    <Card>
      <CardHeader className={cadastroListClasses.cardHeader}>
        <div className={cadastroListClasses.cardHeaderRow}>
          <div className={cadastroListClasses.cardHeaderIconRow}>
            <div className="rounded-lg bg-red-100 p-2 sm:p-3 dark:bg-red-900/30">
              <Wallet className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                {panelTitle}
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {panelDescription}
                {fetchedAt && !hideDataRefreshControls ? (
                  <>
                    {' · '}
                    Atualizado em{' '}
                    {new Date(fetchedAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </>
                ) : null}
              </p>
            </div>
          </div>

          {(showPdfExport ||
          showNaturezasCatalogButton ||
          showFaturamentoColumn ||
          Boolean(onRetry) ||
          showTetoOrcamentarioColumn) ? (
            <div className={cadastroListClasses.cardToolbar}>
              {readOnly ? null : (
              <button
                type="button"
                onClick={() => setIsFiltersModalOpen(true)}
                className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  hasActiveFilters
                    ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                }`}
                aria-label="Abrir filtro"
                title={hasActiveFilters ? 'Filtro (ativo)' : 'Filtro'}
              >
                <Filter className="h-4 w-4" />
                {hasActiveFilters ? (
                  <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                ) : null}
              </button>
              )}

              {showNaturezasCatalogButton ? (
                <button
                  type="button"
                  onClick={() => setNaturezasModalOpen(true)}
                  className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  aria-label="Gerenciar naturezas"
                  title={
                    newTotvsNaturezasCount > 0
                      ? `Naturezas (${newTotvsNaturezasCount} nova(s))`
                      : 'Naturezas'
                  }
                >
                  <Tags className="h-4 w-4" aria-hidden />
                  {newTotvsNaturezasCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-gray-900">
                      {newTotvsNaturezasCount > 9 ? '9+' : newTotvsNaturezasCount}
                    </span>
                  ) : null}
                </button>
              ) : null}

              {showTetoOrcamentarioColumn && !readOnly ? (
                <button
                  type="button"
                  onClick={() => {
                    const singleMonth = getSingleCalendarMonthFromPeriod(
                      filters.periodFrom,
                      filters.periodTo
                    );
                    setTetoModalPrefill({
                      year: singleMonth?.year,
                      month: singleMonth?.month
                    });
                    setTetoModalOpen(true);
                  }}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  aria-label="Cadastrar teto"
                  title="Cadastrar teto"
                >
                  <PiggyBank className="h-4 w-4" aria-hidden />
                </button>
              ) : null}

              {batchPdfUi ? (
                <button
                  type="button"
                  onClick={() => setMetasSelecaoAberta(true)}
                  disabled={isPanelLoading || metasPdfPedido || visibleRows.length === 0}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  aria-label={metasPdfPedido ? 'Gerando PDF de indicadores e metas' : 'PDF de indicadores e metas'}
                  title={metasPdfPedido ? 'Gerando PDF de indicadores e metas…' : 'PDF de indicadores e metas'}
                >
                  {metasPdfPedido ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Gauge className="h-4 w-4" aria-hidden />
                  )}
                </button>
              ) : null}

              {showPdfExport || showFaturamentoColumn ? (
                <button
                  type="button"
                  onClick={() => void handleExportPdf()}
                  disabled={isPanelLoading || anyValuesPending || exportingPdf || !canExportPdf}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  aria-label={exportingPdf ? 'Gerando PDF' : 'Exportar PDF'}
                  title={exportingPdf ? 'Gerando PDF…' : 'Exportar PDF'}
                >
                  {exportingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden />
                  )}
                </button>
              ) : null}

              {onRetry && !hideDataRefreshControls ? (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={isPanelLoading || fetchingFaturamento}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  aria-label="Atualizar planilha"
                  title="Atualizar planilha"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${isPanelLoading || fetchingFaturamento ? 'animate-spin' : ''}`}
                    aria-hidden
                  />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className={cadastroListClasses.cardContent}>
        {showFaturamentoColumn && !nfsValuesPending && nfsLoadErrorCount > 0 ? (
          <div className="mb-4 flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p>
                Falha ao capturar faturamento/líquido/recebido em{' '}
                <strong>{nfsLoadErrorCount}</strong> contrato(s)
                {nfsLoadErrors.length > 0
                  ? ` (abas: ${nfsLoadErrors.map((error) => error.sheetName).join(', ')})`
                  : ''}
                . Não exibimos R$ 0,00 nesses casos — recarregue a planilha.
              </p>
            </div>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                disabled={isPanelLoading || fetchingFaturamento}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${fetchingFaturamento ? 'animate-spin' : ''}`}
                  aria-hidden
                />
                Recarregar
              </button>
            ) : null}
          </div>
        ) : null}
        {isPanelLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-gray-500 dark:text-gray-400">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            <span>Carregando dados do controle...</span>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <AlertCircle className="h-10 w-10 text-red-500" aria-hidden />
            <p className="max-w-md text-sm text-red-700 dark:text-red-300">
              {errorMessage ?? 'Erro ao carregar dados da planilha.'}
            </p>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Tentar novamente
              </button>
            ) : null}
          </div>
        ) : scopedDetailRows.length === 0 && !(allowedContracts?.length) ? (
          <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
            Nenhum gasto operacional encontrado.
          </div>
        ) : (
          <>
            {rowExclusionUi ? (
              <HiddenContractsPanel
                contracts={excludedContractLabels}
                minimized={hiddenContractsListMinimized}
                onToggleMinimized={() => setHiddenContractsListMinimized((prev) => !prev)}
                onRestoreAll={handleRestoreAllExcluded}
                onRestoreOne={handleRestoreExcluded}
              />
            ) : null}

            {displayRows.length === 0 ? (
              <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                Nenhum gasto encontrado para os filtros selecionados.
              </div>
            ) : rowExclusionUi && visibleRows.length === 0 ? (
              <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                <p>Todos os contratos visíveis foram ocultados.</p>
                <button
                  type="button"
                  onClick={handleRestoreAllExcluded}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  Restaurar todos
                </button>
              </div>
            ) : (
              <>
                {rowSelectionUi && selectedRows.length > 0 ? (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-4 py-3 dark:border-blue-900/40 dark:bg-blue-950/20">
                    <p className="text-sm text-blue-900 dark:text-blue-200">
                      {selectedRows.length}{' '}
                      {selectedRows.length === 1 ? 'contrato selecionado' : 'contratos selecionados'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={clearRowSelection}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/40"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                        Desmarcar todos
                      </button>
                      {batchPdfUi ? (
                        <button
                          type="button"
                          onClick={() => void handleBatchContractPdf()}
                          disabled={batchPdfDisabled}
                          title={
                            !enableNaturezaBreakdown
                              ? 'Sem dados por natureza para montar o PDF.'
                              : batchPdfAguardando
                                ? 'Aguardando os valores carregarem.'
                                : 'Um PDF com o histórico de cada contrato marcado'
                          }
                          className="inline-flex items-center gap-1.5 rounded-md border border-blue-600 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-blue-400 dark:bg-transparent dark:text-blue-300 dark:hover:bg-blue-900/40"
                        >
                          {batchPdfGerando || batchPdfAguardando ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {batchPdfGerando ? 'Gerando PDF…' : 'Gerar PDF dos selecionados'}
                        </button>
                      ) : null}
                      {rowExclusionUi ? (
                        <button
                          type="button"
                          onClick={handleExcludeSelected}
                          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden />
                          Excluir da visualização
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : rowExclusionUi ? (
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    Marque os contratos com o checkbox e use &quot;Excluir da visualização&quot; para
                    ocultá-los{batchPdfUi ? ' ou "Gerar PDF dos selecionados" para um PDF com todos eles' : ''}.
                  </p>
                ) : rowSelectionUi ? (
                  <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                    Marque os contratos com o checkbox e use &quot;Gerar PDF dos selecionados&quot; para
                    um PDF com o histórico de todos eles.
                  </p>
                ) : null}

                {anyValuesPending ? (
                  <p className="mb-3 flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Carregando valores. Eles aparecem quando todas as informações estiverem prontas.
                  </p>
                ) : null}

                <div className="table-scroll">
                  <table
                    className="w-full text-sm table-fixed [&_td]:!min-w-0 [&_th]:!min-w-0"
                    style={{ minWidth: tableWidth }}
                  >
                    <colgroup>
                      {resizableColumns.map((column) => (
                        <col
                          key={column.key}
                          style={{ width: columnWidths[column.key] ?? column.defaultWidth }}
                        />
                      ))}
                    </colgroup>
                    <thead className="border-b border-gray-200 bg-gray-50/90 dark:border-gray-700 dark:bg-gray-900/50">
                      <tr>
                        {rowSelectionUi ? (
                          <ResizableTh
                            className="px-2 py-2.5 text-center"
                            width={columnWidths.select}
                            minWidth={columnMinWidth('select')}
                            onWidthChange={(width) => setColumnWidth('select', width)}
                          >
                            <RowSelectCheckbox
                              checked={allVisibleSelected}
                              indeterminate={someVisibleSelected && !allVisibleSelected}
                              onChange={toggleSelectAllVisible}
                              ariaLabel="Selecionar todos os contratos visíveis"
                            />
                          </ResizableTh>
                        ) : null}
                        <ResizableTh
                          className={contractThClassName}
                          width={columnWidths.contrato}
                          minWidth={columnMinWidth('contrato')}
                          onWidthChange={(width) => setColumnWidth('contrato', width)}
                        >
                          Contrato
                        </ResizableTh>
                        <ResizableTh
                          className={dataCenterThClassName}
                          width={columnWidths.mes}
                          minWidth={columnMinWidth('mes')}
                          onWidthChange={(width) => setColumnWidth('mes', width)}
                        >
                          <span title="Mês de apuração">Mês</span>
                        </ResizableTh>
                        <ResizableTh
                          className={dataCenterThClassName}
                          width={columnWidths.ano}
                          minWidth={columnMinWidth('ano')}
                          onWidthChange={(width) => setColumnWidth('ano', width)}
                        >
                          <span title="Ano de apuração">Ano</span>
                        </ResizableTh>
                        {!hideLocalityColumn ? (
                          <ResizableTh
                            className={dataCenterThClassName}
                            width={columnWidths.localidade}
                            minWidth={columnMinWidth('localidade')}
                            onWidthChange={(width) => setColumnWidth('localidade', width)}
                          >
                            {readOnlyPoloColumn ? 'Polo' : 'Local'}
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.faturamento}
                            minWidth={columnMinWidth('faturamento')}
                            onWidthChange={(width) => setColumnWidth('faturamento', width)}
                          >
                            Faturamento
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.liquido}
                            minWidth={columnMinWidth('liquido')}
                            onWidthChange={(width) => setColumnWidth('liquido', width)}
                          >
                            Líquido
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.recebido}
                            minWidth={columnMinWidth('recebido')}
                            onWidthChange={(width) => setColumnWidth('recebido', width)}
                          >
                            Recebido
                          </ResizableTh>
                        ) : null}
                        {showTetoOrcamentarioColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.teto}
                            minWidth={columnMinWidth('teto')}
                            onWidthChange={(width) => setColumnWidth('teto', width)}
                          >
                            Teto orçamentário
                          </ResizableTh>
                        ) : null}
                        <ResizableTh
                          className={amountCurrencyThClassName}
                          width={columnWidths.gastos}
                          minWidth={columnMinWidth('gastos')}
                          onWidthChange={(width) => setColumnWidth('gastos', width)}
                        >
                          {totalColumnLabel}
                        </ResizableTh>
                        {showPrevisaoBoletosColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.boletos}
                            minWidth={columnMinWidth('boletos')}
                            onWidthChange={(width) => setColumnWidth('boletos', width)}
                          >
                            <span title="Boletos em aberto no Controle de Boletos, com vencimento até o fim do período">
                              Previsão em boletos
                            </span>
                          </ResizableTh>
                        ) : null}
                        {showPrevisaoBoletosColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths['gastos-boletos']}
                            minWidth={columnMinWidth('gastos-boletos')}
                            onWidthChange={(width) => setColumnWidth('gastos-boletos', width)}
                          >
                            <span title="Total gasto mais os boletos em aberto">Total + boletos</span>
                          </ResizableTh>
                        ) : null}
                        {showTetoOrcamentarioColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths['saldo-gastar']}
                            minWidth={columnMinWidth('saldo-gastar')}
                            onWidthChange={(width) => setColumnWidth('saldo-gastar', width)}
                          >
                            Saldo a gastar
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths.lucro}
                            minWidth={columnMinWidth('lucro')}
                            onWidthChange={(width) => setColumnWidth('lucro', width)}
                          >
                            Lucro líquido
                          </ResizableTh>
                        ) : null}
                        {showTetoOrcamentarioColumn ? (
                          <ResizableTh
                            className={amountPercentThClassName}
                            width={columnWidths['gasto-teto']}
                            minWidth={columnMinWidth('gasto-teto')}
                            onWidthChange={(width) => setColumnWidth('gasto-teto', width)}
                          >
                            GASTO / TETO (%)
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountPercentThClassName}
                            width={columnWidths['gasto-fat']}
                            minWidth={columnMinWidth('gasto-fat')}
                            onWidthChange={(width) => setColumnWidth('gasto-fat', width)}
                          >
                            GASTO / FAT (%)
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountPercentThClassName}
                            width={columnWidths['gasto-rec']}
                            minWidth={columnMinWidth('gasto-rec')}
                            onWidthChange={(width) => setColumnWidth('gasto-rec', width)}
                          >
                            GASTO / REC (%)
                          </ResizableTh>
                        ) : null}
                        {showFaturamentoColumn ? (
                          <ResizableTh
                            className={amountCurrencyThClassName}
                            width={columnWidths['saldo-cv']}
                            minWidth={columnMinWidth('saldo-cv')}
                            onWidthChange={(width) => setColumnWidth('saldo-cv', width)}
                          >
                            SALDO TOTAL - CV
                          </ResizableTh>
                        ) : null}
                        {enableContractBreakdown ? (
                          <th className={`${cadastroListClasses.thRight} w-16`}>Ação</th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                      {localityGroups.map((group) => {
                        const groupSummary = summarizeGastosPanelRows(group.rows);

                        return (
                        <React.Fragment key={group.localityKey}>
                          <tr className="bg-amber-50 dark:bg-amber-950/30">
                            <td
                              colSpan={tableColumnCount}
                              className="px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300"
                            >
                              {group.localityLabel}
                            </td>
                          </tr>
                          {group.rows.map((row) => (
                            <React.Fragment key={row.rowKey}>
                            <tr
                              className={`transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50 ${
                                rowSelectionUi && selectedRowKeys.has(row.rowKey)
                                  ? 'bg-blue-50/70 dark:bg-blue-950/20'
                                  : ''
                              }`}
                            >
                              {rowSelectionUi ? (
                                <td className="px-2 py-2 text-center">
                                  <div
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) => event.stopPropagation()}
                                  >
                                    <RowSelectCheckbox
                                      checked={selectedRowKeys.has(row.rowKey)}
                                      onChange={() => toggleRowSelection(row.rowKey)}
                                      ariaLabel={`Selecionar ${row.contract}`}
                                    />
                                  </div>
                                </td>
                              ) : null}
                              <td className={contractCellClassName}>
                                <div className="flex items-center gap-2">
                                  {enableContractBreakdown ? (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        alternarSubitens(row.rowKey);
                                      }}
                                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
                                      aria-expanded={subitensAbertos.has(row.rowKey)}
                                      aria-label={subitensAbertos.has(row.rowKey) ? 'Recolher detalhes' : 'Mostrar detalhes'}
                                      title={subitensAbertos.has(row.rowKey) ? 'Recolher detalhes' : 'Mostrar detalhes'}
                                    >
                                      {subitensAbertos.has(row.rowKey) ? (
                                        <ChevronDown className="h-4 w-4" aria-hidden />
                                      ) : (
                                        <ChevronRight className="h-4 w-4" aria-hidden />
                                      )}
                                    </button>
                                  ) : null}
                                  {enableContractFluxoModal ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setFluxoModalContract(row.contract);
                                      }}
                                      className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                                      title="Ver detalhes e evolução financeira"
                                    >
                                      <span className="truncate">{row.contract}</span>
                                    </button>
                                  ) : (
                                    (() => {
                                      const detailPath = resolveContractDetailPath(row.contract);
                                      if (!detailPath) return row.contract;

                                      return (
                                        <Link
                                          href={detailPath}
                                          onClick={(event: React.MouseEvent) => event.stopPropagation()}
                                          className="inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                                        >
                                          <span>{row.contract}</span>
                                          <ExternalLink
                                            className="h-3.5 w-3.5 shrink-0 opacity-70"
                                            aria-hidden
                                          />
                                        </Link>
                                      );
                                    })()
                                  )}
                                  {enableContractFluxoModal && resolveContractDetailPath(row.contract) ? (
                                    <Link
                                      href={resolveContractDetailPath(row.contract)!}
                                      onClick={(e: React.MouseEvent) => e.stopPropagation()}
                                      className="inline-flex shrink-0 rounded p-0.5 text-blue-600 opacity-70 hover:bg-blue-50 hover:opacity-100 dark:text-blue-400 dark:hover:bg-blue-950/40"
                                      title="Abrir cadastro do contrato"
                                      aria-label={`Abrir cadastro de ${row.contract}`}
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                    </Link>
                                  ) : null}
                                </div>
                              </td>
                              <td className={dataCenterCellClassName}>
                                {renderPendingValue(gastosValuesPending, buildMesesLabel(row))}
                              </td>
                              <td className={dataCenterCellClassName}>
                                {renderPendingValue(gastosValuesPending, buildAnoLabel(row))}
                              </td>
                              {!hideLocalityColumn ? (
                                <td className={`${dataCenterCellClassName} text-gray-700 dark:text-gray-300`}>
                                  {readOnlyPoloColumn ? (
                                    row.polo?.trim() || '—'
                                  ) : (
                                    <StringSingleSelectDropdown
                                      value={getEffectiveContractLocality(row.contract, inferredLocalityOverrides)}
                                      onChange={(value) =>
                                        handleContractLocalityChange(row.contract, value)
                                      }
                                      options={localityTableSelectOptions}
                                      allowEmpty={false}
                                      disableSearch
                                      hideChevron
                                      className={localitySelectWrapperClassName}
                                      triggerClassName={localitySelectTriggerClassName}
                                    />
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td className={`${amountCurrencyCellClassName} text-green-600 dark:text-green-400`}>
                                  {renderPendingValue(
                                    nfsValuesPending,
                                    renderNfsAmountOrError(
                                      row.faturamentoAcumulado,
                                      row.nfsLoadError,
                                      onRetry
                                    )
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td className={`${amountCurrencyCellClassName} text-blue-600 dark:text-blue-400`}>
                                  {renderPendingValue(
                                    nfsValuesPending,
                                    renderNfsAmountOrError(
                                      row.liquidoAcumulado,
                                      row.nfsLoadError,
                                      onRetry
                                    )
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td className={`${amountCurrencyCellClassName} text-sky-600 dark:text-sky-400`}>
                                  {renderPendingValue(
                                    nfsValuesPending,
                                    renderNfsAmountOrError(
                                      row.recebidoAcumulado,
                                      row.nfsLoadError,
                                      onRetry
                                    )
                                  )}
                                </td>
                              ) : null}
                              {showTetoOrcamentarioColumn ? (
                                <td
                                  className={`${amountCurrencyCellClassName} ${tetoOrcamentarioClassName(
                                    row.totalAcumulado,
                                    row.tetoOrcamentario ?? 0
                                  )}`}
                                >
                                  {tetoValuesPending ? (
                                    <ValueLoadingMark />
                                  ) : (
                                  <button
                                    type="button"
                                    title="Cadastrar / editar teto orçamentário"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      const singleMonth = getSingleCalendarMonthFromPeriod(
                                        filters.periodFrom,
                                        filters.periodTo
                                      );
                                      setTetoModalPrefill({
                                        contractName: row.contract,
                                        year: singleMonth?.year,
                                        month: singleMonth?.month
                                      });
                                      setTetoModalOpen(true);
                                    }}
                                    className="mx-auto block rounded-md px-1.5 py-0.5 tabular-nums transition-colors hover:bg-gray-100 hover:underline dark:hover:bg-gray-800"
                                  >
                                    {(row.tetoOrcamentario ?? 0) > 0
                                      ? formatCurrency(row.tetoOrcamentario ?? 0)
                                      : '—'}
                                  </button>
                                  )}
                                </td>
                              ) : null}
                              <td
                                className={`${amountCurrencyCellClassName} text-red-600 dark:text-red-400 ${
                                  enableNaturezaBreakdown && !gastosValuesPending
                                    ? 'cursor-pointer rounded-md hover:bg-blue-50/70 hover:underline dark:hover:bg-blue-950/30'
                                    : ''
                                }`}
                                role={enableNaturezaBreakdown && !gastosValuesPending ? 'button' : undefined}
                                tabIndex={enableNaturezaBreakdown && !gastosValuesPending ? 0 : undefined}
                                title={
                                  gastosValuesPending
                                    ? 'Carregando'
                                    : enableNaturezaBreakdown
                                    ? 'Clique para ver naturezas e valores'
                                    : undefined
                                }
                                onClick={
                                  enableNaturezaBreakdown && !gastosValuesPending
                                    ? (event) => {
                                        event.stopPropagation();
                                        openNaturezaModal(row);
                                      }
                                    : undefined
                                }
                                onKeyDown={
                                  enableNaturezaBreakdown && !gastosValuesPending
                                    ? (event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                          event.preventDefault();
                                          event.stopPropagation();
                                          openNaturezaModal(row);
                                        }
                                      }
                                    : undefined
                                }
                              >
                                {renderPendingValue(
                                  gastosValuesPending,
                                  formatCurrency(Math.abs(row.totalAcumulado))
                                )}
                              </td>
                              {showPrevisaoBoletosColumn ? (
                                <td className={`${amountCurrencyCellClassName} text-orange-600 dark:text-orange-400`}>
                                  {renderPendingValue(
                                    boletosValuesPending,
                                    boletosDoContrato(row.contract) > 0
                                      ? formatCurrency(boletosDoContrato(row.contract))
                                      : '—'
                                  )}
                                </td>
                              ) : null}
                              {showPrevisaoBoletosColumn ? (
                                <td className={`${amountCurrencyCellClassName} font-semibold text-red-700 dark:text-red-300`}>
                                  {renderPendingValue(
                                    boletosValuesPending || gastosValuesPending,
                                    formatCurrency(Math.abs(row.totalAcumulado) + boletosDoContrato(row.contract))
                                  )}
                                </td>
                              ) : null}
                              {showTetoOrcamentarioColumn ? (
                                <td
                                  className={`${amountCurrencyCellClassName} ${tetoMinusGastoClassName(
                                    row.tetoOrcamentario ?? 0,
                                    row.totalAcumulado
                                  )}`}
                                >
                                  {renderPendingValue(
                                    tetoValuesPending || gastosValuesPending,
                                    formatTetoMinusGasto(row.tetoOrcamentario ?? 0, row.totalAcumulado)
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td
                                  className={`${amountCurrencyCellClassName} ${
                                    row.nfsLoadError
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : lucroLiquidoClassName(
                                          calcLucroLiquido(
                                            row.recebidoAcumulado ?? 0,
                                            row.totalAcumulado
                                          )
                                        )
                                  }`}
                                >
                                  {renderPendingValue(
                                    nfsValuesPending || gastosValuesPending,
                                    row.nfsLoadError
                                      ? renderNfsAmountOrError(undefined, row.nfsLoadError, onRetry)
                                      : formatCurrency(
                                          calcLucroLiquido(
                                            row.recebidoAcumulado ?? 0,
                                            row.totalAcumulado
                                          )
                                        )
                                  )}
                                </td>
                              ) : null}
                              {showTetoOrcamentarioColumn ? (
                                <td
                                  className={`${amountPercentCellClassName} ${gastoSobreTetoPercentClassName(
                                    row.tetoOrcamentario ?? 0,
                                    row.totalAcumulado
                                  )}`}
                                >
                                  {renderPendingValue(
                                    tetoValuesPending || gastosValuesPending,
                                    formatGastoSobreTetoPercent(
                                      row.tetoOrcamentario ?? 0,
                                      row.totalAcumulado
                                    )
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td
                                  className={`${amountPercentCellClassName} ${
                                    row.nfsLoadError
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : gastoFaturamentoPercentClassName(
                                          row.totalAcumulado,
                                          row.faturamentoAcumulado ?? 0
                                        )
                                  }`}
                                >
                                  {renderPendingValue(
                                    nfsValuesPending || gastosValuesPending,
                                    row.nfsLoadError
                                      ? '—'
                                      : formatGastoFaturamentoPercent(
                                          row.totalAcumulado,
                                          row.faturamentoAcumulado ?? 0
                                        )
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td
                                  className={`${amountPercentCellClassName} ${
                                    row.nfsLoadError
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : gastoRecebidoPercentClassName(
                                          row.totalAcumulado,
                                          row.recebidoAcumulado ?? 0
                                        )
                                  }`}
                                >
                                  {renderPendingValue(
                                    nfsValuesPending || gastosValuesPending,
                                    row.nfsLoadError
                                      ? '—'
                                      : formatGastoRecebidoPercent(
                                          row.totalAcumulado,
                                          row.recebidoAcumulado ?? 0
                                        )
                                  )}
                                </td>
                              ) : null}
                              {showFaturamentoColumn ? (
                                <td
                                  className={`${amountCurrencyCellClassName} text-indigo-600 dark:text-indigo-400`}
                                  onClick={(event) => event.stopPropagation()}
                                  onKeyDown={(event) => event.stopPropagation()}
                                  title="Soma da coluna Conta Vinculada na planilha de NF's"
                                >
                                  {renderPendingValue(
                                    nfsValuesPending,
                                    row.contaVinculadaAcumulado == null
                                      ? '—'
                                      : formatCurrency(row.contaVinculadaAcumulado)
                                  )}
                                </td>
                              ) : null}
                              {enableContractBreakdown ? <td className="px-2 py-2" /> : null}
                            </tr>
                            {enableContractBreakdown && subitensAbertos.has(row.rowKey)
                              ? (() => {
                                  const linhasDetalhe = subitensDoContrato(row.contract);
                                  const moeda = (v: number | null) => (v == null ? '—' : formatCurrency(v));
                                  const celulaPadrao = 'bg-gray-50/70 dark:bg-gray-900/40';
                                  return (
                                    <>
                                      {linhasDetalhe.map((item) => {
                                        const saldo =
                                          item.tetoOrcamentario != null && item.gastos != null
                                            ? item.tetoOrcamentario - item.gastos
                                            : null;
                                        const lucro =
                                          item.recebido != null && item.gastos != null
                                            ? item.recebido - item.gastos
                                            : null;
                                        return (
                                          <tr
                                            key={item.id}
                                            className={`${celulaPadrao} transition-colors hover:bg-gray-100/80 dark:hover:bg-gray-700/40`}
                                          >
                                            {rowSelectionUi ? <td className="px-2 py-2" /> : null}
                                            <td className={contractCellClassName}>
                                              <div className="flex items-center gap-1.5 pl-8">
                                                <span className="truncate text-gray-700 dark:text-gray-200">{item.nome}</span>
                                              </div>
                                            </td>
                                            <td className={dataCenterCellClassName}>{MESES_SUBITEM[item.mes - 1] ?? item.mes}</td>
                                            <td className={dataCenterCellClassName}>{item.ano}</td>
                                            {!hideLocalityColumn ? <td className={dataCenterCellClassName} /> : null}
                                            {showFaturamentoColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-green-600 dark:text-green-400`}>
                                                {moeda(item.faturamento)}
                                              </td>
                                            ) : null}
                                            {showFaturamentoColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-blue-600 dark:text-blue-400`}>
                                                {moeda(item.liquido)}
                                              </td>
                                            ) : null}
                                            {showFaturamentoColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-sky-600 dark:text-sky-400`}>
                                                {moeda(item.recebido)}
                                              </td>
                                            ) : null}
                                            {showTetoOrcamentarioColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-gray-700 dark:text-gray-200`}>
                                                <button
                                                  type="button"
                                                  title="Cadastrar / editar teto orçamentário"
                                                  onClick={(event) => {
                                                    event.stopPropagation();
                                                    setSubitemTetoModal({
                                                      item,
                                                      valor:
                                                        item.tetoOrcamentario == null
                                                          ? ''
                                                          : formatCurrencyInputBrFromNumber(item.tetoOrcamentario)
                                                    });
                                                  }}
                                                  className="mx-auto block rounded-md px-1.5 py-0.5 tabular-nums transition-colors hover:bg-gray-100 hover:underline dark:hover:bg-gray-700"
                                                >
                                                  {moeda(item.tetoOrcamentario)}
                                                </button>
                                              </td>
                                            ) : null}
                                            <td className={`${amountCurrencyCellClassName} text-red-600 dark:text-red-400`}>
                                              {moeda(item.gastos)}
                                            </td>
                                            {showPrevisaoBoletosColumn ? <td className={amountCurrencyCellClassName}>—</td> : null}
                                            {showPrevisaoBoletosColumn ? <td className={amountCurrencyCellClassName}>—</td> : null}
                                            {showTetoOrcamentarioColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-gray-700 dark:text-gray-200`}>
                                                {moeda(saldo)}
                                              </td>
                                            ) : null}
                                            {showFaturamentoColumn ? (
                                              <td className={`${amountCurrencyCellClassName} text-gray-700 dark:text-gray-200`}>
                                                {moeda(lucro)}
                                              </td>
                                            ) : null}
                                            {showTetoOrcamentarioColumn ? <td className={amountPercentCellClassName}>—</td> : null}
                                            {showFaturamentoColumn ? <td className={amountPercentCellClassName}>—</td> : null}
                                            {showFaturamentoColumn ? <td className={amountPercentCellClassName}>—</td> : null}
                                            {showFaturamentoColumn ? <td className={amountCurrencyCellClassName}>—</td> : null}
                                            <RowActionMenuCell
                                              isOpen={isSubitemMenuOpen(item.id)}
                                              onToggle={(e) =>
                                                toggleSubitemMenu(item.id, e.currentTarget as HTMLButtonElement)
                                              }
                                            />
                                          </tr>
                                        );
                                      })}
                                      <tr className={celulaPadrao}>
                                        <td colSpan={tableColumnCount} className="px-3 py-2">
                                          <div className="flex items-center gap-3 pl-8">
                                            <button
                                              type="button"
                                              onClick={() => abrirSubitem(row.contract)}
                                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                                            >
                                              <Plus className="h-3.5 w-3.5" aria-hidden />
                                              Adicionar
                                            </button>
                                            {linhasDetalhe.length === 0 ? (
                                              <span className="text-xs text-gray-500 dark:text-gray-400">
                                                Nenhuma linha neste período (ex.: um valor para cada prédio).
                                              </span>
                                            ) : null}
                                          </div>
                                        </td>
                                      </tr>
                                    </>
                                  );
                                })()
                              : null}
                            </React.Fragment>
                          ))}
                          <FinancialTotalsTableRow
                            title="Total"
                            contractCount={group.rows.length}
                            summary={groupSummary}
                            showNfsMetrics={showFaturamentoColumn}
                            showTetoOrcamentario={showTetoOrcamentarioColumn}
                            boletos={
                              showPrevisaoBoletosColumn
                                ? group.rows.reduce((soma, r) => soma + boletosDoContrato(r.contract), 0)
                                : undefined
                            }
                            boletosValuesPending={boletosValuesPending}
                            tableLabelColSpan={tableLabelColSpan}
                            nfsValuesPending={nfsValuesPending}
                            tetoValuesPending={tetoValuesPending}
                            gastosValuesPending={gastosValuesPending}
                            trailingCells={enableContractBreakdown ? 1 : 0}
                          />
                        </React.Fragment>
                        );
                      })}
                      {localityGroups.length > 0 ? (
                        <FinancialTotalsTableRow
                          title={
                            readOnlyPoloColumn
                              ? 'Total geral'
                              : 'Total geral — todas as localidades'
                          }
                          contractCount={visibleRowsWithFaturamento.length}
                          summary={grandSummary}
                          showNfsMetrics={showFaturamentoColumn}
                          showTetoOrcamentario={showTetoOrcamentarioColumn}
                          boletos={
                            showPrevisaoBoletosColumn
                              ? visibleRowsWithFaturamento.reduce((soma, r) => soma + boletosDoContrato(r.contract), 0)
                              : undefined
                          }
                          boletosValuesPending={boletosValuesPending}
                          tableLabelColSpan={tableLabelColSpan}
                          nfsValuesPending={nfsValuesPending}
                          tetoValuesPending={tetoValuesPending}
                          gastosValuesPending={gastosValuesPending}
                          trailingCells={enableContractBreakdown ? 1 : 0}
                          variant="grand"
                        />
                      ) : null}
                    </tbody>
                  </table>
                </div>
                {boletosSemContrato.length > 0 ? (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100">
                    <p className="font-medium">
                      {boletosSemContrato.reduce((n, b) => n + b.quantidade, 0)} boleto(s) em aberto (
                      {formatCurrency(boletosSemContrato.reduce((soma, b) => soma + b.valor, 0))}) com centro de custo
                      sem contrato correspondente na tabela — não entram na coluna Previsão em boletos:
                    </p>
                    <ul className="mt-1 list-inside list-disc text-xs">
                      {boletosSemContrato.slice(0, 8).map((b) => (
                        <li key={b.nome}>
                          {b.nome}: {b.quantidade} boleto(s), {formatCurrency(b.valor)}
                        </li>
                      ))}
                      {boletosSemContrato.length > 8 ? <li>e mais {boletosSemContrato.length - 8} centro(s) de custo</li> : null}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </>
        )}
      </CardContent>

      <Modal
        isOpen={isFiltersModalOpen}
        onClose={() => setIsFiltersModalOpen(false)}
        title="Filtro"
        size="lg"
      >
        <div className="space-y-4">
          {gastosFiltersFields}
          <div className="flex items-center justify-between gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
              Limpar filtros
            </button>
            <button
              type="button"
              onClick={() => setIsFiltersModalOpen(false)}
              className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700"
            >
              Concluir
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={naturezaModalContract != null}
        onClose={closeNaturezaModal}
        title={
          naturezaModalContract
            ? `Naturezas — ${naturezaModalContract.contract}`
            : 'Naturezas'
        }
        size="lg"
        scrollContent={false}
      >
        {naturezaModalContract ? (
          !naturezaModalBodyReady ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500 dark:text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Montando naturezas…
            </div>
          ) : naturezaModalRows.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              Nenhuma natureza encontrada para este contrato no período selecionado.
            </p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto overflow-x-hidden">
              <table className="w-full divide-y divide-gray-200 dark:divide-gray-700">
                <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-800">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Natureza
                    </th>
                    <th className="min-w-[10.5rem] shrink-0 px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Valor
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-900">
                    {naturezaModalGrouped.dfcTrees.map((dfcTree) => {
                      const rootSectionKey = `dfc:root:${dfcTree.rootKey}`;

                      return (
                        <React.Fragment key={dfcTree.rootKey}>
                          <tr className="bg-gray-50 font-medium dark:bg-gray-800/50">
                            <td className="px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100">
                              <button
                                type="button"
                                onClick={() => toggleNaturezaSection(rootSectionKey)}
                                className="inline-flex w-full items-center gap-1.5 text-left hover:opacity-80"
                                aria-expanded={!collapsedNaturezaSections.has(rootSectionKey)}
                              >
                                {collapsedNaturezaSections.has(rootSectionKey) ? (
                                  <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
                                ) : (
                                  <ChevronUp className="h-4 w-4 shrink-0" aria-hidden />
                                )}
                                <span>{dfcTree.rootLabel}</span>
                              </button>
                            </td>
                            <td className={`px-4 py-2.5 text-right text-sm tabular-nums font-semibold whitespace-nowrap ${gastosNaturezaModalValueClassName(dfcTree.rootSubtotal)}`}>
                              {formatCurrency(dfcTree.rootSubtotal)}
                            </td>
                          </tr>
                          {!collapsedNaturezaSections.has(rootSectionKey)
                            ? dfcTree.branches.map((branch) => {
                                const branchSectionKey = `dfc:branch:${dfcTree.rootKey}:${branch.branchKey}`;
                                const isBranchCollapsed =
                                  collapsedNaturezaSections.has(branchSectionKey);

                                return (
                                  <React.Fragment key={`${dfcTree.rootKey}:${branch.branchKey}`}>
                                    <tr className="bg-gray-50 font-medium dark:bg-gray-800/50">
                                      <td
                                        className="px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100"
                                        style={{ paddingLeft: 32 }}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => toggleNaturezaSection(branchSectionKey)}
                                          className="inline-flex w-full items-center gap-1.5 text-left hover:opacity-80"
                                          aria-expanded={!isBranchCollapsed}
                                        >
                                          {isBranchCollapsed ? (
                                            <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
                                          ) : (
                                            <ChevronUp className="h-4 w-4 shrink-0" aria-hidden />
                                          )}
                                          <span>{branch.label}</span>
                                        </button>
                                      </td>
                                      <td className={`px-4 py-2.5 text-right text-sm tabular-nums font-semibold whitespace-nowrap ${gastosNaturezaModalValueClassName(branch.subtotal)}`}>
                                        {formatCurrency(branch.subtotal)}
                                      </td>
                                    </tr>
                                    {areDfcBranchLeafGroupsVisible(dfcTree.rootKey, branch.branchKey)
                                      ? branch.leafGroups.map((group) => {
                                          const leafKey = `dfc:leaf:${group.leafBlockId}`;
                                          const isLeafCollapsed =
                                            collapsedNaturezaSections.has(leafKey);

                                          return (
                                            <React.Fragment key={group.leafBlockId}>
                                              <tr className="bg-gray-100 font-semibold dark:bg-gray-800/80">
                                                <td
                                                  className="px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100"
                                                  style={{ paddingLeft: 48 }}
                                                >
                                                  <button
                                                    type="button"
                                                    onClick={() => toggleNaturezaSection(leafKey)}
                                                    className="inline-flex w-full items-center gap-1.5 text-left hover:opacity-80"
                                                    aria-expanded={!isLeafCollapsed}
                                                  >
                                                    {isLeafCollapsed ? (
                                                      <ChevronDown
                                                        className="h-4 w-4 shrink-0"
                                                        aria-hidden
                                                      />
                                                    ) : (
                                                      <ChevronUp
                                                        className="h-4 w-4 shrink-0"
                                                        aria-hidden
                                                      />
                                                    )}
                                                    <span>{group.leafLabel}</span>
                                                  </button>
                                                </td>
                                                <td className={`px-4 py-2.5 text-right text-sm tabular-nums font-semibold whitespace-nowrap ${gastosNaturezaModalValueClassName(group.subtotal)}`}>
                                                  {formatCurrency(group.subtotal)}
                                                </td>
                                              </tr>
                                              {areDfcLeafRowsVisible(
                                                dfcTree.rootKey,
                                                branch.branchKey,
                                                group.leafBlockId
                                              )
                                                ? group.rows.map((row) => renderNaturezaModalRow(row, 64))
                                                : null}
                                            </React.Fragment>
                                          );
                                        })
                                      : null}
                                  </React.Fragment>
                                );
                              })
                            : null}
                        </React.Fragment>
                      );
                    })}
                    {naturezaModalGrouped.ungrouped.length > 0 ? (
                      <>
                        <tr className="bg-gray-50 font-semibold dark:bg-gray-800/60">
                          <td className="px-4 py-2.5 text-sm text-gray-900 dark:text-gray-100">
                            <button
                              type="button"
                              onClick={() => toggleNaturezaSection('dfc:ungrouped')}
                              className="inline-flex w-full items-center gap-1.5 text-left hover:opacity-80"
                              aria-expanded={!collapsedNaturezaSections.has('dfc:ungrouped')}
                            >
                              {collapsedNaturezaSections.has('dfc:ungrouped') ? (
                                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
                              ) : (
                                <ChevronUp className="h-4 w-4 shrink-0" aria-hidden />
                              )}
                              <span>Outras naturezas</span>
                            </button>
                          </td>
                          <td className={`px-4 py-2.5 text-right text-sm tabular-nums font-semibold whitespace-nowrap ${gastosNaturezaModalValueClassName(
                            naturezaModalGrouped.ungrouped.reduce((sum, row) => sum + row.total, 0)
                          )}`}>
                            {formatCurrency(
                              naturezaModalGrouped.ungrouped.reduce((sum, row) => sum + row.total, 0)
                            )}
                          </td>
                        </tr>
                        {!collapsedNaturezaSections.has('dfc:ungrouped')
                          ? naturezaModalGrouped.ungrouped.map((row) => renderNaturezaModalRow(row, 32))
                          : null}
                      </>
                    ) : null}
                  </tbody>
                  <tfoot>
                    {hasNaturezaModalResidual ? (
                      <tr className="border-t border-gray-200 dark:border-gray-700">
                        <td className="px-4 py-2.5 text-sm text-gray-600 dark:text-gray-400">
                          Outros (planilha / fora do breakdown por natureza)
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right text-sm tabular-nums whitespace-nowrap ${gastosNaturezaModalValueClassName(naturezaModalResidual)}`}
                        >
                          {formatCurrency(naturezaModalResidual)}
                        </td>
                      </tr>
                    ) : null}
                    <tr className="border-t border-gray-200 bg-gray-50 font-semibold dark:border-gray-700 dark:bg-gray-800/80">
                      <td className="px-4 py-3 text-sm text-gray-900 dark:text-gray-100">Total</td>
                      <td className={`px-4 py-3 text-right text-sm tabular-nums whitespace-nowrap ${gastosNaturezaModalValueClassName(naturezaModalTableTotal)}`}>
                        {formatCurrency(naturezaModalTableTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
          )
        ) : null}
      </Modal>

      <Modal
        isOpen={selectedNaturezaSolicitacao != null}
        onClose={() => setSelectedNaturezaSolicitacao(null)}
        title="Detalhe da solicitação"
        size="lg"
      >
        {selectedNaturezaSolicitacao ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {resolveGastosNaturezaSolicitacaoTitulo(selectedNaturezaSolicitacao)}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {formatGastosNaturezaSolicitacaoDataLabel(
                  selectedNaturezaSolicitacao,
                  formatGastosNaturezaDate
                )}{' '}
                · {selectedNaturezaSolicitacao.natureza}
              </p>
            </div>
            <p
              className={`text-lg font-semibold tabular-nums ${gastosNaturezaModalValueClassName(
                gastosNaturezaTotalContribution(
                  selectedNaturezaSolicitacao.natureza,
                  selectedNaturezaSolicitacao.valor
                )
              )}`}
            >
              {formatCurrency(
                gastosNaturezaTotalContribution(
                  selectedNaturezaSolicitacao.natureza,
                  selectedNaturezaSolicitacao.valor
                )
              )}
            </p>
            {selectedNaturezaSolicitacao.lancamentosAgrupados &&
            selectedNaturezaSolicitacao.lancamentosAgrupados.length > 1 ? (
              <div className="rounded-lg border border-gray-200 dark:border-gray-700">
                <p className="border-b border-gray-200 px-4 py-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  Lançamentos que compõem o total
                </p>
                <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                  {selectedNaturezaSolicitacao.lancamentosAgrupados.map((lancamento) => {
                    const signedValor = gastosNaturezaTotalContribution(
                      selectedNaturezaSolicitacao.natureza,
                      lancamento.valor
                    );
                    return (
                    <li
                      key={lancamento.linhaId}
                      className="flex items-start justify-between gap-4 px-4 py-3 text-sm"
                    >
                      <span className="text-gray-700 dark:text-gray-300">
                        {lancamento.dataISO ? formatGastosNaturezaDate(lancamento.dataISO) : '—'}
                      </span>
                      <span
                        className={`shrink-0 tabular-nums font-medium ${gastosNaturezaModalValueClassName(signedValor)}`}
                      >
                        {formatCurrency(signedValor)}
                      </span>
                    </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            <dl className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
              {Object.entries(selectedNaturezaSolicitacao.detalhes).map(([key, value]) => (
                <div
                  key={key}
                  className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4"
                >
                  <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    {key}
                  </dt>
                  <dd className="whitespace-pre-wrap break-words text-sm text-gray-900 dark:text-gray-100 sm:col-span-2">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </Modal>

      {batchPdfUi ? (
        <IndicadoresMetasSelecaoModal
          isOpen={metasSelecaoAberta}
          onClose={() => setMetasSelecaoAberta(false)}
          grupos={localityGroups.map((group) => ({
            polo: group.localityLabel,
            contratos: group.rows.map((row) => row.contract)
          }))}
          onGerar={(retirados) => {
            metasRetiradosRef.current = retirados;
            setMetasSelecaoAberta(false);
            setMetasPdfPedido(true);
          }}
        />
      ) : null}

      {enableContractFluxoModal ? (
        <ControleGeralFluxoDetalheModal
          isOpen={fluxoModalContract !== null}
          onClose={() => setFluxoModalContract(null)}
          title={fluxoModalContract ? `Contrato: ${fluxoModalContract}` : 'Detalhes do contrato'}
          contractName={fluxoModalContract}
          rows={fluxoModalDados?.gastosRows ?? []}
          recebidoMensal={fluxoModalDados?.recebidoMensal ?? []}
          faturadoMensal={fluxoModalDados?.faturadoMensal}
          totalFaturado={fluxoModalDados?.totalFaturado}
          nfsTotals={fluxoModalDados?.nfsTotals}
          rowSnapshot={fluxoModalDados?.rowSnapshot}
          titleSuffix={fluxoModalContract ?? undefined}
          loadingRecebido={!faturamentoQueryData && (loadingFaturamento || fetchingFaturamento)}
          naturezaRows={enableNaturezaBreakdown ? fluxoModalDados?.naturezaRows ?? [] : undefined}
          periodFrom={filters.periodFrom}
          periodTo={filters.periodTo}
          boletosEmAberto={fluxoModalContract ? boletosResumoDoContrato(fluxoModalContract) : undefined}
        />
      ) : null}

      {showTetoOrcamentarioColumn ? (
        <ControleGeralTetoOrcamentarioModal
          isOpen={tetoModalOpen}
          onClose={() => {
            setTetoModalOpen(false);
            setTetoModalPrefill(null);
          }}
          contractOptions={tetoContractOptions}
          entries={tetoOrcamentarioEntries}
          prefill={tetoModalPrefill}
        />
      ) : null}

      {enableContractBreakdown && subitemMenu && subitemParaMenu ? (
        <RowActionMenuPortal
          menu={subitemMenu}
          onClose={closeSubitemMenu}
          onEdit={() => abrirSubitem(subitemParaMenu.contrato, subitemParaMenu)}
          onDelete={() => {
            void removerSubitem(subitemParaMenu);
          }}
        />
      ) : null}

      {enableContractBreakdown ? (
        <Modal
          isOpen={Boolean(subitemTetoModal)}
          onClose={() => setSubitemTetoModal(null)}
          title="Teto Orçamentário"
          size="md"
        >
          {subitemTetoModal ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {subitemTetoModal.item.contrato} · {subitemTetoModal.item.nome}
              </p>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Teto orçamentário
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={subitemTetoModal.valor}
                  onChange={(e) =>
                    setSubitemTetoModal((prev) =>
                      prev ? { ...prev, valor: maskCurrencyInputBrOrEmpty(e.target.value) } : prev
                    )
                  }
                  placeholder="R$ 0,00"
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => setSubitemTetoModal(null)}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={salvandoSubitemTeto}
                  onClick={() => void salvarTetoSubitem()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {salvandoSubitemTeto ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      ) : null}

      {enableContractBreakdown ? (
        <Modal
          isOpen={Boolean(subitemModal)}
          onClose={() => setSubitemModal(null)}
          title={subitemModal?.id ? 'Editar Linha' : 'Nova Linha'}
          size="lg"
        >
          {subitemModal ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">{subitemModal.contrato}</p>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Nome *</label>
                <input
                  type="text"
                  value={subitemModal.nome}
                  onChange={(e) => setSubitemModal((prev) => (prev ? { ...prev, nome: e.target.value } : prev))}
                  placeholder="Ex.: Prédio A"
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Mês</label>
                  <StringSingleSelectDropdown
                    value={subitemModal.mes}
                    onChange={(value) => setSubitemModal((prev) => (prev ? { ...prev, mes: value || prev.mes } : prev))}
                    options={labeledToSelectOptions(
                      MESES_SUBITEM.map((label, index) => ({ value: String(index + 1), label }))
                    )}
                    placeholder="Selecione o mês"
                    allowEmpty={false}
                    disableSearch
                    matchTriggerWidth
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Ano</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={subitemModal.ano}
                    onChange={(e) =>
                      setSubitemModal((prev) => (prev ? { ...prev, ano: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) } : prev))
                    }
                    placeholder="2026"
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {CAMPOS_VALOR_SUBITEM.map((campo) => (
                  <div key={campo.key}>
                    <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      {campo.label}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={subitemModal[campo.key]}
                      onChange={(e) =>
                        setSubitemModal((prev) =>
                          prev ? { ...prev, [campo.key]: maskCurrencyInputBrOrEmpty(e.target.value) } : prev
                        )
                      }
                      placeholder="R$ 0,00"
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => setSubitemModal(null)}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={salvandoSubitem || !subitemModal.nome.trim()}
                  onClick={() => void salvarSubitem()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {salvandoSubitem ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      ) : null}

      {!readOnlyPoloColumn ? (
        <GastosLocalitiesManageModal
          isOpen={localitiesModalOpen}
          onClose={() => setLocalitiesModalOpen(false)}
          onCatalogChanged={refreshLocalitiesCatalog}
        />
      ) : null}

      {showNaturezasCatalogButton ? (
        <GastosNaturezasManageModal
          isOpen={naturezasModalOpen}
          onClose={() => setNaturezasModalOpen(false)}
          totvsNaturezas={totvsNaturezaCatalog}
          onConfigChanged={refreshNaturezasConfig}
          onTotalsShouldRefresh={onNaturezasTotalsRefresh}
        />
      ) : null}
    </Card>

    {showPrevisaoGastosMensal ? (
      <ControleGeralPrevisaoGastosMensalPanel
        isLoading={isPanelLoading || gastosValuesPending}
        isError={isError}
        errorMessage={errorMessage}
        onRetry={onRetry}
        localityGroups={localityGroups}
        year={
          getSingleCalendarMonthFromPeriod(filters.periodFrom, filters.periodTo)?.year ??
          new Date().getFullYear()
        }
        month={
          getSingleCalendarMonthFromPeriod(filters.periodFrom, filters.periodTo)?.month ??
          new Date().getMonth() + 1
        }
      />
    ) : null}
    </>
  );
}
