'use client';

import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  FileText,
  History,
  FileSpreadsheet,
  Download,
  Plus,
  Receipt,
  X,
  Edit2,
  ClipboardList,
  FileDown,
  BarChart3,
  Trash2,
  CheckCircle2,
  CalendarDays,
  CalendarRange,
  Calculator,
  Wrench,
  Fuel,
  Loader2,
  Eye,
  ChevronDown,
  Search,
  Filter,
  MoreVertical,
  Upload,
  ImagePlus,
  Wallet,
  AlertTriangle,
  TrendingDown,
  ChevronLeft,
  ChevronRight,
  Scale,
  Link2,
  Ruler,
  Columns3,
  GripVertical,
} from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { Modal } from '@/components/ui/Modal';
import { ContratoObrasTab } from './ContratoObrasTab';
import { ContratoMedicaoTab } from './ContratoMedicaoTab';
import { ContratoAbasNav } from './ContratoAbasNav';
import { ContratoEmpreiteirosTab } from './ContratoEmpreiteirosTab';
import { ContratoEmpenhosTab } from './ContratoEmpenhosTab';
import { ContratoAcompanhamentoListPage } from '@/components/contract/ContratoAcompanhamentoListPage';
import type { ContratoVisaoGeral } from '@/components/contract/ContratoResumoVisaoGeral';
import { ContratoResumoModulos } from '@/components/contract/ContratoResumoModulos';
import { REUNIOES_CONFIG, RELATORIO_MENSAL_CONFIG } from '@/components/contract/contratoReunioesConfigs';
import { useModalCloseConfirm } from '@/hooks/useModalCloseConfirm';
import { Button } from '@/components/ui/Button';
import { DatePickerField } from '@/components/ui/DatePickerField';
import {
  formatMedicao,
  MEDICAO_VAZIA,
  medicaoDoFaturamento,
  medicaoParaApi,
  MedicaoFields,
  validarMedicao,
  type MedicaoValue,
} from '@/components/contract/MedicaoFields';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ContractDetailSkeleton } from '@/components/contract/ContractDetailSkeleton';
import { TableCheckbox } from '@/components/ui/Checkbox';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { AxiosError } from 'axios';
import api from '@/lib/api';
import {
  filterNaturezaRowsForPaidModalDisplay,
  isNaturezaIncludedInContractPaidTotal,
  normalizeNaturezaLabel
} from '@/lib/contractPaidNaturezaExclusions';
import { PleitoFormModal } from '@/components/pleito/PleitoFormModal';
import { ContractCronogramaMensalPanel } from '@/components/contract/ContractCronogramaMensalPanel';
import { FluigSolicitacoesPage, G5_RELATORIO_DATASET_ID } from '@/components/fluig/FluigSolicitacoesPage';
import { ContractHistoricoPleitosPanel } from '@/components/contract/ContractHistoricoPleitosPanel';
import { ContratoControleGeralFluxoChart } from '@/components/contract/ContratoControleGeralFluxoChart';
import { ContractOsDetailModal } from '@/components/contract/ContractOsDetailModal';
import { MedicaoOrcamentoModal } from '@/components/contract/OsMedicaoPreencher';
import { ContractOsPleitoListPanel } from '@/components/contract/ContractOsPleitoListPanel';
import { OsPleitoBillingImportModal } from '@/components/contract/OsPleitoBillingImportModal';
import { BillingOnlyImportModal } from '@/components/contract/BillingOnlyImportModal';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses, rowActionMenuButtonClass } from '@/components/ui/RowActionMenu';
import { listTableRowClasses } from '@/components/ui/listTableUi';
import { nomeOrcamentoBreadcrumb } from '@/lib/orcamentoNome';
import { buscarNumeracaoOrcamentos, chaveNumeroOrcamento } from '@/lib/orcamentoNumeracao';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  getCadastroListRange,
} from '@/components/ui/CadastroListSummary';
import { ListPagination } from '@/components/ui/ListPagination';
import { ROW_ACTION_MENU_WIDTH_PX, type RowActionMenuState, useRowActionMenu } from '@/hooks/useRowActionMenu';
import { computeRowActionMenuPosition } from '@/lib/computeRowActionMenuPosition';
import {
  isBudgetStatusInValorOrcadoSum,
  type PleitoFormData
} from '@/lib/pleitoForm';
import { useContractTableColumnCustomizer } from '@/components/useContractTableColumnCustomizer';
import { usePermissions } from '@/hooks/usePermissions';
import { useMensalReportPendingCount } from '@/hooks/useMensalReportPendingCount';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import {
  formatOsSePasta,
  formatOsSePastaOrDash,
  stripOsSePrefix,
  folderForDivSe,
  enrichDivSeOptionsWithPleitos,
  compareOsSeNatural,
  osSeSearchRank,
  type DivSeOptionRow
} from '@/lib/formatOsSePasta';
import { loadPdfBrandingLogoDataUrl } from '@/lib/loadPdfBrandingLogo';
import { isUnbRelatedLabel } from '@/lib/unbBranding';
import { exportHistoricoOsPdf, exportPleitosOsToXlsx, getOsOrcamentoTotal, getOsFaturamentoAcumulado, getOsPleiteadoPct, getOsRestanteFaturar, getOsRestantePleitear, getOsStatus, getOsStatusFaturamento, isOsConcluida, isOsPleiteada100, osStatusBadgeClass, sumOsPleiteadoTotal, type BillingForOsCheck, type PleitoOsExportRow } from '@/lib/pleitoOsExport';
import { exportContractBillingsToXlsx } from '@/lib/contractBillingExport';
import { productionWeekDate, formatProductionWeekRange } from '@/lib/contractWeeklyProduction';
import { CONTRACT_PAGE_ACCENTS } from '@/lib/contractPageSurface';
import {
  billingAndamentoBadgeClass,
  buildDisplayIdMap,
  formatDisplayId,
  getOsLinkedPleitos,
  isGeneratedPleito,
} from '@/lib/contractHistoricoPleitos';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import {
  formatAjusteValorInput,
  maskAjusteValorInput,
  parseAjusteValorInput
} from '@/lib/extratoCaixaAjuste';
import { formatDateTimeBr } from '@/lib/dateTimeBr';
import {
  aggregateGastosNaturezaMonthlyTotals,
  aggregateGastosNaturezaYearlyTotals,
  filterGastosNaturezaDetailRowsForSystemContract,
  gastosMonthPeriodBounds,
  gastosYearPeriodBounds
} from '@/app/ponto/contratos/controle-geral/controleGeralGastosFluxo';
import type { QueryGastosDetailRow, QueryGastosNaturezaDetailRow } from '@/app/ponto/contratos/controle-geral/buildQueryGastosRows';
import { aggregateGastosNaturezaRows } from '@/app/ponto/contratos/controle-geral/buildQueryGastosRows';
import { useGastosOperacionaisTotvsQuery } from '@/app/ponto/contratos/controle-geral/useGastosOperacionaisTotvsQuery';
import { normalizeGastosOperacionaisContractName } from '@/app/ponto/contratos/controle-geral/gastosOperacionaisContractOrder';
import {
  buildTetoOrcamentarioLookup,
  resolveMonthlyTetoOrcamentarioForLabels,
  resolveYearlyTetoOrcamentarioForLabels,
  tetoLabelsForSystemContract,
  type ControleGeralTetoOrcamentarioEntry
} from '@/app/ponto/contratos/controle-geral/tetoOrcamentario';
import { pathToModuleKey } from '@sistema-ponto/permission-modules';
import { ContractGastosResumoModal } from '@/components/contract/ContractGastosResumoModal';
import {
  ContratoPeriodoFilterControl,
  createDefaultContratoPeriod,
  deriveMonthYearFromPeriod,
  formatContratoPeriodRangeLabel,
} from '@/components/contract/ContratoPeriodoFilterControl';
import {
  ContratoFaturamentoCharts,
  type ContratoResumoKpi,
  type ContratoFaturamentoInsight,
  type ContratoResumoPeriodoFatPendente,
  type ContratoResumoMetaVsReal,
  type ContratoResumoProdFat,
  type ContratoResumoGastoTeto,
  type ContratoResumoAlerta,
  type ContratoResumoPessoa,
  type ContratoResumoAbastecimento,
} from '@/components/contract/ContratoFaturamentoCharts';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';

interface ContractBilling {
  id: string;
  contractId: string;
  pleitoId?: string | null;
  issueDate: string;
  invoiceNumber: string;
  serviceOrder: string;
  grossValue: number;
  netValue: number;
  /** Medição faturada (código e período). */
  measurementCode?: string | null;
  measurementStart?: string | null;
  measurementEnd?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

interface ContractPleito {
  id: string;
  divSe: string | null;
  /** Número sequencial da OS (coluna ID). */
  displayNumber?: number | null;
  creationMonth: string | null;
  creationYear: number | null;
  startDate: string | null;
  endDate: string | null;
  budgetStatus: string | null;
  folderNumber: string | null;
  serviceDescription: string;
  executionStatus: string | null;
  budget: string | null;
  billingStatus: string | null;
  invoiceNumber?: string | null;
  lot: string | null;
  location: string | null;
  unit: string | null;
  engineer: string | null;
  supervisor: string | null;
  budgetAmount1: number | null;
  budgetAmount2: number | null;
  budgetAmount3: number | null;
  budgetAmount4: number | null;
  /** Complemento (+) ou glosa (−) somado ao orçamento da OS. */
  budgetComplement?: number | null;
  reportsBilling: string | null;
  pv: string | null;
  ipi: string | null;
  billingRequest?: number | null;
  accumulatedBilled?: number | null;
  linkedOrcamentoId?: string | null;
  createdAt?: string;
}

interface Contract {
  id: string;
  name: string;
  number: string;
  startDate: string;
  endDate: string;
  costCenterId: string;
  costCenter?: { id: string; code: string; name: string };
  valuePlusAddenda: number;
  allowBillingImportWithoutOsPleito?: boolean;
  /** Cor do contrato (#RRGGBB), definida no cadastro. */
  defaultTituloFundo?: string | null;
}

interface ContractAnnualValueRow {
  id: string;
  contractId: string;
  year: number;
  value: number;
  budgetAdjustmentDelta?: number | null;
  budgetAdjustmentEffectiveDate?: string | null;
  computedBaseAnnual?: number | null;
}

interface ContractAddendumRow {
  id: string;
  contractId: string;
  effectiveDate: string;
  amount: number;
  note?: string | null;
  addendumNumber?: string | null;
  createdAt?: string;
}

interface ContractWeeklyProduction {
  id: string;
  contractId: string;
  fillingDate: string;
  divSe: string;
  weeklyProductionValue: number;
  responsiblePerson: string;
  createdAt?: string;
}

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const LIST_DISPLAY_LIMIT = 50;
const LIST_SEARCH_INPUT_CLASS =
  'h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

const OS_TOOLBAR_BTN_ICON = 'h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400';

const OS_TOOLBAR_BTN =
  'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

const OS_TOOLBAR_BTN_DANGER =
  'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-red-400 dark:hover:bg-red-950/25';

const OS_TOOLBAR_BTN_PRIMARY =
  'inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';

/** Colunas da lista de OS que a pessoa pode mostrar/esconder (as demais são fixas). */
const OS_COLUNAS_OPCOES: { id: string; label: string }[] = [
  { id: 'id', label: 'ID' },
  { id: 'os', label: 'OS' },
  { id: 'pasta', label: 'Pasta' },
  { id: 'descricao', label: 'Descrição' },
  { id: 'local', label: 'Local / Unidade' },
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'complemento', label: 'Complemento/Glosa' },
  { id: 'pct', label: '% Pleiteado' },
  { id: 'valorPleiteado', label: 'Valor pleiteado' },
  { id: 'restantePleitear', label: 'Restante a pleitear' },
  { id: 'statusPleito', label: 'Status Pleito' },
  { id: 'statusFat', label: 'Status Faturamento' },
  { id: 'total', label: 'Total' },
  { id: 'restanteFaturar', label: 'Restante a faturar' },
  { id: 'obra', label: 'Obra' },
  { id: 'lote', label: 'Lote' },
  { id: 'engenheiro', label: 'Engenheiro' },
  { id: 'encarregado', label: 'Encarregado' },
  { id: 'dataInicio', label: 'Data início' },
  { id: 'dataTermino', label: 'Data término' },
  { id: 'statusOrcamento', label: 'Status orçamento' },
  { id: 'statusExecucao', label: 'Status execução' },
  { id: 'acumuladoFaturado', label: 'Acumulado faturado' },
  { id: 'pctFaturado', label: '% Faturado' },
];
const OS_COLUNAS_PADRAO: Record<string, boolean> = {
  id: true,
  os: true,
  pasta: true,
  descricao: true,
  obra: false,
  lote: false,
  engenheiro: false,
  encarregado: false,
  dataInicio: false,
  dataTermino: false,
  statusOrcamento: false,
  statusExecucao: false,
  acumuladoFaturado: false,
  pctFaturado: false,
  local: true,
  orcamento: false,
  complemento: false,
  pct: false,
  valorPleiteado: false,
  restantePleitear: false,
  statusPleito: true,
  statusFat: true,
  total: true,
  restanteFaturar: true,
};
const OS_COLUNAS_STORAGE_KEY = 'contrato-os-colunas-v2';

const OS_TOOLBAR_BTN_ICON_ONLY =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

function ContractSurfaceCard({
  className,
  accent: _accent,
  children,
  ...rest
}: React.ComponentProps<typeof Card> & { accent?: string }) {
  return (
    <Card className={className} {...rest}>
      {children}
    </Card>
  );
}

function pleitoMatchesSearchTerm(p: ContractPleito, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  const haystack = [
    p.divSe,
    p.serviceDescription,
    p.folderNumber,
    p.budgetStatus,
    p.executionStatus,
    p.lot,
    p.location,
    p.unit,
    p.engineer,
    p.supervisor,
    p.billingStatus,
    p.creationMonth,
    p.creationYear != null ? String(p.creationYear) : '',
    p.budget,
    p.pv,
    p.ipi,
    p.reportsBilling,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(t);
}

function productionWeekFromFilling(fillingDate: string | Date | null | undefined): Date | null {
  const d = parseDateSafe(fillingDate);
  if (!d) return null;
  return productionWeekDate(d);
}

function formatProductionWeekDate(fillingDate: string | Date | null | undefined): string {
  const start = parseDateSafe(fillingDate);
  if (!start) return '-';
  return formatProductionWeekRange(start);
}

function productionMatchesSearchTerm(p: ContractWeeklyProduction, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  const haystack = [
    p.divSe,
    p.responsiblePerson,
    p.fillingDate,
    formatProductionWeekDate(p.fillingDate),
    formatCurrencyInput(p.weeklyProductionValue),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(t);
}

function billingMatchesSearchTerm(b: ContractBilling, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return true;
  const haystack = [
    b.invoiceNumber,
    b.serviceOrder,
    b.issueDate,
    formatCurrencyInput(b.grossValue),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(t);
}

const PLEITO_HISTORY_MARKER = '__PLEITO_HISTORICO__';

type RmPaidLineRow = { valor: number; natureza: string; dataISO: string | null };
type RmNaturezaAggRow = { natureza: string; total: number; count: number };
type RmLinhaComCompetencia = RmPaidLineRow & { competencia?: string };

function aggregateGastosNaturezaFromLines(lines: RmPaidLineRow[]): RmNaturezaAggRow[] {
  const map = new Map<string, RmNaturezaAggRow>();
  for (const line of lines) {
    if (!isNaturezaIncludedInContractPaidTotal(line.natureza)) continue;
    const key = normalizeNaturezaLabel(line.natureza);
    const prev = map.get(key);
    const valor = Number(line.valor) || 0;
    if (prev) {
      prev.total += valor;
      prev.count += 1;
    } else {
      map.set(key, { natureza: line.natureza, total: valor, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

function buildGastosLinesMapFromLines(
  lines: RmPaidLineRow[],
  competencia?: string
): Map<string, RmLinhaComCompetencia[]> {
  const map = new Map<string, RmLinhaComCompetencia[]>();
  for (const line of lines) {
    if (!isNaturezaIncludedInContractPaidTotal(line.natureza)) continue;
    const key = normalizeNaturezaLabel(line.natureza);
    const list = map.get(key) ?? [];
    list.push({ ...line, competencia });
    map.set(key, list);
  }
  map.forEach((arr, key) => {
    arr.sort((a, b) => {
      const ta = a.dataISO ? new Date(`${a.dataISO}T12:00:00`).getTime() : 0;
      const tb = b.dataISO ? new Date(`${b.dataISO}T12:00:00`).getTime() : 0;
      return tb - ta;
    });
    map.set(key, arr);
  });
  return map;
}

const MESES_FILTRO = [
  { value: 0, label: 'Todos os meses' },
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

const FILTER_OS_STATUS_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Todos' },
  { value: 'Pendente', label: 'Pendente' },
  { value: 'Pleiteado parcial', label: 'Pleiteado parcial' },
  { value: 'Pleiteado 100%', label: 'Pleiteado 100%' },
]);

const FILTER_OS_STATUS_FATURAMENTO_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Todos' },
  { value: 'Pendente', label: 'Pendente' },
  { value: 'Faturado parcial', label: 'Faturado parcial' },
  { value: 'Faturado 100%', label: 'Faturado 100%' },
]);

/** Oculta gasto total e linha Gastos na UI; dados RM continuam sendo carregados. */
const EXIBIR_GASTOS_CONTRATO_NA_UI = false;

const TIMEZONE_BRASILIA = 'America/Sao_Paulo';

/** Apenas calendário (YYYY-MM-DD) sem hora — evita deslocar o dia. */
function parseDateOnlyLocal(dateStr: string): Date | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  return new Date(y, mo, day, 12, 0, 0, 0);
}

function parseDateSafe(dateStr: string | Date | null | undefined): Date | null {
  if (!dateStr) return null;
  if (dateStr instanceof Date) {
    if (Number.isNaN(dateStr.getTime())) return null;
    const y = dateStr.getFullYear();
    const mo = dateStr.getMonth();
    const day = dateStr.getDate();
    return new Date(y, mo, day, 12, 0, 0, 0);
  }
  const raw = String(dateStr).trim();
  const dateOnly = parseDateOnlyLocal(raw);
  if (dateOnly) return dateOnly;
  /** ISO com hora/Z desloca o dia no fuso local — vigência deve usar só o calendário YYYY-MM-DD. */
  const isoPrefix = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoPrefix) {
    return parseDateOnlyLocal(`${isoPrefix[1]}-${isoPrefix[2]}-${isoPrefix[3]}`);
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toPeriodYmd(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isDateInContratoPeriod(date: Date | null, from: string, to: string) {
  if (!from && !to) return true;
  if (!date) return false;
  const ymd = toPeriodYmd(date);
  if (from && ymd < from) return false;
  if (to && ymd > to) return false;
  return true;
}

function getCalendarPartsBrasilia(d: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIMEZONE_BRASILIA,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(d);
}

function getDateYear(dateStr: string | null | undefined): number | null {
  const d = parseDateSafe(dateStr);
  if (!d) return null;
  const y = getCalendarPartsBrasilia(d).find((p) => p.type === 'year')?.value;
  return y != null ? Number(y) : null;
}

function getDateMonth(dateStr: string | null | undefined): number | null {
  const d = parseDateSafe(dateStr);
  if (!d) return null;
  const m = getCalendarPartsBrasilia(d).find((p) => p.type === 'month')?.value;
  return m != null ? Number(m) : null;
}

function addYearsLocal(date: Date, years: number): Date {
  return new Date(date.getFullYear() + years, date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

/**
 * Quantidade de "anos de contrato": menor k ≥ 1 tal que (início + k anos) ≥ fim da vigência.
 * Ex.: 28/02/2026 a 28/02/2030 → k = 4 (aniversários: +1a, +2a, +3a, +4a atinge o fim).
 */
function countContractYearsOfVigencia(startDate: string, endDate: string): number {
  const start = parseDateSafe(startDate);
  const end = parseDateSafe(endDate);
  if (!start || !end || end.getTime() <= start.getTime()) return 0;
  let k = 0;
  while (k < 100) {
    k += 1;
    const boundary = addYearsLocal(start, k);
    if (boundary.getTime() >= end.getTime()) return k;
  }
  return 0;
}

/**
 * Indica se o mês civil (1–12) no ano calendário cruza a vigência [início, fim):
 * primeiro instante do mês < fim e último dia do mês ≥ início.
 * Assim, meses antes do início ficam em branco e o mês da data final deixa de receber meta quando o fim é o 1º dia daquele mês.
 */
function calendarMonthHasMetaMensalInVigencia(
  calendarYear: number,
  calendarMonth1to12: number,
  contractStart: Date,
  contractEnd: Date
): boolean {
  const ms = new Date(calendarYear, calendarMonth1to12 - 1, 1, 12, 0, 0, 0);
  const me = new Date(calendarYear, calendarMonth1to12, 0, 12, 0, 0, 0);
  return ms.getTime() < contractEnd.getTime() && me.getTime() >= contractStart.getTime();
}

function toYearMonthKey(y: number, m1to12: number): string {
  return `${y}-${String(m1to12).padStart(2, '0')}`;
}

/** Meses civis em [monthStart, monthEnd] que cruzam a vigência (para rateio só no ano civil). */
function countVigenciaMonthsInRange(
  calendarYear: number,
  monthStart: number,
  monthEnd: number,
  contractStart: Date,
  contractEnd: Date
): number {
  let n = 0;
  for (let m = monthStart; m <= monthEnd; m++) {
    if (calendarMonthHasMetaMensalInVigencia(calendarYear, m, contractStart, contractEnd)) {
      n += 1;
    }
  }
  return n;
}

type VigenciaMonth = { y: number; m: number; key: string };

/** Meses da vigência com meta mensal, em ordem cronológica. */
function listVigenciaMonthKeys(contractStart: Date, contractEnd: Date): VigenciaMonth[] {
  const months: VigenciaMonth[] = [];
  const cursor = new Date(contractStart.getFullYear(), contractStart.getMonth(), 1, 12, 0, 0, 0);
  const endCursor = new Date(contractEnd.getFullYear(), contractEnd.getMonth(), 1, 12, 0, 0, 0);
  while (cursor.getTime() <= endCursor.getTime()) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth() + 1;
    if (calendarMonthHasMetaMensalInVigencia(y, m, contractStart, contractEnd)) {
      months.push({ y, m, key: toYearMonthKey(y, m) });
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function parseContractAddendaForMeta(rows: ContractAddendumRow[]): Array<{ effectiveDate: Date; amount: number }> {
  const out: Array<{ effectiveDate: Date; amount: number }> = [];
  for (const a of rows) {
    const d = parseDateSafe(a.effectiveDate);
    if (!d) continue;
    out.push({ effectiveDate: d, amount: Number(a.amount) || 0 });
  }
  return out;
}

type AnnualBudgetAdjustmentRow = { year: number; effectiveDate: Date; amount: number };

function parseAnnualBudgetAdjustments(rows: ContractAnnualValueRow[] | undefined): AnnualBudgetAdjustmentRow[] {
  if (!rows?.length) return [];
  const out: AnnualBudgetAdjustmentRow[] = [];
  for (const r of rows) {
    if (r.budgetAdjustmentDelta == null || !r.budgetAdjustmentEffectiveDate) continue;
    const eff = parseDateSafe(r.budgetAdjustmentEffectiveDate);
    if (!eff) continue;
    const amount = Number(r.budgetAdjustmentDelta);
    if (!Number.isFinite(amount) || Math.abs(amount) < 1e-9) continue;
    out.push({ year: r.year, effectiveDate: eff, amount });
  }
  out.sort((a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime());
  return out;
}

/**
 * Mês civil (1–12) em que o ajuste do valor anual passa a valer na linha.
 * `null` quando a data efetiva é posterior ao ano da linha (linha ignorada).
 */
function annualAdjustmentEffectiveCivilMonth(civilYear: number, effectiveDate: Date): number | null {
  const effY = effectiveDate.getFullYear();
  const effM = effectiveDate.getMonth() + 1;
  if (effY > civilYear) return null;
  if (effY === civilYear) return effM;
  return 1;
}

/** Soma das metas contratuais (sem ajuste anual) nos meses civis [monthStart, monthEnd] em vigência. */
function sumGlobalMetaAllocatedInMonthRange(
  globalMap: Map<string, number>,
  civilYear: number,
  monthStart: number,
  monthEnd: number,
  contractStart: Date,
  contractEnd: Date
): number {
  let sum = 0;
  for (let m = monthStart; m <= monthEnd; m++) {
    if (!calendarMonthHasMetaMensalInVigencia(civilYear, m, contractStart, contractEnd)) continue;
    sum += globalMap.get(toYearMonthKey(civilYear, m)) ?? 0;
  }
  return sum;
}

/**
 * Monta a meta mensal por mês da vigência.
 * Regra: no início a meta é saldo ÷ meses restantes; quando chega um aditivo em um mês,
 * soma/subtrai no saldo e recalcula para aquele mês em diante até o fim da vigência.
 */
function buildContractMetaSchedule(
  contractStart: Date,
  contractEnd: Date,
  initialTotal: number,
  addenda: Array<{ effectiveDate: Date; amount: number }>
): Map<string, number> {
  const months = listVigenciaMonthKeys(contractStart, contractEnd);
  const schedule = new Map<string, number>();
  if (!months.length) return schedule;

  const addSumByMonth = new Map<string, number>();
  for (const a of addenda) {
    const y = a.effectiveDate.getFullYear();
    const m = a.effectiveDate.getMonth() + 1;
    const k = toYearMonthKey(y, m);
    addSumByMonth.set(k, (addSumByMonth.get(k) || 0) + a.amount);
  }

  let remaining = initialTotal;
  const firstKey = months[0].key;
  addSumByMonth.forEach((v, k) => {
    if (k < firstKey) remaining += v;
  });

  let i = 0;
  while (i < months.length) {
    const curKey = months[i].key;
    remaining += addSumByMonth.get(curKey) || 0;

    let j = i + 1;
    while (j < months.length) {
      if ((addSumByMonth.get(months[j].key) || 0) !== 0) break;
      j += 1;
    }
    // Meta recalculada pelo saldo dividido por TODOS os meses restantes até o fim da vigência.
    // Ela permanece fixa até aparecer um novo aditivo (quando recalcula novamente).
    const remainingMonthsToEnd = months.length - i;
    const meta = remainingMonthsToEnd > 0 ? remaining / remainingMonthsToEnd : 0;
    for (let k = i; k < j; k++) {
      schedule.set(months[k].key, meta);
      remaining -= meta;
    }
    i = j;
  }
  return schedule;
}

function formatDate(dateStr: string) {
  const d = parseDateSafe(dateStr);
  if (!d) return '-';
  return d.toLocaleDateString('pt-BR', { timeZone: TIMEZONE_BRASILIA });
}

function toInputDate(dateStr: string | Date): string {
  if (typeof dateStr === 'string') {
    const t = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
      return t;
    }
  }
  const d = parseDateSafe(dateStr) || new Date();
  const parts = getCalendarPartsBrasilia(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (y && m && day) {
    return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function signedGastosValueClassName(value: number): string {
  if (value > 0) return 'text-green-600 dark:text-green-400';
  if (value < 0) return 'text-red-600 dark:text-red-400';
  return 'text-violet-800 dark:text-violet-300';
}

/** Anos civis com pelo menos um mês de vigência (alinhado à tabela Acumulado Anual). */
function buildContractAvailableYears(startDate: string, endDate: string): number[] {
  const start = parseDateSafe(startDate);
  const end = parseDateSafe(endDate);
  const years = new Set<number>();

  if (start && end) {
    for (const { y } of listVigenciaMonthKeys(start, end)) {
      years.add(y);
    }
  }

  const yStart = getDateYear(startDate);
  const yEnd = getDateYear(endDate);
  if (yStart != null && yEnd != null) {
    for (let y = Math.min(yStart, yEnd); y <= Math.max(yStart, yEnd); y++) {
      years.add(y);
    }
  }

  if (years.size === 0) {
    years.add(yStart ?? yEnd ?? new Date().getFullYear());
  }

  return Array.from(years).sort((a, b) => a - b);
}

function getValorAnualBaseDoAno(
  valuePlusAddenda: number,
  startDate: string,
  endDate: string,
  year: number
): number | null {
  const start = parseDateSafe(startDate);
  const end = parseDateSafe(endDate);
  if (!start || !end || end.getTime() <= start.getTime()) return null;
  const months = listVigenciaMonthKeys(start, end);
  if (!months.length) return null;
  const monthsInYear = months.filter((m) => m.y === year).length;
  if (monthsInYear <= 0) return 0;
  return (valuePlusAddenda / months.length) * monthsInYear;
}

function parseCurrencyInput(value: string): number {
  if (!value || typeof value !== 'string') return 0;
  const cleaned = value.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

/** Fator fixo das NFs do contrato UNB: líquido = bruto × 86,65%. */
const BILLING_NET_FROM_GROSS_RATE = 0.8665;

function formatBillingCurrencyFromDigits(digits: string): string {
  return digits
    ? (Number(digits) / 100).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })
    : '';
}

/** Sugere o líquido a partir do bruto; o usuário ainda pode corrigir na mão. */
function calcBillingNetFromGrossFormatted(grossFormatted: string): string {
  if (!grossFormatted.trim()) return '';
  const gross = parseCurrencyInput(grossFormatted);
  if (!(gross > 0)) return '';
  const net = Math.round(gross * BILLING_NET_FROM_GROSS_RATE * 100) / 100;
  return net.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function OsFaturamentoModeRadio({
  checked,
  onChange,
  title,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  description: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <label
      className={`group flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 transition-colors dark:border-gray-600 dark:bg-gray-800 ${
        disabled
          ? 'cursor-not-allowed opacity-60'
          : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/60'
      }`}
    >
      <div className="relative shrink-0 pt-0.5">
        <input
          type="radio"
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          className="sr-only"
        />
        <div
          className={`flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all duration-200 ${
            checked
              ? 'border-red-600 dark:border-red-500'
              : 'border-gray-300 bg-white group-hover:border-red-400 dark:border-gray-600 dark:bg-gray-800 dark:group-hover:border-red-400'
          }`}
        >
          {checked ? <div className="h-2.5 w-2.5 rounded-full bg-red-600 dark:bg-red-500" /> : null}
        </div>
      </div>
      <div>
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{description}</p>
      </div>
    </label>
  );
}

function isNetValueMissing(b: ContractBilling): boolean {
  const net = Number(b.netValue || 0);
  if (net === 0) return true;
  const gross = Number(b.grossValue || 0);
  if (net !== gross) return false;
  if (!b.createdAt || !b.updatedAt) return true;
  return new Date(b.updatedAt).getTime() === new Date(b.createdAt).getTime();
}

function getPleitoBillableTotal(p: ContractPleito): number {
  const br = p.billingRequest != null ? Number(p.billingRequest) : 0;
  if (Number.isFinite(br) && br > 0) return br;
  return getOsOrcamentoTotal(p);
}

function getPleitoBilledAmount(p: ContractPleito, billings: ContractBilling[]): number {
  const linked = billings
    .filter((b) => b.pleitoId === p.id)
    .reduce((sum, b) => sum + Number(b.grossValue || 0), 0);
  if (linked > 0) return linked;
  const accumulated = p.accumulatedBilled != null ? Number(p.accumulatedBilled) : 0;
  if (accumulated > 0) return accumulated;
  const os = (p.divSe || '').trim();
  if (!os) return 0;
  return billings
    .filter((b) => !b.pleitoId && (b.serviceOrder || '').trim() === os)
    .reduce((sum, b) => sum + Number(b.grossValue || 0), 0);
}

function getPleitoRemainingBalance(p: ContractPleito, billings: ContractBilling[]): number {
  const total = getPleitoBillableTotal(p);
  if (total <= 0) return 0;
  return Math.max(0, total - getPleitoBilledAmount(p, billings));
}

function isPleitoAptoParaFaturamento(p: ContractPleito, billings: ContractBilling[]): boolean {
  const total = getPleitoBillableTotal(p);
  if (total <= 0) return false;
  return getPleitoRemainingBalance(p, billings) > 0.01;
}

function formatPleitoBillingOptionLabel(p: ContractPleito, billings: ContractBilling[]): string {
  const saldo = getPleitoRemainingBalance(p, billings);
  const desc = (p.serviceDescription || '').trim();
  const shortDesc = desc.length > 40 ? `${desc.slice(0, 40)}…` : desc;
  const pasta = p.folderNumber ? ` · Pasta ${p.folderNumber}` : '';
  return `${formatOsSePasta(p.divSe || '-', p.folderNumber)}${pasta}${shortDesc ? ` — ${shortDesc}` : ''} (saldo ${formatCurrency(saldo)})`;
}

function parseBudgetToNumberSafe(v: string | null | undefined): number {
  if (!v) return 0;
  const s = String(v).replace(/[R$\s]/g, '').trim();
  if (!s) return 0;
  if (s.includes(',')) {
    const cleaned = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function divSeOptionsToSelectOptions(options: DivSeOptionRow[]) {
  return labeledToSelectOptions(
    options.map((opt) => ({
      value: opt.divSe,
      label: formatOsSePasta(opt.divSe, opt.folderNumber),
    }))
  );
}

function formatCurrencyInput(value: number): string {
  if (value === 0) return '';
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

type PleitoGerarBuildResult =
  | { ok: true; items: { id: string; billingRequest: number }[] }
  | { ok: false; message: string };

function formatPctFromNumber(pct: number): string {
  if (pct <= 0) return '';
  return pct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getPleitoGerarValorFromDraft(
  id: string,
  pleitos: ContractPleito[],
  pctById: Record<string, string>,
  valorById: Record<string, string>
): number {
  const p = pleitos.find((x) => x.id === id);
  if (!p) return 0;
  const orcamento = p.budget ? Number(p.budget) : 0;
  const valorDirect = parseCurrencyInput(valorById[id] || '');
  if (valorDirect > 0) return valorDirect;
  const pct = parseCurrencyInput(pctById[id] || '');
  if (orcamento > 0 && pct > 0) return (orcamento * pct) / 100;
  return 0;
}

function getBatchPleitoValorSameOs(
  id: string,
  selectedIds: string[],
  pleitos: ContractPleito[],
  pctById: Record<string, string>,
  valorById: Record<string, string>
): number {
  const current = pleitos.find((x) => x.id === id);
  const osKey = (current?.divSe || '').trim().toLowerCase();
  if (!osKey) return 0;
  return selectedIds.reduce((sum, otherId) => {
    if (otherId === id) return sum;
    const p = pleitos.find((x) => x.id === otherId);
    if (!p || (p.divSe || '').trim().toLowerCase() !== osKey) return sum;
    return sum + getPleitoGerarValorFromDraft(otherId, pleitos, pctById, valorById);
  }, 0);
}

function getMaxPleitoValorForOs(
  id: string,
  pleitos: ContractPleito[],
  allPleitos: ContractPleito[],
  selectedIds: string[],
  pctById: Record<string, string>,
  valorById: Record<string, string>
): number {
  const p = pleitos.find((x) => x.id === id);
  if (!p) return 0;
  const orcamento = p.budget ? Number(p.budget) : 0;
  if (orcamento <= 0) return 0;
  const alreadyPleiteado = sumOsPleiteadoTotal(allPleitos, p.divSe);
  const batchOther = getBatchPleitoValorSameOs(id, selectedIds, pleitos, pctById, valorById);
  return Math.max(0, orcamento - alreadyPleiteado - batchOther);
}

function clampPleitoDraftToMax(valor: number, maxValor: number): number {
  if (valor <= 0 || maxValor <= 0) return 0;
  return Math.min(valor, maxValor);
}

function pleitoDraftFromValor(valor: number, orc: number, maxValor: number): { pct: string; valor: string } {
  const clamped = clampPleitoDraftToMax(valor, maxValor);
  const pct = orc > 0 && clamped > 0 ? (clamped / orc) * 100 : 0;
  return {
    pct: formatPctFromNumber(pct),
    valor: clamped > 0 ? formatCurrencyInput(clamped) : '',
  };
}

function pleitoDraftFromPct(pct: number, orc: number, maxValor: number): { pct: string; valor: string } {
  const rawValor = orc > 0 && pct > 0 ? (orc * pct) / 100 : 0;
  return pleitoDraftFromValor(rawValor, orc, maxValor);
}

/** Monta payload para gerar pleito: valor do pleito por OS (via % ou valor em R$). */
function buildPleitoGerarItems(
  ids: string[],
  pleitos: ContractPleito[],
  allPleitos: ContractPleito[],
  getValorForId: (id: string) => number
): PleitoGerarBuildResult {
  const pendingByOs = new Map<string, number>();
  const items: { id: string; billingRequest: number }[] = [];
  for (const id of ids) {
    const p = pleitos.find((x) => x.id === id);
    if (!p) {
      return { ok: false, message: `A OS ${id} não foi encontrada para cálculo do pleito.` };
    }
    const orcamento = p.budget ? Number(p.budget) : 0;
    if (orcamento <= 0) {
      return { ok: false, message: `A OS ${p.divSe || id} está sem orçamento para cálculo do pleito.` };
    }
    const valorCalculado = getValorForId(id);
    if (valorCalculado <= 0) {
      return { ok: false, message: `Informe a % ou o valor do pleito para a OS ${p.divSe || id}` };
    }
    const osKey = (p.divSe || '').trim().toLowerCase();
    const alreadyPleiteado = sumOsPleiteadoTotal(allPleitos, p.divSe);
    const batchPending = pendingByOs.get(osKey) || 0;
    if (alreadyPleiteado + batchPending + valorCalculado > orcamento + 0.01) {
      return { ok: false, message: 'valor faturado acima do permitido' };
    }
    pendingByOs.set(osKey, batchPending + valorCalculado);
    items.push({ id, billingRequest: valorCalculado });
  }
  return { ok: true, items };
}

function isPleitoHistorico(p: ContractPleito): boolean {
  const marker = (p.reportsBilling || '').trim();
  return marker === PLEITO_HISTORY_MARKER || marker.startsWith(PLEITO_HISTORY_MARKER);
}

function totvsQueryTransportErrorMessage(err: unknown): string {
  const ax = err as AxiosError<{ message?: string }>;
  if (ax?.code === 'ECONNABORTED') {
    return 'Tempo esgotado ao consultar o RM. O relatório pode demorar vários minutos — tente de novo ou verifique o backend.';
  }
  const fromBody =
    ax?.response?.data &&
    typeof ax.response.data === 'object' &&
    'message' in ax.response.data &&
    typeof (ax.response.data as { message?: string }).message === 'string'
      ? (ax.response.data as { message: string }).message
      : null;
  return fromBody || ax?.message || 'Falha de rede ou servidor ao consultar o RM.';
}

export default function ContractDetailPage() {
  const router = useRouter();
  const params = useParams();
  const queryClient = useQueryClient();
  const {
    isAdministrator,
    isElevatedUser,
    can,
    permissions,
    canAccessContract,
    canAccessContractOrcamentoTab,
    canAccessContractRelatoriosTab,
    canAccessContractReunioesTab,
    canAccessContractPleitosTab,
    canAccessContractFaturamentoTab,
    canAccessContractFluigTab,
    canAccessContractEmpreiteirosTab,
    canAccessContractObrasTab,
    canAccessContractResumoTab,
    isContractGestor,
    canAccessContractOrdemServicoTab,
    canAccessContractProducaoSemanalTab
  } = usePermissions();
  const idParam = params?.id;
  const contractId =
    typeof idParam === 'string' ? idParam : Array.isArray(idParam) ? idParam[0] ?? '' : '';
  const canAccessOrcamento = canAccessContractOrcamentoTab(contractId);
  const canAccessRelatorios = canAccessContractRelatoriosTab(contractId);
  const canAccessCronogramasModulo = isAdministrator || can(pathToModuleKey('/ponto/cronogramas'));
  const canAccessObrasModulo = canAccessContractObrasTab(contractId);
  const canAccessReunioesDeContrato = isElevatedUser || canAccessContract(contractId);
  const { pendingByContractId } = useMensalReportPendingCount(Boolean(contractId));
  const mensalReportPendingForContract = pendingByContractId.has(contractId) ? 1 : 0;
  const canAccessReunioesAba = canAccessContractReunioesTab(contractId);
  const canAccessOrdemServicoModulo = canAccessContractOrdemServicoTab(contractId);
  const canAccessProducaoSemanalModulo = canAccessContractProducaoSemanalTab(contractId);
  const canAccessPleitosModulo = canAccessContractPleitosTab(contractId);
  const canAccessFaturamentoModulo = canAccessContractFaturamentoTab(contractId);
  const canAccessFluigModulo = canAccessContractFluigTab(contractId);
  const canAccessResumoModulo = canAccessContractResumoTab(contractId);
  /** Gestor do contrato: Controle Geral e Dados. */
  const canAccessGestorTabs = isContractGestor(contractId);
  /** Aba «Empreiteiros»: coluna própria na matriz de permissões do contrato (a API confere a edição dos números do Fluig). */
  const canAccessEmpreiteirosModulo = canAccessContractEmpreiteirosTab(contractId);
  // Liberado na aba Contratos = operar no contrato (OS, produção, etc.).
  // Editar/excluir o cadastro do contrato na listagem exige Editar/Excluir na matriz Acesso.
  const hasThisContractAccess = isElevatedUser || canAccessContract(contractId);
  /** Resumo financeiro do topo (Saldo pendente, Abastecimento, Caixinha, Meta): só para o Gestor do contrato (ou admin). */
  const canSeeContratoResumoFinanceiro = canAccessGestorTabs;
  const canCreateContrato =
    isElevatedUser || permissions.canCreateContracts || hasThisContractAccess;
  const canEditContrato =
    isElevatedUser || permissions.canEditContracts || hasThisContractAccess;
  /** Excluir o cadastro do contrato — só matriz Contratos → Excluir (ou admin). */
  const canDeleteContrato = isElevatedUser || permissions.canDeleteContracts;
  /** Excluir OS na aba do contrato — quem pode criar OS também pode excluir. */
  const canDeleteOs = canCreateContrato;

  const containerRef = useRef<HTMLDivElement | null>(null);

  const currentYear = new Date().getFullYear();
  const defaultPeriod = useMemo(() => createDefaultContratoPeriod(), []);
  const [periodFrom, setPeriodFrom] = useState(defaultPeriod.from);
  const [periodTo, setPeriodTo] = useState(defaultPeriod.to);
  const derivedPeriod = useMemo(
    () => deriveMonthYearFromPeriod(periodFrom, periodTo),
    [periodFrom, periodTo]
  );
  const selectedYear = derivedPeriod.year;
  const selectedMonth = derivedPeriod.month;
  const handlePeriodChange = useCallback((from: string, to: string) => {
    setPeriodFrom(from);
    setPeriodTo(to);
  }, []);
  const [mainTab, setMainTab] = useState<
    'resumo' | 'obras' | 'controle' | 'producao' | 'os' | 'pleitos' | 'faturamento' | 'medicao' | 'empenhos' | 'empreiteiros' | 'fluig' | 'reunioes' | 'dados'
  >('resumo');
  const [showBillingModal, setShowBillingModal] = useState(false);
  const [showPleitoModal, setShowPleitoModal] = useState(false);
  const [showProductionModal, setShowProductionModal] = useState(false);
  const [billingForm, setBillingForm] = useState({
    issueDate: '',
    invoiceNumber: '',
    serviceOrder: '',
    pleitoId: '',
    grossValue: '',
    netValue: ''
  });
  /** Medição dos formulários de faturamento (cadastro, faturar OS selecionadas e edição). */
  const [billingMedicao, setBillingMedicao] = useState<MedicaoValue>(MEDICAO_VAZIA);
  const [osFaturarMedicao, setOsFaturarMedicao] = useState<MedicaoValue>(MEDICAO_VAZIA);
  const [billingEditMedicao, setBillingEditMedicao] = useState<MedicaoValue>(MEDICAO_VAZIA);
  const [selectedBilling, setSelectedBilling] = useState<ContractBilling | null>(null);
  const [editingBilling, setEditingBilling] = useState(false);
  const [filterBillingOsSe, setFilterBillingOsSe] = useState('');
  const [filterBillingInvoice, setFilterBillingInvoice] = useState('');
  const [filterBillingGross, setFilterBillingGross] = useState('');
  const [billingEditForm, setBillingEditForm] = useState({
    issueDate: '',
    invoiceNumber: '',
    serviceOrder: '',
    grossValue: '',
    netValue: ''
  });
  const [selectedPleitoId, setSelectedPleitoId] = useState<string | null>(null);
  const [pleitoToEdit, setPleitoToEdit] = useState<(PleitoFormData & { id: string }) | null>(null);
  const [vincularOrcamentoPleito, setVincularOrcamentoPleito] = useState<{ id: string; divSe: string | null } | null>(null);
  const [vincularOrcamentoId, setVincularOrcamentoId] = useState('');
  const [vincularSaving, setVincularSaving] = useState(false);
  const [filterOsStatus, setFilterOsStatus] = useState('');
  const [filterOsStatusFat, setFilterOsStatusFat] = useState('');
  const [searchTermPleitos, setSearchTermPleitos] = useState('');
  const [showPleitosFilterModal, setShowPleitosFilterModal] = useState(false);
  const [showOsExportModal, setShowOsExportModal] = useState(false);
  const [COL, setOsColunas] = useState<Record<string, boolean>>(OS_COLUNAS_PADRAO);
  const [osColOrder, setOsColOrder] = useState<string[]>(OS_COLUNAS_OPCOES.map((c) => c.id));
  const [showOsColunasMenu, setShowOsColunasMenu] = useState(false);
  const [osColunasPos, setOsColunasPos] = useState<{ top: number; right: number } | null>(null);
  const [osColDrag, setOsColDrag] = useState<string | null>(null);
  const osColunasBtnRef = useRef<HTMLButtonElement | null>(null);
  const osColunasMenuRef = useRef<HTMLDivElement | null>(null);
  const salvarOsColunas = (cols: Record<string, boolean>, order: string[]) => {
    try {
      window.localStorage.setItem(OS_COLUNAS_STORAGE_KEY, JSON.stringify({ cols, order }));
    } catch {
      /* ignora */
    }
  };
  useEffect(() => {
    try {
      const salvo = window.localStorage.getItem(OS_COLUNAS_STORAGE_KEY);
      if (!salvo) return;
      const dados = JSON.parse(salvo) as { cols?: Record<string, boolean>; order?: string[] };
      if (dados.cols) setOsColunas({ ...OS_COLUNAS_PADRAO, ...dados.cols });
      if (Array.isArray(dados.order)) {
        const validos = dados.order.filter((id) => OS_COLUNAS_OPCOES.some((c) => c.id === id));
        const faltando = OS_COLUNAS_OPCOES.map((c) => c.id).filter((id) => !validos.includes(id));
        setOsColOrder([...validos, ...faltando]);
      }
    } catch {
      /* usa o padrão */
    }
  }, []);
  useEffect(() => {
    if (!showOsColunasMenu) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (osColunasMenuRef.current?.contains(alvo) || osColunasBtnRef.current?.contains(alvo)) return;
      setShowOsColunasMenu(false);
    };
    const fechar = () => setShowOsColunasMenu(false);
    document.addEventListener('mousedown', fora);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('resize', fechar);
    };
  }, [showOsColunasMenu]);
  const alternarOsColuna = (id: string) =>
    setOsColunas((prev) => {
      const prox = { ...prev, [id]: !prev[id] };
      salvarOsColunas(prox, osColOrder);
      return prox;
    });
  const moverOsColuna = (origem: string, destino: string) => {
    if (origem === destino) return;
    const prox = osColOrder.filter((id) => id !== origem);
    prox.splice(prox.indexOf(destino), 0, origem);
    setOsColOrder(prox);
    salvarOsColunas(COL, prox);
  };
  const [showOsImportModal, setShowOsImportModal] = useState(false);
  const [showBillingOnlyImportModal, setShowBillingOnlyImportModal] = useState(false);
  const [exportingOsPdf, setExportingOsPdf] = useState(false);
  const [searchTermProduction, setSearchTermProduction] = useState('');
  const [showProductionFilterModal, setShowProductionFilterModal] = useState(false);
  const [filterProductionOsSe, setFilterProductionOsSe] = useState('');
  const [filterProductionResponsible, setFilterProductionResponsible] = useState('');
  const [searchTermBillings, setSearchTermBillings] = useState('');
  const [showBillingFilterModal, setShowBillingFilterModal] = useState(false);
  const [showOsFaturarModal, setShowOsFaturarModal] = useState(false);
  const [osFaturarTargets, setOsFaturarTargets] = useState<ContractPleito[]>([]);
  const [osFaturarMode, setOsFaturarMode] = useState<'saldo' | 'parcial'>('saldo');
  const [osFaturarInvoice, setOsFaturarInvoice] = useState('');
  const [osFaturarPartial, setOsFaturarPartial] = useState('');
  const [isSavingOsFaturar, setIsSavingOsFaturar] = useState(false);
  const [pleitosListPage, setPleitosListPage] = useState(1);
  const [productionListPage, setProductionListPage] = useState(1);
  const [billingsListPage, setBillingsListPage] = useState(1);
  const [selectedForPleito, setSelectedForPleito] = useState<Set<string>>(new Set());
  const [selectedForBilling, setSelectedForBilling] = useState<Set<string>>(new Set());
  const [osSelectionMenu, setOsSelectionMenu] = useState<RowActionMenuState>(null);
  const [billingSelectionMenu, setBillingSelectionMenu] = useState<RowActionMenuState>(null);
  const [valorPleiteado, setValorPleiteado] = useState<Record<string, string>>({});
  const [pleitoValorInput, setPleitoValorInput] = useState<Record<string, string>>({});
  const [showPleitoValoresModal, setShowPleitoValoresModal] = useState(false);
  const [showPleitoResumoModal, setShowPleitoResumoModal] = useState(false);
  const [showVisualizarPleitoModal, setShowVisualizarPleitoModal] = useState(false);
  const [showCronogramaMensalModal, setShowCronogramaMensalModal] = useState(false);
  const [pleitoGeradoData, setPleitoGeradoData] = useState<Array<{ pleito: ContractPleito; valorPleiteado: number; pctOrcamento: number }>>([]);
  const [productionForm, setProductionForm] = useState({ fillingDate: '', divSe: '', weeklyProductionValue: '', responsiblePerson: '' });
  const [selectedProduction, setSelectedProduction] = useState<ContractWeeklyProduction | null>(null);
  const [editingProduction, setEditingProduction] = useState(false);
  const [productionEditForm, setProductionEditForm] = useState({ fillingDate: '', divSe: '', weeklyProductionValue: '', responsiblePerson: '' });
  const [showValorAnualAdjustModal, setShowValorAnualAdjustModal] = useState(false);
  const [adjFormYear, setAdjFormYear] = useState(currentYear);
  const [adjFormDeltaStr, setAdjFormDeltaStr] = useState('');
  const [adjFormDate, setAdjFormDate] = useState('');
  const [showAddendumModal, setShowAddendumModal] = useState(false);
  const [showPaidNaturezaModal, setShowPaidNaturezaModal] = useState(false);
  const [resumoPeriodoModal, setResumoPeriodoModal] = useState<null | 'abastecimento' | 'caixinha'>(
    null
  );
  const [naturezaModalMesIdx, setNaturezaModalMesIdx] = useState<number | null>(null);
  const [expandedNaturezaKey, setExpandedNaturezaKey] = useState<string | null>(null);
  const [gastosResumoModal, setGastosResumoModal] = useState<
    { kind: 'month'; mesIdx: number } | { kind: 'year'; year: number } | null
  >(null);

  const openPaidNaturezaModal = (mesIdx: number | null) => {
    setNaturezaModalMesIdx(mesIdx);
    setExpandedNaturezaKey(null);
    setShowPaidNaturezaModal(true);
  };
  const [addendumDate, setAddendumDate] = useState('');
  const [addendumAmount, setAddendumAmount] = useState('');
  const [addendumNote, setAddendumNote] = useState('');
  const [addendumNumber, setAddendumNumber] = useState('');

  const closeAddendumModal = useCallback(() => {
    setShowAddendumModal(false);
  }, []);

  const closeValorAnualAdjustModal = useCallback(() => {
    setShowValorAnualAdjustModal(false);
  }, []);

  const closeProductionModal = useCallback(() => {
    setShowProductionModal(false);
  }, []);

  const closeEditingProduction = useCallback(() => {
    setEditingProduction(false);
  }, []);

  const closeBillingModal = useCallback(() => {
    setShowBillingModal(false);
    setBillingForm({ issueDate: '', invoiceNumber: '', serviceOrder: '', pleitoId: '', grossValue: '', netValue: '' });
    setBillingMedicao(MEDICAO_VAZIA);
  }, []);

  const closePleitoValoresModal = useCallback(() => {
    setShowPleitoValoresModal(false);
  }, []);

  const closePleitoResumoModal = useCallback(() => {
    setShowPleitoResumoModal(false);
  }, []);

  const closeSelectedBillingModal = useCallback(() => {
    setSelectedBilling(null);
    setEditingBilling(false);
  }, []);

  /** Orçamento cuja medição está aberta na janela grande (pelo menu da OS). */
  const [medicaoOrcamentoId, setMedicaoOrcamentoId] = useState<string | null>(null);

  const closeSelectedPleitoModal = useCallback(() => {
    setSelectedPleitoId(null);
  }, []);

  const { requestClose: requestCloseAddendumModal, confirmUi: addendumModalConfirmUi } =
    useModalCloseConfirm(closeAddendumModal, { isParentOpen: showAddendumModal });

  const { requestClose: requestCloseValorAnualAdjustModal, confirmUi: valorAnualAdjustModalConfirmUi } =
    useModalCloseConfirm(closeValorAnualAdjustModal, { isParentOpen: showValorAnualAdjustModal });

  const { requestClose: requestCloseProductionModal, confirmUi: productionModalConfirmUi } =
    useModalCloseConfirm(closeProductionModal, { isParentOpen: showProductionModal && !editingProduction });

  const { requestClose: requestCloseEditingProduction, confirmUi: editingProductionConfirmUi } =
    useModalCloseConfirm(closeEditingProduction, { isParentOpen: editingProduction && !!selectedProduction });

  const { requestClose: requestCloseBillingModal, confirmUi: billingModalConfirmUi } =
    useModalCloseConfirm(closeBillingModal, { isParentOpen: showBillingModal });

  const { requestClose: requestClosePleitoValoresModal, confirmUi: pleitoValoresModalConfirmUi } =
    useModalCloseConfirm(closePleitoValoresModal, { isParentOpen: showPleitoValoresModal });

  const { requestClose: requestClosePleitoResumoModal, confirmUi: pleitoResumoModalConfirmUi } =
    useModalCloseConfirm(closePleitoResumoModal, { isParentOpen: showPleitoResumoModal });

  const { requestClose: requestCloseSelectedBillingModal, confirmUi: selectedBillingModalConfirmUi } =
    useModalCloseConfirm(closeSelectedBillingModal, { isParentOpen: !!selectedBilling });

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    }
  });

  const { data: contractData, isLoading: loadingContract } = useQuery({
    queryKey: ['contract', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}`);
      return res.data;
    },
    enabled: !!contractId
  });

  type TotvsRmPaidLineDetail = {
    valor: number;
    natureza: string;
    dataISO: string | null;
  };

  type TotvsTotalPagoApi = {
    success: boolean;
    message?: string;
    data: {
      configured: boolean;
      total: number | null;
      matchedRowCount?: number;
      totalRowCount?: number;
      ccColumn?: string | null;
      valueColumn?: string | null;
      naturezaColumn?: string | null;
      dateColumn?: string | null;
      totalsByNatureza?: { natureza: string; total: number; count: number }[];
      sampleCcValuesMatched?: string[];
      /** Total pago (exclui naturezas operacionais). */
      paidByCalendarMonth?: {
        year: number;
        month: number;
        total: number;
        count: number;
        lines: TotvsRmPaidLineDetail[];
      }[];
      paidUndated?: { total: number; count: number; lines: TotvsRmPaidLineDetail[] } | null;
      /** Linha «Solicitações»: soma por mês (CC + data de pagamento + valor), mesmas exclusões de natureza do Total Pago. */
      solicitacoesByCalendarMonth?: {
        year: number;
        month: number;
        total: number;
        count: number;
        lines: TotvsRmPaidLineDetail[];
      }[];
      solicitacoesUndated?: { total: number; count: number; lines: TotvsRmPaidLineDetail[] } | null;
      solicitacoesMatchedRowCount?: number;
      solicitacoesDateColumn?: string | null;
      solicitacoesValueColumn?: string | null;
      solicitacoesCcColumn?: string | null;
      message?: string;
      costCenterCode?: string;
      costCenterName?: string;
    };
  };

  const {
    data: totvsTotalPagoRes,
    isPending: totvsTotalPagoPending,
    isLoading: totvsTotalPagoLoading,
    isFetching: totvsTotalPagoFetching,
    isError: totvsTotalPagoIsError,
    error: totvsTotalPagoError
  } = useQuery({
    queryKey: ['contract-totvs-total-pago', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/totvs-total-pago`, { timeout: 180000 });
      return res.data as TotvsTotalPagoApi;
    },
    enabled: !!contractId,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnMount: false,
    retry: false
  });

  const {
    data: gastosOperacionaisModuleData,
    isLoading: gastosOperacionaisModuleLoading,
    isError: gastosOperacionaisModuleIsError,
    error: gastosOperacionaisModuleError
  } = useGastosOperacionaisTotvsQuery({ enabled: !!contractId });

  const gastosOperacionaisCarregando = gastosOperacionaisModuleLoading;

  const gastosOperacionaisNaoConfigurado =
    gastosOperacionaisModuleIsError &&
    /não configurada|nao configurada/i.test(
      gastosOperacionaisModuleError instanceof Error
        ? gastosOperacionaisModuleError.message
        : String(gastosOperacionaisModuleError ?? '')
    );

  /** RM ainda sem resposta definitiva (1ª carga ou refetch). */
  const totvsRmCarregando =
    totvsTotalPagoPending ||
    totvsTotalPagoLoading ||
    totvsTotalPagoFetching ||
    (totvsTotalPagoRes === undefined && !totvsTotalPagoIsError);

  const { data: billingsData, isLoading: loadingBillings } = useQuery({
    queryKey: ['contract-billings', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/billings`);
      return res.data;
    },
    enabled: !!contractId
  });

  const { data: pleitosData, isLoading: loadingPleitos } = useQuery({
    queryKey: ['contract-pleitos', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/pleitos`);
      return res.data;
    },
    enabled: !!contractId && (canAccessOrdemServicoModulo || canAccessPleitosModulo)
  });

  const { data: productionsData, isLoading: loadingProductions } = useQuery({
    queryKey: ['contract-weekly-productions', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/weekly-productions`);
      return res.data;
    },
    enabled: !!contractId && canAccessProducaoSemanalModulo
  });

  const { data: annualValuesResponse } = useQuery({
    queryKey: ['contract-annual-values', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/annual-values`);
      return res.data as {
        success: boolean;
        data: ContractAnnualValueRow[];
        computedBaseAnnualByYear?: Record<number, number>;
      };
    },
    enabled: !!contractId
  });
  const { data: addendaResponse } = useQuery({
    queryKey: ['contract-addenda', contractId],
    queryFn: async () => {
      const res = await api.get(`/contracts/${contractId}/addenda`);
      return res.data as { success: boolean; data: ContractAddendumRow[] };
    },
    enabled: !!contractId
  });

  const { data: tetoOrcamentarioEntries = [], isLoading: loadingTetoOrcamentario } = useQuery({
    queryKey: ['controle-geral-teto-orcamentario'],
    queryFn: async () => {
      const res = await api.get<{
        success?: boolean;
        data?: ControleGeralTetoOrcamentarioEntry[];
      }>('/controle-geral/teto-orcamentario');
      return (res.data?.data ?? []) as ControleGeralTetoOrcamentarioEntry[];
    },
    enabled: !!contractId
  });

  const { data: pleitoDetailData, isLoading: loadingPleitoDetail } = useQuery({
    queryKey: ['pleito', selectedPleitoId],
    queryFn: async () => {
      const res = await api.get(`/pleitos/${selectedPleitoId}`);
      return res.data;
    },
    enabled: !!selectedPleitoId && canAccessOrdemServicoModulo
  });

  const createBillingMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await api.post(`/contracts/${contractId}/billings`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] });
      queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
      setShowBillingModal(false);
      setBillingForm({ issueDate: '', invoiceNumber: '', serviceOrder: '', pleitoId: '', grossValue: '', netValue: '' });
      setBillingMedicao(MEDICAO_VAZIA);
      toast.success('Faturamento cadastrado com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao cadastrar faturamento');
    }
  });

  const updateBillingMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      const res = await api.patch(`/contracts/${contractId}/billings/${id}`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] });
      queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
      setEditingBilling(false);
      toast.success('Faturamento atualizado com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao atualizar faturamento');
    }
  });

  const deleteBillingMutation = useMutation({
    mutationFn: async (ids: string | string[]) => {
      const list = Array.isArray(ids) ? ids : [ids];
      await Promise.all(
        list.map((id) => api.delete(`/contracts/${contractId}/billings/${id}`))
      );
      return list;
    },
    onSuccess: (_data, ids) => {
      const list = Array.isArray(ids) ? ids : [ids];
      queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] });
      queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
      setSelectedBilling(null);
      setEditingBilling(false);
      setSelectedForBilling(new Set());
      setBillingSelectionMenu(null);
      toast.success(
        list.length === 1
          ? 'Faturamento excluído com sucesso!'
          : `${list.length} faturamentos excluídos com sucesso!`
      );
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao excluir faturamento');
    }
  });

  const createProductionMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await api.post(`/contracts/${contractId}/weekly-productions`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-weekly-productions', contractId] });
      setShowProductionModal(false);
      setProductionForm({ fillingDate: '', divSe: '', weeklyProductionValue: '', responsiblePerson: '' });
      toast.success('Produção semanal cadastrada com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao cadastrar produção');
    }
  });

  const updateProductionMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      const res = await api.patch(`/contracts/${contractId}/weekly-productions/${id}`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-weekly-productions', contractId] });
      setEditingProduction(false);
      toast.success('Produção semanal atualizada com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao atualizar produção');
    }
  });

  const deleteProductionMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/contracts/${contractId}/weekly-productions/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-weekly-productions', contractId] });
      setSelectedProduction(null);
      setEditingProduction(false);
      toast.success('Produção semanal excluída com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao excluir produção');
    }
  });

  const saveAnnualAdjustmentMutation = useMutation({
    mutationFn: async (payload: {
      year: number;
      budgetAdjustmentDelta: number;
      budgetAdjustmentEffectiveDate: string;
    }) => {
      const res = await api.put(`/contracts/${contractId}/annual-values/${payload.year}`, {
        budgetAdjustmentDelta: payload.budgetAdjustmentDelta,
        budgetAdjustmentEffectiveDate: payload.budgetAdjustmentEffectiveDate
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-annual-values', contractId] });
      setShowValorAnualAdjustModal(false);
      toast.success('Ajuste de valor anual salvo');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao salvar ajuste');
    }
  });

  const clearAnnualAdjustmentMutation = useMutation({
    mutationFn: async (year: number) => {
      const res = await api.put(`/contracts/${contractId}/annual-values/${year}`, {
        budgetAdjustmentDelta: 0,
        budgetAdjustmentEffectiveDate: null
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-annual-values', contractId] });
      setShowValorAnualAdjustModal(false);
      toast.success('Ajuste removido');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao remover ajuste');
    }
  });
  const createAddendumMutation = useMutation({
    mutationFn: async (payload: { effectiveDate: string; amount: number; note?: string | null; addendumNumber?: string | null }) => {
      const res = await api.post(`/contracts/${contractId}/addenda`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-addenda', contractId] });
      queryClient.invalidateQueries({ queryKey: ['contracts'] });
      queryClient.invalidateQueries({ queryKey: ['contract', contractId] });
      setShowAddendumModal(false);
      setAddendumDate('');
      setAddendumAmount('');
      setAddendumNote('');
      setAddendumNumber('');
      toast.success('Aditivo cadastrado com sucesso');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao cadastrar aditivo');
    }
  });
  const deleteAddendumMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/contracts/${contractId}/addenda/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contract-addenda', contractId] });
      queryClient.invalidateQueries({ queryKey: ['contracts'] });
      queryClient.invalidateQueries({ queryKey: ['contract', contractId] });
      toast.success('Aditivo removido');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao remover aditivo');
    }
  });

  const contract = contractData?.data as Contract | undefined;

  /** Cálculo automático líquido = bruto × 86,65% só no contrato UNB. */
  const usesUnbBillingNetFactor = useMemo(() => {
    if (!contract) return false;
    return (
      isUnbRelatedLabel(contract.name) ||
      isUnbRelatedLabel(contract.costCenter?.name) ||
      isUnbRelatedLabel(contract.costCenter?.code)
    );
  }, [contract]);

  useDocumentTitle(contract?.name ? `Contratos - ${contract.name}` : null);

  const { data: orcamentosListaData, isLoading: loadingOrcamentosCount } = useQuery({
    queryKey: ['contract-orcamentos-count', contract?.costCenterId],
    queryFn: async () => {
      const res = await api.get(`/orcamento/${contract!.costCenterId}`);
      return res.data as {
        orcamentos?: {
          id: string;
          nome?: string;
          statusAprovacao?: string;
          osCodigo?: string;
          numeroPasta?: string;
          /** Total do orçamento (com BDI e desconto), o mesmo do rodapé dele. */
          totalComBdi?: number;
          createdAt?: string;
          updatedAt?: string;
          osTemporaria?: boolean;
          bdiPercentual?: number;
          descontoPercentual?: number;
          obra?: string;
          unidade?: string;
          localObra?: string;
          encargos?: string;
          versao?: number;
          /** Id da 1ª revisão: todas as revisões de um orçamento têm o mesmo. */
          familiaId?: string;
          cronogramaProgressoFisico?: number;
          cronogramaTotalEtapas?: number;
        }[];
      };
    },
    enabled: !!contract?.costCenterId && (canAccessOrcamento || canAccessCronogramasModulo || canAccessOrdemServicoModulo),
  });

  const { data: relatoriosListaData, isLoading: loadingRelatoriosCount } = useQuery({
    queryKey: ['relatorios-fotograficos', contractId],
    queryFn: async () => (await api.get(`/relatorios-fotograficos/${contractId}`)).data,
    enabled: !!contractId && canAccessRelatorios,
  });

  const { data: semanalListaData, isLoading: loadingSemanalCount } = useQuery({
    queryKey: ['reunioes', 'semanal', contractId],
    queryFn: async () => (await api.get(`/reunioes/${contractId}/semanal`)).data,
    enabled: !!contractId && canAccessReunioesAba,
  });

  const { data: mensalListaData, isLoading: loadingMensalCount } = useQuery({
    queryKey: ['reunioes', 'mensal', contractId],
    queryFn: async () => (await api.get(`/reunioes/${contractId}/mensal`)).data,
    enabled: !!contractId && canAccessReunioesDeContrato,
  });

  const { data: caixinhaListaData, isLoading: loadingCaixinhaTotal } = useQuery({
    queryKey: ['caixinha-purchases', 'contract-resumo', contractId],
    queryFn: async () => {
      const res = await api.get<{
        success: boolean;
        data: Array<{
          id: string;
          amount: number;
          purchaseDate: string | null;
          personName?: string | null;
          storeName?: string | null;
          caixinha?: string | null;
          osNumber?: string | null;
          invoiceNumber?: string | null;
        }>;
      }>('/caixinha', { params: { contractId } });
      return res.data?.data ?? [];
    },
    enabled: !!contractId && canSeeContratoResumoFinanceiro,
  });

  const {
    data: contratoPeopleData,
    isLoading: loadingContratoPeople,
    isError: contratoPeopleError,
  } = useQuery({
    queryKey: ['contract-access-users', contractId],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: ContratoResumoPessoa[] }>(
        `/contracts/${contractId}/access-users`
      );
      if (!Array.isArray(res.data?.data)) {
        throw new Error('Resposta inválida ao carregar pessoas do contrato');
      }
      return res.data.data;
    },
    enabled: !!contractId,
    retry: 1,
    staleTime: 30_000,
  });
  const contratoPeople = contratoPeopleError ? [] : contratoPeopleData ?? [];

  const { data: combustivelListaData, isLoading: loadingCombustivelTotal } = useQuery({
    queryKey: ['fuel-refuel-requests', 'contract-resumo', contractId],
    queryFn: async () => {
      const res = await api.get('/fuel-refuel-requests/contract-resumo', {
        params: { contractId },
      });
      return (res.data?.data || []) as Array<{
        id: string;
        displayNumber?: number | null;
        status?: string | null;
        driverName?: string | null;
        vehiclePlate?: string | null;
        contract?: { id: string } | null;
        refuelDate?: string | null;
        refuelReportedAt?: string | null;
        requestedAt?: string | null;
        suppliesApprovedAt?: string | null;
        litersRefueled?: string | number | null;
        pricePerLiter?: string | number | null;
        releasedAmountReais?: number | null;
      }>;
    },
    enabled: !!contractId && canSeeContratoResumoFinanceiro,
    staleTime: 30_000,
  });

  const { data: fuelQuotaBalance, isLoading: loadingFuelQuotaBalance } = useQuery({
    queryKey: ['fuel-quota-balance', contractId],
    queryFn: async () => {
      const res = await api.get('/fuel-refuel-requests/quota-balance', {
        params: { contractId },
      });
      return res.data?.data as {
        weeklyBudgetReais: number | null;
        usedReais: number;
        remainingReais: number | null;
        unlimited: boolean;
        weekStart?: string;
        weekEnd?: string;
      };
    },
    enabled: !!contractId && canSeeContratoResumoFinanceiro,
    staleTime: 30_000,
  });

  const orcamentosLista = Array.isArray(orcamentosListaData?.orcamentos)
    ? orcamentosListaData.orcamentos
    : [];
  const orcamentosCount = orcamentosLista.length;

  /** ID dos orçamentos (o mesmo da coluna ID da lista de Orçamentos): só quando a modal da OS abre. */
  const { data: numeracaoOrcamentos } = useQuery({
    queryKey: ['orcamento-numeracao'],
    queryFn: buscarNumeracaoOrcamentos,
    enabled: (showPleitoModal || !!pleitoToEdit) && orcamentosLista.length > 0,
    staleTime: 5 * 60_000,
  });

  /**
   * Orçamentos para vincular na OS: um por orçamento (a revisão mais recente) e, como cada
   * orçamento vai para uma OS só, o que já está em outra OS vem marcado com ela.
   */
  const orcamentosParaOs = (osEmEdicao?: { id: string; linkedOrcamentoId?: string | null }) => {
    const familia = (o: (typeof orcamentosLista)[number]) => o.familiaId || o.id;
    const familiaDoId = new Map(orcamentosLista.map((o) => [o.id, familia(o)]));
    const ocupadas = new Map<string, string>();
    for (const p of allPleitos) {
      if (!p.linkedOrcamentoId || p.id === osEmEdicao?.id || isPleitoHistorico(p)) continue;
      const f = familiaDoId.get(p.linkedOrcamentoId);
      if (f && !ocupadas.has(f)) {
        const codigo = [p.divSe, p.folderNumber].map((s) => (s || '').trim()).filter(Boolean).join(' - ');
        ocupadas.set(f, codigo || 'sem código');
      }
    }
    const recentes = new Map<string, (typeof orcamentosLista)[number]>();
    for (const o of orcamentosLista) {
      const atual = recentes.get(familia(o));
      if (!atual || (o.versao ?? 1) > (atual.versao ?? 1)) recentes.set(familia(o), o);
    }
    const lista = [...recentes.values()];
    // A OS em edição pode estar numa revisão antiga: ela continua na lista para aparecer escolhida.
    const vinculado = orcamentosLista.find((o) => o.id === osEmEdicao?.linkedOrcamentoId);
    if (vinculado && !lista.includes(vinculado)) lista.push(vinculado);
    return lista.map((o) => ({
      id: o.id,
      // O mesmo nome do breadcrumb do orçamento aberto.
      nome: nomeOrcamentoBreadcrumb(o),
      valor: o.totalComBdi,
      os: [o.osCodigo, o.numeroPasta].map((s) => (s || '').trim()).filter(Boolean).join(' - '),
      osTemporaria: o.osTemporaria,
      status: o.statusAprovacao,
      data: o.createdAt || o.updatedAt,
      bdi: o.bdiPercentual,
      desconto: o.descontoPercentual,
      obra: o.obra,
      unidade: o.unidade,
      local: o.localObra,
      encargos: o.encargos,
      versao: o.versao,
      cronograma: o.cronogramaTotalEtapas ? o.cronogramaProgressoFisico : undefined,
      ocupadoPorOs: ocupadas.get(familia(o)),
      numero: contract?.costCenterId
        ? numeracaoOrcamentos?.get(chaveNumeroOrcamento(contract.costCenterId, familia(o)))
        : undefined,
    }));
  };
  const cronogramasCount = orcamentosLista.filter((o) => {
    const status = String(o.statusAprovacao || '').trim().toLowerCase();
    const versao = Number((o as { versao?: number }).versao);
    const revisao = Number.isFinite(versao) && versao >= 1 ? Math.floor(versao) : 1;
    return (
      revisao > 1 ||
      status === 'finalizado' ||
      status === 'aguardando_aprovacao' ||
      status === 'aprovado'
    );
  }).length;
  const relatoriosCount = Array.isArray(relatoriosListaData?.data)
    ? relatoriosListaData.data.length
    : 0;
  const semanalCount = Array.isArray(semanalListaData?.data) ? semanalListaData.data.length : 0;
  const mensalCount = Array.isArray(mensalListaData?.data) ? mensalListaData.data.length : 0;


  const paidDisplay = useMemo(() => {
    const c = contract;
    if (!c) {
      return {
        total: 0,
        loading: true,
        totvsConfigured: false,
        totvsErrorMessage: null as string | null
      };
    }

    if (totvsTotalPagoIsError) {
      return {
        total: 0,
        loading: totvsRmCarregando,
        totvsConfigured: true,
        totvsErrorMessage: totvsQueryTransportErrorMessage(totvsTotalPagoError)
      };
    }

    if (totvsRmCarregando) {
      const t = totvsTotalPagoRes;
      const partialTotal =
        typeof t?.data?.total === 'number' && !Number.isNaN(t.data.total) ? t.data.total : 0;
      return {
        total: partialTotal,
        loading: true,
        totvsConfigured: Boolean(t?.data?.configured),
        totvsErrorMessage: null as string | null
      };
    }

    const t = totvsTotalPagoRes;
    const configured = Boolean(t?.data?.configured);
    const totvsCallFailed = configured && t?.success === false;
    const total =
      Boolean(t?.success) &&
      configured &&
      typeof t?.data?.total === 'number' &&
      !Number.isNaN(t.data.total)
        ? (t!.data!.total as number)
        : 0;

    return {
      total,
      loading: false,
      totvsConfigured: configured,
      totvsErrorMessage: totvsCallFailed ? t?.message || null : null
    };
  }, [contract, totvsTotalPagoRes, totvsRmCarregando, totvsTotalPagoIsError, totvsTotalPagoError]);

  const rmTotalsByNatureza = useMemo((): { natureza: string; total: number; count: number }[] => {
    const raw = totvsTotalPagoRes?.data?.totalsByNatureza;
    if (!Array.isArray(raw)) return [];
    const out: { natureza: string; total: number; count: number }[] = [];
    for (const x of raw) {
      if (!x || typeof x !== 'object') continue;
      const o = x as { natureza?: unknown; total?: unknown; count?: unknown };
      if (typeof o.natureza !== 'string' || typeof o.total !== 'number' || typeof o.count !== 'number') continue;
      out.push({ natureza: o.natureza, total: o.total, count: o.count });
    }
    return out;
  }, [totvsTotalPagoRes]);

  /** Total Pago no cabeçalho: soma apenas naturezas da allowlist (quando há detalhe por natureza). */
  const paidHeaderTotal = useMemo(() => {
    if (rmTotalsByNatureza.length) {
      return rmTotalsByNatureza
        .filter((r) => isNaturezaIncludedInContractPaidTotal(r.natureza))
        .reduce((s, r) => s + r.total, 0);
    }
    return paidDisplay.total;
  }, [paidDisplay.total, rmTotalsByNatureza]);

  const naturezaModalRows = useMemo(
    () =>
      filterNaturezaRowsForPaidModalDisplay(rmTotalsByNatureza).sort((a, b) => b.total - a.total),
    [rmTotalsByNatureza]
  );

  type RmSolicitacaoLinha = TotvsRmPaidLineDetail & { competencia?: string };

  const { solicitacoesLinesByNaturezaKey, rmLinhasDetalheFonte } = useMemo(() => {
    const map = new Map<string, RmSolicitacaoLinha[]>();
    const d = totvsTotalPagoRes?.data;
    if (!d) {
      return { solicitacoesLinesByNaturezaKey: map, rmLinhasDetalheFonte: 'none' as const };
    }

    const push = (line: TotvsRmPaidLineDetail, competencia?: string) => {
      if (!isNaturezaIncludedInContractPaidTotal(line.natureza)) return;
      const key = normalizeNaturezaLabel(line.natureza);
      const list = map.get(key) ?? [];
      list.push({ ...line, competencia });
      map.set(key, list);
    };

    const collectSolicitacoes = () => {
      for (const bm of d.solicitacoesByCalendarMonth ?? []) {
        const competencia = `${String(bm.month).padStart(2, '0')}/${bm.year}`;
        for (const line of bm.lines ?? []) push(line, competencia);
      }
      for (const line of d.solicitacoesUndated?.lines ?? []) push(line, 'Sem data');
    };

    const collectPaid = () => {
      for (const bm of d.paidByCalendarMonth ?? []) {
        const competencia = `${String(bm.month).padStart(2, '0')}/${bm.year}`;
        for (const line of bm.lines ?? []) push(line, competencia);
      }
      for (const line of d.paidUndated?.lines ?? []) push(line, 'Sem data');
    };

    collectSolicitacoes();
    let fonte: 'solicitacoes' | 'paid' | 'none' = 'solicitacoes';
    let totalLinhas = 0;
    map.forEach((arr) => {
      totalLinhas += arr.length;
    });
    if (totalLinhas === 0) {
      map.clear();
      collectPaid();
      fonte = 'paid';
      totalLinhas = 0;
      map.forEach((arr) => {
        totalLinhas += arr.length;
      });
      if (totalLinhas === 0) fonte = 'none';
    }

    map.forEach((lines, key) => {
      lines.sort((a: RmSolicitacaoLinha, b: RmSolicitacaoLinha) => {
        const ta = a.dataISO ? new Date(`${a.dataISO}T12:00:00`).getTime() : 0;
        const tb = b.dataISO ? new Date(`${b.dataISO}T12:00:00`).getTime() : 0;
        return tb - ta;
      });
      map.set(key, lines);
    });

    return { solicitacoesLinesByNaturezaKey: map, rmLinhasDetalheFonte: fonte };
  }, [totvsTotalPagoRes]);

  const addenda = ((addendaResponse?.data || []) as ContractAddendumRow[])
    .slice()
    .sort((a, b) => {
      const da = parseDateSafe(a.effectiveDate)?.getTime() || 0;
      const db = parseDateSafe(b.effectiveDate)?.getTime() || 0;
      return da - db;
    });
  const totalAddenda = useMemo(
    () => addenda.reduce((sum, a) => sum + (Number(a.amount) || 0), 0),
    [addenda]
  );
  const valorMaisAditivosTotal = contract ? contract.valuePlusAddenda + totalAddenda : 0;
  const billings = (billingsData?.data || []) as ContractBilling[];
  const allPleitos = (pleitosData?.data || []) as ContractPleito[];
  const billingsForOs = billings as BillingForOsCheck[];
  const pleitos = useMemo(
    () => allPleitos.filter((p) => !isPleitoHistorico(p) && !isOsConcluida(p, billingsForOs)),
    [allPleitos, billingsForOs]
  );
  const productions = ((Array.isArray(productionsData) ? productionsData : (productionsData as { data?: ContractWeeklyProduction[] })?.data) || []) as ContractWeeklyProduction[];
  /** Somente OS / SE cadastradas neste contrato (não usar lista global de todos os contratos). */
  const divSeOptions = useMemo(
    () => enrichDivSeOptionsWithPleitos([], pleitos),
    [pleitos]
  );

  const divSeSelectOptions = useMemo(
    () => divSeOptionsToSelectOptions(divSeOptions),
    [divSeOptions]
  );

  const defaultProductionResponsiblePerson = useMemo(() => {
    return String(userData?.data?.name ?? '').trim();
  }, [userData]);

  const billablePleitos = useMemo(
    () =>
      allPleitos.filter(
        (p) =>
          (isPleitoHistorico(p) || (p.billingRequest != null && Number(p.billingRequest) > 0)) &&
          isPleitoAptoParaFaturamento(p, billings)
      ),
    [allPleitos, billings]
  );

  const pleitosForBillingForm = useMemo(() => {
    const os = billingForm.serviceOrder.trim();
    if (!os) return billablePleitos;
    return billablePleitos.filter((p) => (p.divSe || '').trim() === os);
  }, [billablePleitos, billingForm.serviceOrder]);

  const pleitosForBillingSelectOptions = useMemo(
    () =>
      labeledToSelectOptions(
        pleitosForBillingForm.map((p) => ({
          value: p.id,
          label: formatPleitoBillingOptionLabel(p, billings),
        }))
      ),
    [pleitosForBillingForm, billings]
  );

  const selectedBillingPleito = useMemo(
    () => billablePleitos.find((p) => p.id === billingForm.pleitoId) ?? allPleitos.find((p) => p.id === billingForm.pleitoId) ?? null,
    [billablePleitos, allPleitos, billingForm.pleitoId]
  );

  const selectedBillingPleitoSaldo = selectedBillingPleito
    ? getPleitoRemainingBalance(selectedBillingPleito, billings)
    : null;

  const selectedBillingOsRestante = useMemo(() => {
    const os = billingForm.serviceOrder.trim();
    if (!os || billingForm.pleitoId.trim()) return null;
    const osRow =
      allPleitos.find((p) => (p.divSe || '').trim() === os && !isGeneratedPleito(p)) ||
      allPleitos.find((p) => (p.divSe || '').trim() === os);
    if (!osRow) return null;
    return getOsRestanteFaturar(osRow, billings);
  }, [allPleitos, billingForm.pleitoId, billingForm.serviceOrder, billings]);

  const availableYears = useMemo(() => {
    if (!contract) return [];
    return buildContractAvailableYears(contract.startDate, contract.endDate);
  }, [contract]);

  const allowedMainTabs = useMemo(() => {
    const tabs: Array<typeof mainTab> = [];
    if (canAccessResumoModulo) tabs.push('resumo');
    if (canAccessObrasModulo) tabs.push('obras');
    if (canAccessGestorTabs) tabs.push('controle');
    if (canAccessProducaoSemanalModulo) tabs.push('producao');
    if (canAccessOrdemServicoModulo) tabs.push('os');
    if (canAccessPleitosModulo) tabs.push('pleitos');
    if (canAccessFaturamentoModulo) tabs.push('faturamento');
    if (canAccessFaturamentoModulo) tabs.push('medicao');
    if (hasThisContractAccess) tabs.push('empenhos');
    if (canAccessEmpreiteirosModulo) tabs.push('empreiteiros');
    if (canAccessFluigModulo) tabs.push('fluig');
    // Reuniões: só para o gestor do contrato (junto com Controle Geral e Dados).
    if (canAccessGestorTabs) tabs.push('reunioes');
    if (canAccessGestorTabs) tabs.push('dados');
    return tabs;
  }, [
    hasThisContractAccess,
    canAccessResumoModulo,
    canAccessObrasModulo,
    canAccessGestorTabs,
    canAccessProducaoSemanalModulo,
    canAccessOrdemServicoModulo,
    canAccessPleitosModulo,
    canAccessFaturamentoModulo,
    canAccessEmpreiteirosModulo,
    canAccessFluigModulo,
  ]);

  useEffect(() => {
    if (allowedMainTabs.length > 0 && !allowedMainTabs.includes(mainTab)) {
      setMainTab(allowedMainTabs[0]);
    }
  }, [mainTab, allowedMainTabs]);

  // Links como /ponto/contratos/<id>?tab=obras (ex.: breadcrumb) abrem direto a aba pedida — só uma vez.
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams?.get('tab') ?? '';
  const tabFromUrlApplied = useRef(false);
  useEffect(() => {
    if (tabFromUrlApplied.current || !tabFromUrl || allowedMainTabs.length === 0) return;
    tabFromUrlApplied.current = true;
    if ((allowedMainTabs as string[]).includes(tabFromUrl)) setMainTab(tabFromUrl as typeof mainTab);
  }, [tabFromUrl, allowedMainTabs]);

  const adjYearSelectOptions = useMemo(
    () =>
      labeledToSelectOptions(
        availableYears.map((year) => ({ value: String(year), label: String(year) }))
      ),
    [availableYears]
  );

  /** Anos / meses de vigência (para labels e rateio proporcional). */
  const contractYearsCount = useMemo(
    () => (contract ? countContractYearsOfVigencia(contract.startDate, contract.endDate) : 0),
    [contract]
  );
  const contractVigenciaMonthCount = useMemo(() => {
    if (!contract) return 0;
    const start = parseDateSafe(contract.startDate);
    const end = parseDateSafe(contract.endDate);
    if (!start || !end) return 0;
    return listVigenciaMonthKeys(start, end).length;
  }, [contract]);

  const contractVigenciaDates = useMemo(() => {
    if (!contract) return null;
    const start = parseDateSafe(contract.startDate);
    const end = parseDateSafe(contract.endDate);
    if (!start || !end) return null;
    return { start, end };
  }, [contract]);

  // Ajustar ano selecionado se não estiver na lista (0 = todos os anos)
  const isAllYears = selectedYear === 0;
  const safeSelectedYear = isAllYears
    ? (availableYears[0] ?? currentYear)
    : availableYears.includes(selectedYear)
      ? selectedYear
      : availableYears[0] ?? currentYear;

  const controleYearIndex = useMemo(() => {
    if (availableYears.length === 0) return -1;
    const idx = availableYears.indexOf(safeSelectedYear);
    return idx >= 0 ? idx : 0;
  }, [availableYears, safeSelectedYear]);
  const canGoPrevControleYear = controleYearIndex > 0;
  const canGoNextControleYear =
    controleYearIndex >= 0 && controleYearIndex < availableYears.length - 1;
  const goControleYear = useCallback(
    (delta: number) => {
      const next = availableYears[controleYearIndex + delta];
      if (next == null) return;
      handlePeriodChange(`${next}-01-01`, `${next}-12-31`);
    },
    [availableYears, controleYearIndex, handlePeriodChange]
  );

  const contractMonthsInSelectedYear = useMemo(() => {
    if (!contractVigenciaDates) return 0;
    return countVigenciaMonthsInRange(
      safeSelectedYear,
      1,
      12,
      contractVigenciaDates.start,
      contractVigenciaDates.end
    );
  }, [contractVigenciaDates, safeSelectedYear]);

  /** Valor anual do ano selecionado: (valor + aditivos) ÷ meses totais × meses do ano. */
  const valorAnualBase = useMemo(() => {
    if (!contract) return null;
    return getValorAnualBaseDoAno(
      valorMaisAditivosTotal,
      contract.startDate,
      contract.endDate,
      safeSelectedYear
    );
  }, [contract, valorMaisAditivosTotal, safeSelectedYear]);

  const annualAdjustByYear = useMemo(() => {
    const rows = annualValuesResponse?.data;
    if (!rows?.length) return new Map<number, { delta: number; effectiveDate: Date }>();
    const m = new Map<number, { delta: number; effectiveDate: Date }>();
    for (const r of rows) {
      if (r.budgetAdjustmentDelta == null || r.budgetAdjustmentEffectiveDate == null) continue;
      const d = parseDateSafe(r.budgetAdjustmentEffectiveDate);
      if (!d) continue;
      m.set(r.year, { delta: Number(r.budgetAdjustmentDelta), effectiveDate: d });
    }
    return m;
  }, [annualValuesResponse]);

  const valorAnualAjustado = useMemo(() => {
    if (valorAnualBase === null) return null;
    const adj = annualAdjustByYear.get(safeSelectedYear);
    if (!adj) return valorAnualBase;
    return valorAnualBase + adj.delta;
  }, [valorAnualBase, annualAdjustByYear, safeSelectedYear]);

  // Produção Semanal filtrada por Mês/Ano da semana (preenchimento + 7 dias)
  const filteredProductions = useMemo(() => {
    return productions.filter((p) => {
      if (!p.fillingDate) return isAllYears && selectedMonth === 0;
      const d = productionWeekFromFilling(p.fillingDate);
      if (!d) return isAllYears && selectedMonth === 0;

      if (!isAllYears && d.getFullYear() !== selectedYear) return false;
      if (selectedMonth !== 0 && d.getMonth() + 1 !== selectedMonth) return false;

      const osTerm = filterProductionOsSe.trim().toLowerCase();
      if (osTerm && !(p.divSe || '').toLowerCase().includes(osTerm)) return false;

      const respTerm = filterProductionResponsible.trim().toLowerCase();
      if (respTerm && !(p.responsiblePerson || '').toLowerCase().includes(respTerm)) return false;

      return productionMatchesSearchTerm(p, searchTermProduction);
    });
  }, [
    productions,
    isAllYears,
    selectedYear,
    selectedMonth,
    filterProductionOsSe,
    filterProductionResponsible,
    searchTermProduction,
  ]);

  /**
   * Meta base: Valor + Aditivos (saldo ÷ meses até o fim da vigência).
   * Ajuste Valor Anual: do mês efetivo até dezembro, redistribui
   * (soma das metas já planejadas nesses meses + delta) — não reinicia com valorAnualBase.
   */
  const contractAddendaForMeta = useMemo(() => parseContractAddendaForMeta(addenda), [addenda]);

  const globalMetaSchedule = useMemo(() => {
    if (!contractVigenciaDates || !contract) return new Map<string, number>();
    return buildContractMetaSchedule(
      contractVigenciaDates.start,
      contractVigenciaDates.end,
      contract.valuePlusAddenda,
      contractAddendaForMeta
    );
  }, [contractVigenciaDates, contract, contractAddendaForMeta]);

  const annualBudgetAdjustments = useMemo(
    () => parseAnnualBudgetAdjustments(annualValuesResponse?.data),
    [annualValuesResponse]
  );

  const metaSchedule = useMemo(() => {
    const out = new Map(globalMetaSchedule);
    if (!contractVigenciaDates || !contract) return out;

    const { start, end } = contractVigenciaDates;

    for (const r of annualBudgetAdjustments) {
      const effMonth = annualAdjustmentEffectiveCivilMonth(r.year, r.effectiveDate);
      if (effMonth === null) continue;

      const monthsAfter = countVigenciaMonthsInRange(r.year, effMonth, 12, start, end);
      if (monthsAfter <= 0) continue;

      const plannedRestOfYear = sumGlobalMetaAllocatedInMonthRange(
        globalMetaSchedule,
        r.year,
        effMonth,
        12,
        start,
        end
      );
      const pool = plannedRestOfYear + r.amount;
      const metaY = pool / monthsAfter;
      for (let m = effMonth; m <= 12; m++) {
        if (!calendarMonthHasMetaMensalInVigencia(r.year, m, start, end)) continue;
        out.set(toYearMonthKey(r.year, m), metaY);
      }
    }

    return out;
  }, [globalMetaSchedule, annualBudgetAdjustments, contractVigenciaDates, contract]);

  useEffect(() => {
    if (!showValorAnualAdjustModal) return;
    const rows = annualValuesResponse?.data ?? [];
    const row = rows.find((r) => r.year === adjFormYear);
    if (row?.budgetAdjustmentDelta != null && row.budgetAdjustmentEffectiveDate) {
      setAdjFormDeltaStr(formatAjusteValorInput(Number(row.budgetAdjustmentDelta)));
      setAdjFormDate(toInputDate(row.budgetAdjustmentEffectiveDate));
    } else {
      setAdjFormDeltaStr('');
      setAdjFormDate('');
    }
  }, [showValorAnualAdjustModal, adjFormYear, annualValuesResponse]);

  // Soma do faturamento por mês (valor bruto) no ano selecionado
  const faturamentoPorMes = useMemo(() => {
    const porMes: number[] = new Array(12).fill(0);
    const year = safeSelectedYear;
    billings.forEach((b) => {
      const d = parseDateSafe(b.issueDate);
      if (!d) return;
      if (d.getFullYear() === year) {
        const mes = d.getMonth(); // 0-11
        porMes[mes] += b.grossValue;
      }
    });
    return porMes;
  }, [billings, safeSelectedYear]);

  // Soma da produção semanal por mês no ano selecionado (semana = preenchimento + 7 dias)
  const producaoPorMes = useMemo(() => {
    const porMes: number[] = new Array(12).fill(0);
    const year = safeSelectedYear;
    productions.forEach((p) => {
      const d = productionWeekFromFilling(p.fillingDate);
      if (!d) return;
      if (d.getFullYear() === year) {
        const mes = d.getMonth(); // 0-11
        porMes[mes] += p.weeklyProductionValue;
      }
    });
    return porMes;
  }, [productions, safeSelectedYear]);

  // Soma dos pleitos (billingRequest) por mês no ano selecionado
  const pleitosPorMes = useMemo(() => {
    const porMes: number[] = new Array(12).fill(0);
    const year = safeSelectedYear;
    allPleitos.forEach((p) => {
      const vp = p.billingRequest ?? 0;
      if (vp <= 0) return;
      const pYear = p.creationYear ?? getDateYear(p.startDate);
      if (pYear !== year) return;
      const monthNum = p.creationMonth ? parseInt(String(p.creationMonth).replace(/\D/g, '') || '0', 10) : null;
      const startMonth = getDateMonth(p.startDate);
      const mesIdx = monthNum != null && monthNum >= 1 && monthNum <= 12 ? monthNum - 1 : (startMonth ? startMonth - 1 : null);
      if (mesIdx != null && mesIdx >= 0 && mesIdx < 12) {
        porMes[mesIdx] += vp;
      }
    });
    return porMes;
  }, [allPleitos, safeSelectedYear]);

  // Soma do valor orçado por mês no ano selecionado
  const valorOrcadoPorMes = useMemo(() => {
    const porMes: number[] = new Array(12).fill(0);
    const year = safeSelectedYear;
    pleitos.forEach((p) => {
      if (!isBudgetStatusInValorOrcadoSum(p.budgetStatus)) return;
      // Regra solicitada: usar somente a coluna "ORÇAMENTO" da OS.
      const valorOrcado = parseBudgetToNumberSafe(p.budget);
      if (valorOrcado <= 0) return;
      const pYear = p.creationYear ?? getDateYear(p.startDate);
      if (pYear !== year) return;
      const monthNum = p.creationMonth ? parseInt(String(p.creationMonth).replace(/\D/g, '') || '0', 10) : null;
      const mesIdx =
        monthNum != null && monthNum >= 1 && monthNum <= 12
          ? monthNum - 1
          : (() => {
              const m = getDateMonth(p.startDate);
              return m ? m - 1 : null;
            })();
      if (mesIdx != null && mesIdx >= 0 && mesIdx < 12) {
        porMes[mesIdx] += valorOrcado;
      }
    });
    return porMes;
  }, [pleitos, safeSelectedYear]);

  // Pendente mensal = valor orçado mensal - faturamento mensal
  const pendenteFaturamentoPorMes = useMemo(
    () => valorOrcadoPorMes.map((v, i) => v - (faturamentoPorMes[i] || 0)),
    [valorOrcadoPorMes, faturamentoPorMes]
  );

  /** Produção − Faturamento (controle mensal). */
  const prodMenosFatPorMes = useMemo(
    () => producaoPorMes.map((prod, i) => prod - (faturamentoPorMes[i] || 0)),
    [producaoPorMes, faturamentoPorMes]
  );

  /** Faturamento (bruto) por mês civil em todo o contrato, chave ano-mês. */
  const faturamentoPorYmKey = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of billings) {
      const d = parseDateSafe(b.issueDate);
      if (!d) continue;
      const k = toYearMonthKey(d.getFullYear(), d.getMonth() + 1);
      m.set(k, (m.get(k) || 0) + b.grossValue);
    }
    return m;
  }, [billings]);

  const vigenciaMonthList = useMemo(() => {
    if (!contractVigenciaDates) return [] as VigenciaMonth[];
    return listVigenciaMonthKeys(contractVigenciaDates.start, contractVigenciaDates.end);
  }, [contractVigenciaDates]);

  /**
   * Meta real: saldo contratual pendente ÷ meses restantes da vigência (aditivos + faturamento).
   * Ajuste anual: só do mês efetivo até dezembro — pool = metas planejadas restantes do ano + delta
   * (mesmo da Meta Ideal), reduzindo com o faturamento; não reinicia com valorAnualBase.
   */
  const metaRealByScheduleKey = useMemo(() => {
    const out = new Map<string, number>();
    if (!vigenciaMonthList.length || !contract) return out;

    const addSumByMonth = new Map<string, number>();
    for (const a of contractAddendaForMeta) {
      const y = a.effectiveDate.getFullYear();
      const m = a.effectiveDate.getMonth() + 1;
      const k = toYearMonthKey(y, m);
      addSumByMonth.set(k, (addSumByMonth.get(k) || 0) + a.amount);
    }

    const firstKey = vigenciaMonthList[0].key;
    let remaining = Number(contract.valuePlusAddenda) || 0;
    addSumByMonth.forEach((v, k) => {
      if (k < firstKey) remaining += v;
    });

    const n = vigenciaMonthList.length;
    for (let i = 0; i < n; i++) {
      const { key } = vigenciaMonthList[i];
      remaining += addSumByMonth.get(key) || 0;

      const monthsLeft = n - i;
      out.set(key, monthsLeft > 0 ? Math.max(0, remaining) / monthsLeft : 0);

      remaining -= faturamentoPorYmKey.get(key) || 0;
    }

    if (contractVigenciaDates && annualBudgetAdjustments.length > 0) {
      const { start, end } = contractVigenciaDates;
      for (const r of annualBudgetAdjustments) {
        const effMonth = annualAdjustmentEffectiveCivilMonth(r.year, r.effectiveDate);
        if (effMonth === null) continue;

        const monthsAtStart = countVigenciaMonthsInRange(r.year, effMonth, 12, start, end);
        if (monthsAtStart <= 0) continue;

        let annualRemaining =
          sumGlobalMetaAllocatedInMonthRange(
            globalMetaSchedule,
            r.year,
            effMonth,
            12,
            start,
            end
          ) + r.amount;

        for (let m = effMonth; m <= 12; m++) {
          if (!calendarMonthHasMetaMensalInVigencia(r.year, m, start, end)) continue;
          const monthsAfter = countVigenciaMonthsInRange(r.year, m, 12, start, end);
          if (monthsAfter <= 0) continue;
          out.set(toYearMonthKey(r.year, m), Math.max(0, annualRemaining) / monthsAfter);
          annualRemaining -= faturamentoPorYmKey.get(toYearMonthKey(r.year, m)) || 0;
        }
      }
    }

    return out;
  }, [
    vigenciaMonthList,
    contract,
    contractAddendaForMeta,
    annualBudgetAdjustments,
    faturamentoPorYmKey,
    contractVigenciaDates,
    globalMetaSchedule,
  ]);

  const metaRealPorMes = useMemo(() => {
    const year = safeSelectedYear;
    const result: (number | null)[] = new Array(12).fill(null);
    for (let i = 0; i < 12; i++) {
      const key = toYearMonthKey(year, i + 1);
      if ((metaSchedule.get(key) ?? null) === null) continue;
      result[i] = metaRealByScheduleKey.get(key) ?? (metaSchedule.get(key) ?? 0);
    }
    return result;
  }, [safeSelectedYear, metaSchedule, metaRealByScheduleKey]);

  /**
   * Controle Geral — linha Solicitações: TOTVS RM — `solicitacoesByCalendarMonth` (CC + data de pagamento + valor; exclui as mesmas naturezas operacionais que o Total Pago)
   * com fallback ao `paidByCalendarMonth` em APIs antigas.
   */
  const solicitacoesRateioPorMes = useMemo((): (number | null)[] => {
    const valores: (number | null)[] = new Array(12).fill(null);
    const year = safeSelectedYear;

    const emVigencia = (mesIdx: number) =>
      (metaSchedule.get(toYearMonthKey(year, mesIdx + 1)) ?? null) !== null;

    const mesesVigenciaIdx: number[] = [];
    for (let i = 0; i < 12; i++) {
      if (emVigencia(i)) mesesVigenciaIdx.push(i);
    }
    const nVm = mesesVigenciaIdx.length;

    const t = totvsTotalPagoRes;
    const api = t?.data;
    const rmOk = t?.success !== false && Boolean(api?.configured) && nVm > 0;

    if (!rmOk || !api) {
      return valores;
    }

    const useSolicitacoesApi =
      api.solicitacoesCcColumn != null &&
      api.solicitacoesValueColumn != null &&
      api.solicitacoesByCalendarMonth !== undefined;

    const paidByCalendarMonth = useSolicitacoesApi
      ? Array.isArray(api.solicitacoesByCalendarMonth)
        ? api.solicitacoesByCalendarMonth
        : []
      : Array.isArray(api.paidByCalendarMonth)
        ? api.paidByCalendarMonth
        : [];
    const paidUndated = useSolicitacoesApi
      ? api.solicitacoesUndated !== undefined
        ? api.solicitacoesUndated
        : null
      : api.paidUndated;

    const porMes = new Array(12).fill(0);

    for (const bm of paidByCalendarMonth) {
      const yBm = Number(bm.year);
      const moBm = Number(bm.month);
      if (!Number.isFinite(yBm) || !Number.isFinite(moBm) || yBm !== year || moBm < 1 || moBm > 12) {
        continue;
      }
      const mi = moBm - 1;

      const totalIncluidoBm =
        typeof bm.total === 'number' && !Number.isNaN(bm.total)
          ? bm.total
          : (bm.lines ?? []).reduce(
              (s, line) =>
                isNaturezaIncludedInContractPaidTotal(line.natureza)
                  ? s + (Number(line.valor) || 0)
                  : s,
              0
            );

      if (emVigencia(mi)) {
        porMes[mi] += totalIncluidoBm;
      } else if (nVm > 0 && totalIncluidoBm > 0) {
        const slice = totalIncluidoBm / nVm;
        for (const vmi of mesesVigenciaIdx) {
          porMes[vmi] += slice;
        }
      }
    }

    if (paidUndated && nVm > 0) {
      const undatedIncluido =
        typeof paidUndated.total === 'number' && !Number.isNaN(paidUndated.total)
          ? paidUndated.total
          : (paidUndated.lines ?? []).reduce(
              (s, line) =>
                isNaturezaIncludedInContractPaidTotal(line.natureza)
                  ? s + (Number(line.valor) || 0)
                  : s,
              0
            );
      if (undatedIncluido > 0) {
        const sliceTot = undatedIncluido / nVm;
        for (const vmi of mesesVigenciaIdx) {
          porMes[vmi] += sliceTot;
        }
      }
    }

    for (let i = 0; i < 12; i++) {
      if (emVigencia(i)) {
        valores[i] = porMes[i];
      }
    }
    return valores;
  }, [totvsTotalPagoRes, safeSelectedYear, metaSchedule]);

  const contractGastosNaturezaRows = useMemo(() => {
    if (!contract) return [];
    return filterGastosNaturezaDetailRowsForSystemContract(
      gastosOperacionaisModuleData?.naturezaDetailRows ?? [],
      {
        name: contract.name,
        costCenter: contract.costCenter
      }
    );
  }, [contract, gastosOperacionaisModuleData?.naturezaDetailRows]);

  const gastosOperacionaisPorMes = useMemo(
    () => aggregateGastosNaturezaMonthlyTotals(contractGastosNaturezaRows, safeSelectedYear),
    [contractGastosNaturezaRows, safeSelectedYear]
  );

  const producaoPorYmKey = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of productions) {
      const d = productionWeekFromFilling(p.fillingDate);
      if (!d) continue;
      const k = toYearMonthKey(d.getFullYear(), d.getMonth() + 1);
      m.set(k, (m.get(k) || 0) + p.weeklyProductionValue);
    }
    return m;
  }, [productions]);

  const controleGeralFluxoSeries = useMemo(() => {
    const months: Array<{ y: number; m: number; key: string }> = isAllYears
      ? vigenciaMonthList.length > 0
        ? vigenciaMonthList
        : availableYears.flatMap((y) =>
            Array.from({ length: 12 }, (_, i) => ({
              y,
              m: i + 1,
              key: toYearMonthKey(y, i + 1),
            }))
          )
      : Array.from({ length: 12 }, (_, i) => ({
          y: safeSelectedYear,
          m: i + 1,
          key: toYearMonthKey(safeSelectedYear, i + 1),
        }));

    const yearsInSeries = Array.from(new Set(months.map((item) => item.y)));
    const gastosPorYm = new Map<string, number>();
    for (const year of yearsInSeries) {
      const porMes = aggregateGastosNaturezaMonthlyTotals(contractGastosNaturezaRows, year);
      porMes.forEach((valor, idx) => {
        gastosPorYm.set(toYearMonthKey(year, idx + 1), valor);
      });
    }

    return months.map(({ y, m, key }) => {
      const faturamento = faturamentoPorYmKey.get(key) || 0;
      const gastos = Math.abs(gastosPorYm.get(key) || 0);
      const producao = producaoPorYmKey.get(key) || 0;
      return {
        monthKey: key,
        label: `${MESES[m - 1]}/${String(y).slice(-2)}`,
        gastos,
        faturamento,
        producao,
        diferenca: faturamento - gastos,
      };
    });
  }, [
    isAllYears,
    vigenciaMonthList,
    availableYears,
    safeSelectedYear,
    contractGastosNaturezaRows,
    faturamentoPorYmKey,
    producaoPorYmKey,
  ]);

  const gastosOperacionaisPorAno = useMemo(
    () => aggregateGastosNaturezaYearlyTotals(contractGastosNaturezaRows, availableYears),
    [contractGastosNaturezaRows, availableYears]
  );

  const tetoOrcamentarioLookup = useMemo(
    () => buildTetoOrcamentarioLookup(tetoOrcamentarioEntries),
    [tetoOrcamentarioEntries]
  );

  const tetoOrcamentarioLabels = useMemo(
    () => (contract ? tetoLabelsForSystemContract(contract) : []),
    [contract]
  );

  const tetoOrcamentarioPorMes = useMemo(
    () =>
      resolveMonthlyTetoOrcamentarioForLabels(
        tetoOrcamentarioLabels,
        tetoOrcamentarioLookup,
        safeSelectedYear
      ),
    [tetoOrcamentarioLabels, tetoOrcamentarioLookup, safeSelectedYear]
  );

  const tetoOrcamentarioPorAno = useMemo(
    () =>
      resolveYearlyTetoOrcamentarioForLabels(
        tetoOrcamentarioLabels,
        tetoOrcamentarioLookup,
        availableYears
      ),
    [tetoOrcamentarioLabels, tetoOrcamentarioLookup, availableYears]
  );

  const gastosOperacionaisTemDados = contractGastosNaturezaRows.length > 0;

  const gastosResumoModalNaturezaRows = useMemo(() => {
    if (!gastosResumoModal || !contract) return [];
    const period =
      gastosResumoModal.kind === 'month'
        ? gastosMonthPeriodBounds(safeSelectedYear, gastosResumoModal.mesIdx + 1)
        : gastosYearPeriodBounds(gastosResumoModal.year);
    return aggregateGastosNaturezaRows(
      contractGastosNaturezaRows,
      period.periodFrom,
      period.periodTo
    );
  }, [gastosResumoModal, contract, contractGastosNaturezaRows, safeSelectedYear]);

  const gastosResumoModalTitle = useMemo(() => {
    if (!gastosResumoModal || !contract) return 'Gastos';
    if (gastosResumoModal.kind === 'month') {
      const mes = MESES[gastosResumoModal.mesIdx] ?? '';
      return `Gastos — ${mes}/${String(safeSelectedYear).slice(-2)} · ${contract.name}`;
    }
    return `Gastos — ${gastosResumoModal.year} · ${contract.name}`;
  }, [gastosResumoModal, contract, safeSelectedYear]);

  const gastosDetalhePorMes = useMemo(() => {
    const linesPerMonth: RmPaidLineRow[][] = Array.from({ length: 12 }, () => []);
    const competenciaPerMonth: string[] = Array.from({ length: 12 }, () => '');
    const d = totvsTotalPagoRes?.data;
    const year = safeSelectedYear;

    if (d) {
      const useSolicitacoesApi =
        d.solicitacoesCcColumn != null &&
        d.solicitacoesValueColumn != null &&
        d.solicitacoesByCalendarMonth !== undefined;
      const buckets = useSolicitacoesApi
        ? d.solicitacoesByCalendarMonth ?? []
        : d.paidByCalendarMonth ?? [];

      for (const bm of buckets) {
        const yBm = Number(bm.year);
        const moBm = Number(bm.month);
        if (!Number.isFinite(yBm) || !Number.isFinite(moBm) || yBm !== year || moBm < 1 || moBm > 12) {
          continue;
        }
        const mi = moBm - 1;
        competenciaPerMonth[mi] = `${String(moBm).padStart(2, '0')}/${yBm}`;
        const linhas = bm.lines ?? [];
        if (linhas.length) {
          linesPerMonth[mi].push(...linhas);
        }
      }
    }

    const rowsByMonth: RmNaturezaAggRow[][] = [];
    const linesByMonth: Map<string, RmLinhaComCompetencia[]>[] = [];
    for (let mi = 0; mi < 12; mi++) {
      rowsByMonth.push(aggregateGastosNaturezaFromLines(linesPerMonth[mi]));
      linesByMonth.push(
        buildGastosLinesMapFromLines(linesPerMonth[mi], competenciaPerMonth[mi] || undefined)
      );
    }
    return { rowsByMonth, linesByMonth };
  }, [totvsTotalPagoRes, safeSelectedYear]);

  const naturezaModalRowsAtivos = useMemo(() => {
    if (naturezaModalMesIdx === null) return naturezaModalRows;
    return gastosDetalhePorMes.rowsByMonth[naturezaModalMesIdx] ?? [];
  }, [naturezaModalMesIdx, naturezaModalRows, gastosDetalhePorMes]);

  const solicitacoesLinesAtivos = useMemo(() => {
    if (naturezaModalMesIdx === null) return solicitacoesLinesByNaturezaKey;
    return gastosDetalhePorMes.linesByMonth[naturezaModalMesIdx] ?? new Map();
  }, [naturezaModalMesIdx, solicitacoesLinesByNaturezaKey, gastosDetalhePorMes]);

  const naturezaModalTotalAtivo = useMemo(() => {
    if (naturezaModalMesIdx === null) return paidHeaderTotal;
    const v = solicitacoesRateioPorMes[naturezaModalMesIdx];
    return v ?? 0;
  }, [naturezaModalMesIdx, paidHeaderTotal, solicitacoesRateioPorMes]);

  const naturezaModalTitulo = useMemo(() => {
    if (naturezaModalMesIdx === null) return 'Totais por natureza (RM)';
    const mesLabel = MESES_FILTRO[naturezaModalMesIdx + 1]?.label ?? MESES[naturezaModalMesIdx];
    return `Gastos — ${mesLabel} ${safeSelectedYear}`;
  }, [naturezaModalMesIdx, safeSelectedYear]);

  const solicitacoesControleTotvsPronto = useMemo(() => {
    const t = totvsTotalPagoRes;
    const api = t?.data;
    return t?.success !== false && Boolean(api?.configured);
  }, [totvsTotalPagoRes]);

  /** Há linhas RM usadas na linha «Solicitações» (agregação CC+data+valor) ou, em API antiga, matchedRowCount do total pago. */
  const solicitacoesRmTemLancamentosNoRelatorio = useMemo(() => {
    const d = totvsTotalPagoRes?.data;
    if (!d?.configured || totvsTotalPagoRes?.success === false) return false;
    const solMc = Number(d.solicitacoesMatchedRowCount);
    if (Number.isFinite(solMc) && solMc > 0) return true;
    const solUnd = Number(d.solicitacoesUndated?.total) || 0;
    if (solUnd > 0) return true;
    if (d.solicitacoesByCalendarMonth !== undefined) {
      const arr = Array.isArray(d.solicitacoesByCalendarMonth) ? d.solicitacoesByCalendarMonth : [];
      if (arr.some((x) => Number(x?.total) > 0)) return true;
    }
    const mc = Number(d.matchedRowCount) || 0;
    const und = Number(d.paidUndated?.total) || 0;
    return mc > 0 || und > 0;
  }, [totvsTotalPagoRes]);

  // Soma dos pleitos por ano (para Metas Anuais)
  const pleitosPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = allPleitos
        .filter((p) => {
          const vp = p.billingRequest ?? 0;
          if (vp <= 0) return false;
          const pYear = p.creationYear ?? getDateYear(p.startDate);
          return pYear === year;
        })
        .reduce((acc, p) => acc + (p.billingRequest ?? 0), 0);
    });
    return result;
  }, [availableYears, allPleitos]);

  // Faturamento total do ano selecionado
  const faturamentoAnual = useMemo(() => {
    return faturamentoPorMes.reduce((acc, v) => acc + v, 0);
  }, [faturamentoPorMes]);

  // Faturamento total de todos os anos do contrato
  const faturamentoTotalTodosAnos = useMemo(() => {
    return billings.reduce((acc, b) => acc + b.grossValue, 0);
  }, [billings]);

  // Pendente contratual = Valor + aditivos − faturamento total (ajuste anual não entra)
  const pendenteParaFaturarTodosAnos = useMemo(() => {
    if (!contract) return null;
    return valorMaisAditivosTotal - faturamentoTotalTodosAnos;
  }, [contract, valorMaisAditivosTotal, faturamentoTotalTodosAnos]);

  // Pendente anual = Valor anual ajustado − faturamento do ano
  const saldoAnual = useMemo(() => {
    if (valorAnualAjustado === null) return null;
    return valorAnualAjustado - faturamentoAnual;
  }, [valorAnualAjustado, faturamentoAnual]);

  const valorAnualPorAno = useMemo(() => {
    if (!contract) return {} as Record<number, number | null>;
    const result: Record<number, number | null> = {};
    availableYears.forEach((year) => {
      const base = getValorAnualBaseDoAno(
        valorMaisAditivosTotal,
        contract.startDate,
        contract.endDate,
        year
      );
      if (base === null) {
        result[year] = null;
        return;
      }
      const adj = annualAdjustByYear.get(year);
      result[year] = adj ? base + adj.delta : base;
    });
    return result;
  }, [contract, availableYears, valorMaisAditivosTotal, annualAdjustByYear]);

  const faturamentoPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = billings
        .filter((b) => getDateYear(b.issueDate) === year)
        .reduce((acc, b) => acc + b.grossValue, 0);
    });
    return result;
  }, [availableYears, billings]);

  const producaoPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = productions
        .filter((p) => productionWeekFromFilling(p.fillingDate)?.getFullYear() === year)
        .reduce((acc, p) => acc + p.weeklyProductionValue, 0);
    });
    return result;
  }, [availableYears, productions]);

  const valorOrcadoPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = pleitos
        .filter((p) => {
          if (!isBudgetStatusInValorOrcadoSum(p.budgetStatus)) return false;
          const pYear = p.creationYear ?? getDateYear(p.startDate);
          return pYear === year;
        })
        .reduce((acc, p) => acc + parseBudgetToNumberSafe(p.budget), 0);
    });
    return result;
  }, [availableYears, pleitos]);

  const pendenteFaturamentoPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = (valorOrcadoPorAno[year] || 0) - (faturamentoPorAno[year] || 0);
    });
    return result;
  }, [availableYears, valorOrcadoPorAno, faturamentoPorAno]);

  /** Produção − Faturamento (controle anual). */
  const prodMenosFatPorAno = useMemo(() => {
    const result: Record<number, number> = {};
    availableYears.forEach((year) => {
      result[year] = (producaoPorAno[year] || 0) - (faturamentoPorAno[year] || 0);
    });
    return result;
  }, [availableYears, producaoPorAno, faturamentoPorAno]);

  const caixinhaPeriodoRows = useMemo(() => {
    const rows = Array.isArray(caixinhaListaData) ? caixinhaListaData : [];
    return rows
      .filter((row) => {
        const raw = row.purchaseDate;
        if (!raw) return !periodFrom && !periodTo;
        return isDateInContratoPeriod(parseDateSafe(raw), periodFrom, periodTo);
      })
      .slice()
      .sort((a, b) => {
        const da = parseDateSafe(a.purchaseDate)?.getTime() ?? 0;
        const db = parseDateSafe(b.purchaseDate)?.getTime() ?? 0;
        return db - da;
      });
  }, [caixinhaListaData, periodFrom, periodTo]);

  const caixinhaResumo = useMemo(() => {
    const total = caixinhaPeriodoRows.reduce((acc, row) => acc + (Number(row.amount) || 0), 0);
    return { total, count: caixinhaPeriodoRows.length };
  }, [caixinhaPeriodoRows]);

  const abastecimentoPeriodoRows = useMemo(() => {
    const liberadoStatuses = new Set(['APPROVED', 'AWAITING_REFUEL', 'COMPLETED']);
    const rows = Array.isArray(combustivelListaData) ? combustivelListaData : [];
    return rows
      .filter((row) => {
        if (row.contract?.id !== contractId) return false;
        if (!liberadoStatuses.has(String(row.status || ''))) return false;
        const released = Number(row.releasedAmountReais);
        if (!Number.isFinite(released) || released <= 0) return false;
        // Período pela liberação (não pelo preenchimento do abastecimento)
        const raw = row.suppliesApprovedAt || row.requestedAt;
        if (!raw) return !periodFrom && !periodTo;
        return isDateInContratoPeriod(parseDateSafe(raw), periodFrom, periodTo);
      })
      .map((row) => {
        const total = Number(row.releasedAmountReais) || 0;
        const when = parseDateSafe(row.suppliesApprovedAt || row.requestedAt);
        return { row, total, when };
      })
      .sort((a, b) => (b.when?.getTime() ?? 0) - (a.when?.getTime() ?? 0));
  }, [combustivelListaData, contractId, periodFrom, periodTo]);

  const abastecimentoResumo = useMemo(() => {
    const total = abastecimentoPeriodoRows.reduce((acc, item) => acc + item.total, 0);
    return { total, count: abastecimentoPeriodoRows.length };
  }, [abastecimentoPeriodoRows]);

  const resumoAbastecimentoCota = useMemo((): ContratoResumoAbastecimento | null => {
    if (!canSeeContratoResumoFinanceiro) return null;
    if (loadingFuelQuotaBalance && !fuelQuotaBalance) {
      return {
        contractId,
        weeklyBudgetReais: null,
        usedReais: 0,
        remainingReais: null,
        unlimited: true,
        loading: true,
        canInspectUsed: true,
      };
    }
    if (!fuelQuotaBalance) {
      return {
        contractId,
        weeklyBudgetReais: null,
        usedReais: 0,
        remainingReais: null,
        unlimited: true,
        loading: false,
        canInspectUsed: true,
      };
    }
    return {
      contractId,
      weeklyBudgetReais: fuelQuotaBalance.weeklyBudgetReais,
      usedReais: Number(fuelQuotaBalance.usedReais) || 0,
      remainingReais: fuelQuotaBalance.remainingReais,
      unlimited: Boolean(fuelQuotaBalance.unlimited),
      weekStart: fuelQuotaBalance.weekStart,
      weekEnd: fuelQuotaBalance.weekEnd,
      loading: loadingFuelQuotaBalance,
      canInspectUsed: true,
    };
  }, [canSeeContratoResumoFinanceiro, contractId, fuelQuotaBalance, loadingFuelQuotaBalance]);

  const atalhosContrato = useMemo(() => {
    const itens: NonNullable<ContratoResumoKpi['atalhos']> = [];
    if (canAccessCronogramasModulo) {
      itens.push({ label: 'Cronogramas', href: `/ponto/cronogramas/${contractId}`, icon: CalendarRange });
    }
    const filtroContrato = `?contrato=${encodeURIComponent(contractId)}`;
    if (canAccessOrcamento) {
      itens.push({ label: 'Orçamentos', href: `/ponto/orcamentos${filtroContrato}`, icon: Calculator });
    }
    if (isAdministrator || can(pathToModuleKey('/ponto/aprovacao-fds'))) {
      itens.push({
        label: 'Fichas de Demanda',
        href: `/ponto/aprovacao-fds${filtroContrato}`,
        icon: ClipboardList,
      });
    }
    if (isAdministrator || can(pathToModuleKey('/ponto/relatorios-fotograficos'))) {
      itens.push({
        label: 'Relatórios Fotográficos',
        href: `/ponto/relatorios-fotograficos${filtroContrato}`,
        icon: ImagePlus,
      });
    }
    if (isAdministrator || can(pathToModuleKey('/ponto/caixinha'))) {
      itens.push({ label: 'Caixinha', href: `/ponto/caixinha${filtroContrato}`, icon: Wallet });
    }
    if (isAdministrator || can(pathToModuleKey('/ponto/solicitar-ferramentas'))) {
      itens.push({
        label: 'Pedidos de ferramentas',
        href: `/ponto/solicitar-ferramentas${filtroContrato}`,
        icon: Wrench,
      });
    }
    return itens;
  }, [contractId, canAccessCronogramasModulo, canAccessOrcamento, isAdministrator, can]);

  // Os atalhos (Cronogramas, Orçamentos, Fichas de Demanda...) saíram do Resumo; Reuniões virou uma aba.
  const resumoModulosKpis: ContratoResumoKpi[] = [];

  const faturamentoChartsYear = isAllYears
    ? availableYears.includes(currentYear)
      ? currentYear
      : availableYears[availableYears.length - 1] ?? currentYear
    : safeSelectedYear;

  const faturamentoInsight = useMemo((): ContratoFaturamentoInsight => {
    const year = faturamentoChartsYear;
    const prevYear = year - 1;
    const monthMode = !isAllYears && selectedMonth > 0;
    const mesIdx = selectedMonth - 1;

    const sumDays = (y: number, m: number) => {
      const days = new Date(y, m, 0).getDate();
      const byDay = new Array(days).fill(0);
      for (const b of billings) {
        const d = parseDateSafe(b.issueDate);
        if (!d || d.getFullYear() !== y || d.getMonth() + 1 !== m) continue;
        byDay[d.getDate() - 1] += b.grossValue;
      }
      return byDay as number[];
    };

    if (monthMode) {
      const prevMonthDate = new Date(year, mesIdx, 1);
      prevMonthDate.setMonth(prevMonthDate.getMonth() - 1);
      const prevY = prevMonthDate.getFullYear();
      const prevM = prevMonthDate.getMonth() + 1;
      const atualDays = sumDays(year, selectedMonth);
      const anteriorDays = sumDays(prevY, prevM);
      const len = Math.max(atualDays.length, anteriorDays.length);
      const series = Array.from({ length: len }, (_, i) => ({
        label: String(i + 1),
        atual: atualDays[i] || 0,
        anterior: anteriorDays[i] || 0,
      }));
      const total = atualDays.reduce((a, v) => a + v, 0);
      const previousTotal = anteriorDays.reduce((a, v) => a + v, 0);
      const producao = producaoPorMes[mesIdx] || 0;
      const pendente = Math.max(0, (valorOrcadoPorMes[mesIdx] || 0) - total);

      return {
        total,
        previousTotal,
        comparisonLabel: 'vs. mês anterior',
        series,
        breakdown: [
          {
            key: 'faturado',
            label: 'Faturado',
            value: total,
            accentClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
            barClass: 'bg-emerald-500',
          },
          {
            key: 'pendente',
            label: 'Pendente',
            value: pendente,
            accentClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
            barClass: 'bg-amber-500',
          },
          {
            key: 'producao',
            label: 'Produção',
            value: producao,
            accentClass: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
            barClass: 'bg-sky-500',
          },
        ],
      };
    }

    const series = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      return {
        label: MESES[i],
        atual: faturamentoPorYmKey.get(toYearMonthKey(year, m)) || 0,
        anterior: faturamentoPorYmKey.get(toYearMonthKey(prevYear, m)) || 0,
      };
    });
    const total = isAllYears
      ? faturamentoTotalTodosAnos
      : series.reduce((acc, row) => acc + row.atual, 0);
    const previousTotal = isAllYears
      ? availableYears
          .filter((y) => y < year)
          .reduce((acc, y) => acc + (faturamentoPorAno[y] || 0), 0)
      : series.reduce((acc, row) => acc + row.anterior, 0);
    const producao = isAllYears
      ? productions.reduce((acc, p) => acc + p.weeklyProductionValue, 0)
      : producaoPorAno[year] || 0;
    const pendente = isAllYears
      ? Math.max(0, pendenteParaFaturarTodosAnos ?? 0)
      : Math.max(0, saldoAnual ?? 0);

    return {
      total,
      previousTotal,
      comparisonLabel: isAllYears ? 'vs. anos anteriores' : `vs. ${prevYear}`,
      series,
      breakdown: [
        {
          key: 'faturado',
          label: 'Faturado',
          value: total,
          accentClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
          barClass: 'bg-emerald-500',
        },
        {
          key: 'pendente',
          label: 'Pendente',
          value: pendente,
          accentClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
          barClass: 'bg-amber-500',
        },
        {
          key: 'producao',
          label: 'Produção',
          value: producao,
          accentClass: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
          barClass: 'bg-sky-500',
        },
      ],
    };
  }, [
    faturamentoChartsYear,
    isAllYears,
    selectedMonth,
    billings,
    producaoPorMes,
    valorOrcadoPorMes,
    faturamentoPorYmKey,
    faturamentoTotalTodosAnos,
    availableYears,
    faturamentoPorAno,
    producaoPorAno,
    productions,
    pendenteParaFaturarTodosAnos,
    saldoAnual,
  ]);

  const resumoPeriodLabel = useMemo(
    () => formatContratoPeriodRangeLabel(periodFrom, periodTo),
    [periodFrom, periodTo]
  );

  const resumoPeriodoFatPendente = useMemo((): ContratoResumoPeriodoFatPendente => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      return {
        periodLabel: resumoPeriodLabel,
        faturado: faturamentoPorMes[idx] || 0,
        pendente: Math.max(0, pendenteFaturamentoPorMes[idx] || 0),
      };
    }
    if (!isAllYears) {
      return {
        periodLabel: resumoPeriodLabel,
        faturado: faturamentoAnual,
        pendente: Math.max(0, pendenteFaturamentoPorAno[safeSelectedYear] || 0),
      };
    }
    const pendente = availableYears.reduce(
      (acc, y) => acc + Math.max(0, pendenteFaturamentoPorAno[y] || 0),
      0
    );
    return {
      periodLabel: resumoPeriodLabel,
      faturado: faturamentoTotalTodosAnos,
      pendente:
        pendente > 0 ? pendente : Math.max(0, pendenteParaFaturarTodosAnos ?? 0),
    };
  }, [
    isAllYears,
    selectedMonth,
    resumoPeriodLabel,
    faturamentoPorMes,
    pendenteFaturamentoPorMes,
    faturamentoAnual,
    pendenteFaturamentoPorAno,
    safeSelectedYear,
    availableYears,
    faturamentoTotalTodosAnos,
    pendenteParaFaturarTodosAnos,
  ]);

  const resumoMetaVsReal = useMemo((): ContratoResumoMetaVsReal => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      const key = toYearMonthKey(safeSelectedYear, selectedMonth);
      const metaIdeal = metaSchedule.get(key) ?? 0;
      const metaReal = metaRealPorMes[idx] ?? metaIdeal;
      const faturado = faturamentoPorMes[idx] || 0;
      const start = Math.max(0, idx - 5);
      const series = Array.from({ length: idx - start + 1 }, (_, i) => {
        const mi = start + i;
        const k = toYearMonthKey(safeSelectedYear, mi + 1);
      return {
          label: MESES[mi],
          metaIdeal: metaSchedule.get(k) ?? 0,
          metaReal: metaRealPorMes[mi] ?? metaSchedule.get(k) ?? 0,
          faturado: faturamentoPorMes[mi] || 0,
        };
      });
      return {
        periodLabel: resumoPeriodLabel,
        metaIdeal,
        metaReal,
        faturado,
        series,
      };
    }

    if (!isAllYears) {
      const series = MESES.map((label, i) => {
        const k = toYearMonthKey(safeSelectedYear, i + 1);
        return {
          label,
          metaIdeal: metaSchedule.get(k) ?? 0,
          metaReal: metaRealPorMes[i] ?? metaSchedule.get(k) ?? 0,
          faturado: faturamentoPorMes[i] || 0,
        };
      });
      const metaIdeal = series.reduce((a, r) => a + r.metaIdeal, 0);
      const metaReal = series.reduce((a, r) => a + r.metaReal, 0);
      return {
        periodLabel: resumoPeriodLabel,
        metaIdeal,
        metaReal,
        faturado: faturamentoAnual,
        series,
      };
    }

    const series = availableYears.map((year) => {
      let metaIdeal = 0;
      let metaReal = 0;
      for (let m = 1; m <= 12; m++) {
        const k = toYearMonthKey(year, m);
        const ideal = metaSchedule.get(k);
        if (ideal != null) metaIdeal += ideal;
        metaReal += metaRealByScheduleKey.get(k) ?? ideal ?? 0;
      }
      return {
        label: String(year),
        metaIdeal,
        metaReal,
        faturado: faturamentoPorAno[year] || 0,
      };
    });
    return {
      periodLabel: resumoPeriodLabel,
      metaIdeal: series.reduce((a, r) => a + r.metaIdeal, 0),
      metaReal: series.reduce((a, r) => a + r.metaReal, 0),
      faturado: faturamentoTotalTodosAnos,
      series,
    };
  }, [
    isAllYears,
    selectedMonth,
    safeSelectedYear,
    resumoPeriodLabel,
    metaSchedule,
    metaRealPorMes,
    faturamentoPorMes,
    faturamentoAnual,
    availableYears,
    metaRealByScheduleKey,
    faturamentoPorAno,
    faturamentoTotalTodosAnos,
  ]);

  const resumoProdFat = useMemo((): ContratoResumoProdFat => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      const start = Math.max(0, idx - 5);
      const series = Array.from({ length: idx - start + 1 }, (_, i) => {
        const mi = start + i;
        return {
          label: MESES[mi],
          producao: producaoPorMes[mi] || 0,
          faturamento: faturamentoPorMes[mi] || 0,
        };
      });
      const producao = producaoPorMes[idx] || 0;
      const faturamento = faturamentoPorMes[idx] || 0;
      return {
        periodLabel: resumoPeriodLabel,
        producao,
        faturamento,
        delta: producao - faturamento,
        series,
      };
    }
    if (!isAllYears) {
      const series = MESES.map((label, i) => ({
        label,
        producao: producaoPorMes[i] || 0,
        faturamento: faturamentoPorMes[i] || 0,
      }));
      const producao = producaoPorAno[safeSelectedYear] || 0;
      const faturamento = faturamentoAnual;
      return {
        periodLabel: resumoPeriodLabel,
        producao,
        faturamento,
        delta: producao - faturamento,
        series,
      };
    }
    const series = availableYears.map((year) => ({
      label: String(year),
      producao: producaoPorAno[year] || 0,
      faturamento: faturamentoPorAno[year] || 0,
    }));
    const producao = series.reduce((a, r) => a + r.producao, 0);
    const faturamento = series.reduce((a, r) => a + r.faturamento, 0);
    return {
      periodLabel: resumoPeriodLabel,
      producao,
      faturamento,
      delta: producao - faturamento,
      series,
    };
  }, [
    isAllYears,
    selectedMonth,
    resumoPeriodLabel,
    producaoPorMes,
    faturamentoPorMes,
    producaoPorAno,
    safeSelectedYear,
    faturamentoAnual,
    availableYears,
    faturamentoPorAno,
  ]);

  const resumoGastoTeto = useMemo((): ContratoResumoGastoTeto => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      return {
        periodLabel: resumoPeriodLabel,
        gastos: gastosOperacionaisPorMes[idx] || 0,
        teto: tetoOrcamentarioPorMes[idx] || 0,
        loading: gastosOperacionaisCarregando || loadingTetoOrcamentario,
      };
    }
    if (!isAllYears) {
      const gastos = gastosOperacionaisPorMes.reduce((a, v) => a + (v || 0), 0);
      const tetoMes = tetoOrcamentarioPorMes.reduce<number>((sum, v) => sum + (v ?? 0), 0);
      const teto = tetoOrcamentarioPorAno[safeSelectedYear] ?? tetoMes;
      return {
        periodLabel: resumoPeriodLabel,
        gastos,
        teto: teto || 0,
        loading: gastosOperacionaisCarregando || loadingTetoOrcamentario,
      };
    }
    const gastos = availableYears.reduce((a, y) => a + (gastosOperacionaisPorAno[y] || 0), 0);
    const teto = availableYears.reduce((a, y) => a + (tetoOrcamentarioPorAno[y] || 0), 0);
    return {
      periodLabel: resumoPeriodLabel,
      gastos,
      teto,
      loading: gastosOperacionaisCarregando || loadingTetoOrcamentario,
    };
  }, [
    isAllYears,
    selectedMonth,
    resumoPeriodLabel,
    gastosOperacionaisPorMes,
    tetoOrcamentarioPorMes,
    gastosOperacionaisCarregando,
    loadingTetoOrcamentario,
    tetoOrcamentarioPorAno,
    safeSelectedYear,
    availableYears,
    gastosOperacionaisPorAno,
  ]);

  // Faturamento filtrado por ano e mês (para exibição nas tabelas)
  const filteredBillings = useMemo(() => {
    const rows = billings.filter((b) => {
      const d = parseDateSafe(b.issueDate);
      if (!d) return false;
      if (!isAllYears && d.getFullYear() !== selectedYear) return false;
      if (selectedMonth !== 0 && d.getMonth() + 1 !== selectedMonth) return false; // JS month 0-11

      if (!billingMatchesSearchTerm(b, searchTermBillings)) return false;

      const osTerm = filterBillingOsSe.trim().toLowerCase();
      if (osTerm && !(b.serviceOrder || '').toLowerCase().includes(osTerm)) return false;

      const nfTerm = filterBillingInvoice.trim().toLowerCase();
      if (nfTerm && !(b.invoiceNumber || '').toLowerCase().includes(nfTerm)) return false;

      const grossTerm = filterBillingGross.trim();
      if (grossTerm) {
        const grossFormatted = formatCurrencyInput(b.grossValue).toLowerCase();
        const grossNumericTerm = parseCurrencyInput(grossTerm);
        const matchesFormatted = grossFormatted.includes(grossTerm.toLowerCase().replace('r$', '').trim());
        const matchesNumeric = grossNumericTerm > 0 && Math.abs(b.grossValue - grossNumericTerm) < 0.009;
        if (!matchesFormatted && !matchesNumeric) return false;
      }

      return true;
    });

    return [...rows].sort((a, b) => {
      const ta = parseDateSafe(a.issueDate)?.getTime() ?? 0;
      const tb = parseDateSafe(b.issueDate)?.getTime() ?? 0;
      if (tb !== ta) return tb - ta;
      const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (cb !== ca) return cb - ca;
      return b.id.localeCompare(a.id);
    });
  }, [billings, isAllYears, selectedYear, selectedMonth, searchTermBillings, filterBillingOsSe, filterBillingInvoice, filterBillingGross]);

  // Lista respeita os filtros de status; "Todos" mostra inclusive OS 100% faturadas.
  const filteredPleitos = useMemo(() => {
    const statusFilterForcesAllYears =
      filterOsStatusFat === 'Faturado 100%' || filterOsStatus === 'Pleiteado 100%';

    let result = allPleitos.filter((p) => {
      if (isPleitoHistorico(p)) return false;

      // Filtros 100% varrem todos os anos (igual ao comportamento anterior).
      if (statusFilterForcesAllYears) return true;

      const monthNum = p.creationMonth ? parseInt(String(p.creationMonth).replace(/\D/g, '') || '0', 10) : null;
      const year = p.creationYear ?? getDateYear(p.startDate);
      if (!isAllYears && (year === null || year !== selectedYear)) return false;
      if (selectedMonth === 0) return true;
      if (monthNum === null && p.startDate) return getDateMonth(p.startDate) === selectedMonth;
      return monthNum === selectedMonth;
    });

    if (filterOsStatus) {
      result = result.filter(
        (p) => getOsStatus(p, billingsForOs, allPleitos) === filterOsStatus
      );
    }
    if (filterOsStatusFat) {
      result = result.filter(
        (p) => getOsStatusFaturamento(p, billingsForOs) === filterOsStatusFat
      );
    }

    if (searchTermPleitos.trim()) {
      const q = searchTermPleitos.trim();
      result = result.filter((p) => pleitoMatchesSearchTerm(p, q));
      result = [...result].sort((a, b) => {
        const ra = osSeSearchRank(a.divSe, q);
        const rb = osSeSearchRank(b.divSe, q);
        if (ra !== rb) return ra - rb;
        return compareOsSeNatural(a.divSe, b.divSe);
      });
    }

    return result;
  }, [
    allPleitos,
    billingsForOs,
    isAllYears,
    selectedYear,
    selectedMonth,
    filterOsStatus,
    filterOsStatusFat,
    searchTermPleitos,
  ]);

  const hasActivePleitosFilter = Boolean(filterOsStatus || filterOsStatusFat);
  const hasActiveProductionFilter = Boolean(filterProductionOsSe.trim() || filterProductionResponsible.trim());
  const hasActiveBillingFilter = Boolean(
    filterBillingOsSe.trim() || filterBillingInvoice.trim() || filterBillingGross.trim()
  );

  const osResumoTotals = useMemo(() => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      return {
        totalOrcado: valorOrcadoPorMes[idx] || 0,
        totalPleiteado: pleitosPorMes[idx] || 0,
        totalFaturado: faturamentoPorMes[idx] || 0,
      };
    }

    if (!isAllYears) {
      return {
        totalOrcado: valorOrcadoPorAno[safeSelectedYear] || 0,
        totalPleiteado: pleitosPorAno[safeSelectedYear] || 0,
        totalFaturado: faturamentoPorAno[safeSelectedYear] || faturamentoAnual,
      };
    }

    const osRows = allPleitos.filter((p) => !isPleitoHistorico(p));
    let totalOrcado = 0;
    let totalPleiteado = 0;
    let totalFaturado = 0;
    const seenOs = new Set<string>();

    for (const p of osRows) {
      totalOrcado += parseBudgetToNumberSafe(p.budget);
      const key = (p.divSe || '').trim().toLowerCase() || p.id;
      if (seenOs.has(key)) continue;
      seenOs.add(key);
      totalPleiteado += sumOsPleiteadoTotal(allPleitos, p.divSe);
      totalFaturado += getOsFaturamentoAcumulado(p, billingsForOs);
    }

    return { totalOrcado, totalPleiteado, totalFaturado };
  }, [
    isAllYears,
    selectedMonth,
    valorOrcadoPorMes,
    pleitosPorMes,
    faturamentoPorMes,
    valorOrcadoPorAno,
    pleitosPorAno,
    faturamentoPorAno,
    safeSelectedYear,
    faturamentoAnual,
    allPleitos,
    billingsForOs,
  ]);

  const resumoProgresso = useMemo(() => {
    if (!isAllYears && selectedMonth > 0) {
      const idx = selectedMonth - 1;
      const key = toYearMonthKey(safeSelectedYear, selectedMonth);
      const metaIdeal = metaSchedule.get(key);
      const metaReal = metaRealPorMes[idx];
      const total =
        metaReal != null && metaReal > 0
          ? metaReal
          : metaIdeal != null && metaIdeal > 0
            ? metaIdeal
            : valorOrcadoPorMes[idx] || 0;
      return {
        title: 'Progresso',
        billed: faturamentoPorMes[idx] || 0,
        total,
      };
    }

    if (!isAllYears) {
      return {
        title: 'Progresso',
        billed: faturamentoPorAno[faturamentoChartsYear] ?? faturamentoAnual,
        total: valorAnualPorAno[faturamentoChartsYear] ?? valorAnualAjustado ?? 0,
      };
    }

    return {
      title: 'Progresso',
      billed: faturamentoTotalTodosAnos,
      total: valorMaisAditivosTotal,
    };
  }, [
    isAllYears,
    selectedMonth,
    safeSelectedYear,
    metaSchedule,
    metaRealPorMes,
    valorOrcadoPorMes,
    faturamentoPorMes,
    faturamentoChartsYear,
    faturamentoAnual,
    faturamentoPorAno,
    valorAnualPorAno,
    valorAnualAjustado,
    faturamentoTotalTodosAnos,
    valorMaisAditivosTotal,
  ]);

  /** Visão geral do topo do Resumo: valor, faturado, saldo, a empenhar, OS e faturamento mensal x meta. */
  const resumoVisaoGeral = useMemo((): ContratoVisaoGeral => {
    const osRows = allPleitos.filter((p) => !isPleitoHistorico(p));
    const vistas = new Set<string>();
    let empenhado = 0;
    let osAtivas = 0;
    let osFinalizadas = 0;
    for (const p of osRows) {
      const chave = (p.divSe || '').trim().toLowerCase() || p.id;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      empenhado += parseBudgetToNumberSafe(p.budget);
      osAtivas += 1;
      if (isOsConcluida(p, billingsForOs)) osFinalizadas += 1;
    }
    const hoje = new Date();
    const anoAtual = hoje.getFullYear();
    const mesAtual = hoje.getMonth();
    const meses = MESES.map((label, i) => {
      const meta = metaRealPorMes[i] ?? metaSchedule.get(toYearMonthKey(safeSelectedYear, i + 1)) ?? 0;
      const decorrido = safeSelectedYear < anoAtual || (safeSelectedYear === anoAtual && i <= mesAtual);
      const faturadoMes = faturamentoPorMes[i] || 0;
      const eMesAtual = safeSelectedYear === anoAtual && i === mesAtual;
      // O mês só entra no gráfico se coincide com a vigência do contrato.
      const vigente = contractVigenciaDates
        ? new Date(safeSelectedYear, i + 1, 0, 23, 59, 59).getTime() >= contractVigenciaDates.start.getTime() &&
          new Date(safeSelectedYear, i, 1).getTime() <= contractVigenciaDates.end.getTime()
        : true;
      return {
        label,
        vigente,
        faturado: faturadoMes,
        meta: Number(meta) || 0,
        // Previsão (produção do mês) ainda não faturada, só no mês corrente.
        previsao: eMesAtual ? Math.max(0, (producaoPorMes[i] || 0) - faturadoMes) : 0,
        decorrido,
      };
    });
    return {
      valorContratual: valorMaisAditivosTotal,
      faturado: faturamentoTotalTodosAnos,
      empenhado,
      osFinalizadas,
      osAtivas,
      ano: safeSelectedYear,
      meses,
    };
  }, [
    allPleitos,
    billingsForOs,
    contract,
    faturamentoPorMes,
    faturamentoTotalTodosAnos,
    metaRealPorMes,
    metaSchedule,
    producaoPorMes,
    safeSelectedYear,
    valorMaisAditivosTotal,
    contractVigenciaDates,
  ]);

  const resumoAlertas = useMemo((): ContratoResumoAlerta[] => {
    const list: ContratoResumoAlerta[] = [];
    const { faturado, pendente } = resumoPeriodoFatPendente;
    if (pendente > 0 && faturado === 0) {
      list.push({
        id: 'sem-fat',
        tone: 'warn',
        title: 'Sem faturamento no período',
        detail: `Há ${formatCurrency(pendente)} pendente de faturamento (orçado − faturado).`,
      });
    } else if (pendente > faturado && pendente > 0) {
      list.push({
        id: 'pendente-alto',
        tone: 'warn',
        title: 'Pendente acima do faturado',
        detail: `Pendente ${formatCurrency(pendente)} vs faturado ${formatCurrency(faturado)} no filtro.`,
      });
    }

    if (resumoMetaVsReal.metaReal > 0 && resumoMetaVsReal.faturado < resumoMetaVsReal.metaReal * 0.85) {
      list.push({
        id: 'abaixo-meta',
        tone: 'danger',
        title: 'Abaixo da meta real',
        detail: `Faturado ${formatCurrency(resumoMetaVsReal.faturado)} ante meta real ${formatCurrency(resumoMetaVsReal.metaReal)}.`,
      });
    }

    if (resumoProdFat.delta > 0) {
      list.push({
        id: 'prod-fat',
        tone: 'info',
        title: 'Produção acima do faturamento',
        detail: `Diferença de ${formatCurrency(resumoProdFat.delta)} (Prod. − Fat.) no período.`,
      });
    }

    const teto = resumoGastoTeto.teto;
    const gastos = Math.abs(resumoGastoTeto.gastos);
    if (teto > 0) {
      const pct = (gastos / teto) * 100;
      if (pct >= 100) {
        list.push({
          id: 'teto-estouro',
          tone: 'danger',
          title: 'Gastos acima do teto',
          detail: `${pct.toFixed(0)}% do teto utilizado (${formatCurrency(gastos)} / ${formatCurrency(teto)}).`,
        });
      } else if (pct >= 90) {
        list.push({
          id: 'teto-alerta',
          tone: 'warn',
          title: 'Gastos próximos do teto',
          detail: `${pct.toFixed(0)}% do teto utilizado no período.`,
        });
      }
    }

    const osGapPleito = Math.max(0, osResumoTotals.totalOrcado - osResumoTotals.totalPleiteado);
    if (osGapPleito > 0 && osResumoTotals.totalOrcado > 0) {
      list.push({
        id: 'os-pleito',
        tone: 'info',
        title: 'Há valor ainda não pleiteado',
        detail: `${formatCurrency(osGapPleito)} entre orçado e pleiteado nas OS.`,
      });
    }

    return list.slice(0, 5);
  }, [
    resumoPeriodoFatPendente,
    resumoMetaVsReal,
    resumoProdFat,
    resumoGastoTeto,
    osResumoTotals,
  ]);

  /** Alerta principal no header (prioriza perigo / aviso). */
  const headerAlerta = useMemo(() => {
    return (
      resumoAlertas.find((a) => a.tone === 'danger') ??
      resumoAlertas.find((a) => a.tone === 'warn') ??
      null
    );
  }, [resumoAlertas]);

  const clearPleitosFilters = () => {
    setFilterOsStatus('');
    setFilterOsStatusFat('');
  };

  const clearProductionFilters = () => {
    setFilterProductionOsSe('');
    setFilterProductionResponsible('');
  };

  const clearBillingFilters = () => {
    setFilterBillingOsSe('');
    setFilterBillingInvoice('');
    setFilterBillingGross('');
  };

  useEffect(() => {
    setPleitosListPage(1);
  }, [
    searchTermPleitos,
    filterOsStatus,
    filterOsStatusFat,
    selectedYear,
    selectedMonth,
  ]);

  useEffect(() => {
    setProductionListPage(1);
  }, [
    searchTermProduction,
    filterProductionOsSe,
    filterProductionResponsible,
    selectedYear,
    selectedMonth,
  ]);

  useEffect(() => {
    setBillingsListPage(1);
  }, [
    searchTermBillings,
    filterBillingOsSe,
    filterBillingInvoice,
    filterBillingGross,
    selectedYear,
    selectedMonth,
  ]);

  const displayedPleitos = useMemo(() => {
    const start = (pleitosListPage - 1) * LIST_DISPLAY_LIMIT;
    return filteredPleitos.slice(start, start + LIST_DISPLAY_LIMIT);
  }, [filteredPleitos, pleitosListPage]);

  const pleitosListRange = useMemo(
    () => getCadastroListRange(pleitosListPage, LIST_DISPLAY_LIMIT, filteredPleitos.length),
    [pleitosListPage, filteredPleitos.length]
  );

  const displayedProductions = useMemo(() => {
    const start = (productionListPage - 1) * LIST_DISPLAY_LIMIT;
    return filteredProductions.slice(start, start + LIST_DISPLAY_LIMIT);
  }, [filteredProductions, productionListPage]);

  const productionListRange = useMemo(
    () => getCadastroListRange(productionListPage, LIST_DISPLAY_LIMIT, filteredProductions.length),
    [productionListPage, filteredProductions.length]
  );

  const displayedBillings = useMemo(() => {
    const start = (billingsListPage - 1) * LIST_DISPLAY_LIMIT;
    return filteredBillings.slice(start, start + LIST_DISPLAY_LIMIT);
  }, [filteredBillings, billingsListPage]);

  const billingsListRange = useMemo(
    () => getCadastroListRange(billingsListPage, LIST_DISPLAY_LIMIT, filteredBillings.length),
    [billingsListPage, filteredBillings.length]
  );

  const generatedPleitosForIds = useMemo(
    () => allPleitos.filter((p) => isGeneratedPleito(p)),
    [allPleitos]
  );

  const pleitoDisplayIds = useMemo(
    () => buildDisplayIdMap(generatedPleitosForIds),
    [generatedPleitosForIds]
  );

  const billingDisplayIds = useMemo(() => buildDisplayIdMap(billings), [billings]);
  const {
    rowActionMenu: pleitoRowActionMenu,
    rowForActionMenu: pleitoRowForActionMenu,
    toggleRowActionMenu: togglePleitoRowActionMenu,
    closeRowActionMenu: closePleitoRowActionMenu,
    isRowMenuOpen: isPleitoRowMenuOpen,
  } = useRowActionMenu(displayedPleitos);
  const {
    rowActionMenu: billingRowActionMenu,
    rowForActionMenu: billingRowForActionMenu,
    toggleRowActionMenu: toggleBillingRowActionMenu,
    closeRowActionMenu: closeBillingRowActionMenu,
    isRowMenuOpen: isBillingRowMenuOpen,
  } = useRowActionMenu(displayedBillings);
  const visiblePleitoIds = useMemo(() => displayedPleitos.map((p) => p.id), [displayedPleitos]);
  const allVisibleSelected = visiblePleitoIds.length > 0 && visiblePleitoIds.every((id) => selectedForPleito.has(id));
  const someVisibleSelected = visiblePleitoIds.some((id) => selectedForPleito.has(id));

  const visibleBillingIds = useMemo(() => displayedBillings.map((b) => b.id), [displayedBillings]);
  const allVisibleBillingsSelected =
    visibleBillingIds.length > 0 && visibleBillingIds.every((id) => selectedForBilling.has(id));
  const someVisibleBillingsSelected = visibleBillingIds.some((id) => selectedForBilling.has(id));

  const toggleSelectAllVisibleBillings = (checked: boolean) => {
    if (checked) {
      setSelectedForBilling((prev) => {
        const next = new Set(prev);
        visibleBillingIds.forEach((id) => next.add(id));
        return next;
      });
      return;
    }
    setSelectedForBilling((prev) => {
      const next = new Set(prev);
      visibleBillingIds.forEach((id) => next.delete(id));
      return next;
    });
  };

  const toggleBillingSelectionMenu = (button: HTMLButtonElement) => {
    setBillingSelectionMenu((prev) => {
      if (prev) return null;
      const coords = computeRowActionMenuPosition(
        button.getBoundingClientRect(),
        ROW_ACTION_MENU_WIDTH_PX
      );
      return { rowId: 'billing-selection-toolbar', ...coords };
    });
  };

  useEffect(() => {
    if (selectedForBilling.size === 0) setBillingSelectionMenu(null);
  }, [selectedForBilling.size]);

  useEffect(() => {
    if (!billingSelectionMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBillingSelectionMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [billingSelectionMenu]);

  const contractTablesRerenderKey = useMemo(
    () => [filteredPleitos, filteredBillings, productions],
    [filteredPleitos, filteredBillings, productions]
  );

  useContractTableColumnCustomizer(containerRef, 'contracts:detail', contractTablesRerenderKey);

  const handleBillingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    const gross = parseCurrencyInput(billingForm.grossValue);
    const net = parseCurrencyInput(billingForm.netValue);
    if (!billingForm.issueDate || !billingForm.invoiceNumber.trim()) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }
    if (gross === 0) {
      toast.error('Valor bruto é obrigatório');
      return;
    }
    if (net === 0) {
      toast.error('Valor líquido é obrigatório');
      return;
    }
    const erroMedicao = validarMedicao(billingMedicao);
    if (erroMedicao) {
      toast.error(erroMedicao);
      return;
    }
    if (selectedBillingPleitoSaldo != null && gross > selectedBillingPleitoSaldo + 0.01) {
      toast.error(`Valor bruto excede o saldo do pleito (${formatCurrency(selectedBillingPleitoSaldo)})`);
      return;
    }
    if (
      !billingForm.pleitoId.trim() &&
      selectedBillingOsRestante != null &&
      gross > selectedBillingOsRestante + 0.01
    ) {
      toast.error(
        `Valor bruto excede o restante a faturar da OS (${formatCurrency(selectedBillingOsRestante)})`
      );
      return;
    }
    createBillingMutation.mutate({
      issueDate: billingForm.issueDate,
      invoiceNumber: billingForm.invoiceNumber.trim(),
      serviceOrder: billingForm.serviceOrder.trim(),
      pleitoId: billingForm.pleitoId.trim() || undefined,
      grossValue: gross,
      netValue: net,
      ...medicaoParaApi(billingMedicao)
    });
  };

  const openOsFaturarSemPleitoModal = (osList: ContractPleito[]) => {
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    const aptas = osList.filter((os) => {
      const restante = getOsRestanteFaturar(os, billings);
      return restante != null && restante >= 0.005;
    });
    if (aptas.length === 0) {
      toast.error('Nenhuma OS selecionada possui saldo para faturar.');
      return;
    }
    setOsFaturarTargets(aptas);
    setOsFaturarMedicao(MEDICAO_VAZIA);
    setOsFaturarMode('saldo');
    setOsFaturarInvoice('');
    setOsFaturarPartial('');
    setShowOsFaturarModal(true);
  };

  const openBillingForOs = (os: ContractPleito) => {
    openOsFaturarSemPleitoModal([os]);
  };

  const handleFaturarOsSelecionadas = () => {
    const ids = Array.from(selectedForPleito);
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma OS.');
      return;
    }
    const list = ids
      .map((id) => pleitos.find((p) => p.id === id) || allPleitos.find((p) => p.id === id))
      .filter((p): p is ContractPleito => !!p);
    openOsFaturarSemPleitoModal(list);
  };

  const osFaturarPartialMax =
    osFaturarTargets.length === 1 ? getOsRestanteFaturar(osFaturarTargets[0], billings) : null;

  const confirmOsFaturarSemPleito = async () => {
    if (osFaturarTargets.length === 0) {
      toast.error('Nenhuma OS selecionada possui saldo para faturar.');
      return;
    }
    const invoice = osFaturarInvoice.trim();
    if (!invoice) {
      toast.error('Informe o número da nota fiscal.');
      return;
    }
    const erroMedicao = validarMedicao(osFaturarMedicao);
    if (erroMedicao) {
      toast.error(erroMedicao);
      return;
    }
    const isParcial = osFaturarMode === 'parcial';
    if (isParcial && osFaturarTargets.length !== 1) {
      toast.error('Para faturar valor parcial, selecione apenas uma OS por vez.');
      return;
    }

    let valorParcial = 0;
    if (isParcial) {
      valorParcial = parseCurrencyInput(osFaturarPartial);
      if (valorParcial <= 0) {
        toast.error('Informe um valor parcial válido.');
        return;
      }
      const maxSaldo = getOsRestanteFaturar(osFaturarTargets[0], billings) ?? 0;
      if (valorParcial > maxSaldo + 0.01) {
        toast.error(`O valor não pode exceder o restante a faturar (${formatCurrency(maxSaldo)}).`);
        return;
      }
    }

    const issueDate = toInputDate(new Date());
    const targets = isParcial ? [osFaturarTargets[0]] : osFaturarTargets;

    setIsSavingOsFaturar(true);
    try {
      // Conta o que foi realmente gravado: sem nenhum lançamento, não mostra sucesso.
      let gravados = 0;
      await Promise.all(
        targets.map(async (os) => {
          const restante = getOsRestanteFaturar(os, billings) ?? 0;
          const gross = isParcial ? valorParcial : restante;
          // Qualquer valor acima de zero é faturável (inclusive R$ 0,01); só ignora OS sem saldo.
          if (!(gross >= 0.005)) return;
          const net = usesUnbBillingNetFactor
            ? Math.round(gross * BILLING_NET_FROM_GROSS_RATE * 100) / 100
            : gross;
          await api.post(`/contracts/${contractId}/billings`, {
            issueDate,
            invoiceNumber: invoice,
            serviceOrder: (os.divSe || '').trim(),
            grossValue: gross,
            netValue: net,
            ...medicaoParaApi(osFaturarMedicao),
          });
          gravados += 1;
        })
      );
      if (gravados === 0) {
        toast.error('Nenhum faturamento foi lançado: as OSs selecionadas não têm saldo a faturar.');
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] }),
        queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] }),
      ]);
      setShowOsFaturarModal(false);
      setOsFaturarTargets([]);
      setOsFaturarInvoice('');
      setOsFaturarPartial('');
      setOsFaturarMedicao(MEDICAO_VAZIA);
      toast.success(
        isParcial
          ? `OS faturada parcialmente (${formatCurrency(valorParcial)}) com NF ${invoice}.`
          : `${gravados} OS faturada(s) com NF ${invoice}.`
      );
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Não foi possível faturar a(s) OS selecionada(s).'
      );
    } finally {
      setIsSavingOsFaturar(false);
    }
  };

  const handleBillingEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditContrato) {
      toast.error('Você não tem permissão para editar no módulo Contratos.');
      return;
    }
    if (!selectedBilling) return;
    const gross = parseCurrencyInput(billingEditForm.grossValue);
    const net = parseCurrencyInput(billingEditForm.netValue);
    if (!billingEditForm.issueDate || !billingEditForm.invoiceNumber.trim()) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }
    if (gross === 0) {
      toast.error('Valor bruto é obrigatório');
      return;
    }
    if (net === 0) {
      toast.error('Valor líquido é obrigatório');
      return;
    }
    const erroMedicao = validarMedicao(billingEditMedicao);
    if (erroMedicao) {
      toast.error(erroMedicao);
      return;
    }
    updateBillingMutation.mutate({
      id: selectedBilling.id,
      data: {
        issueDate: billingEditForm.issueDate,
        invoiceNumber: billingEditForm.invoiceNumber.trim(),
        serviceOrder: billingEditForm.serviceOrder.trim(),
        grossValue: gross,
        netValue: net,
        ...medicaoParaApi(billingEditMedicao)
      }
    });
  };

  const handleProductionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    const value = parseCurrencyInput(productionForm.weeklyProductionValue);
    const responsiblePerson =
      productionForm.responsiblePerson.trim() || defaultProductionResponsiblePerson;
    if (!responsiblePerson) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }
    if (value < 0) {
      toast.error('Valor da produção semanal inválido');
      return;
    }
    const fillingDate = productionForm.fillingDate || toInputDate(new Date());
    createProductionMutation.mutate({
      fillingDate,
      divSe: productionForm.divSe.trim(),
      weeklyProductionValue: value,
      responsiblePerson,
    });
  };

  const handleProductionEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditContrato) {
      toast.error('Você não tem permissão para editar no módulo Contratos.');
      return;
    }
    if (!selectedProduction) return;
    const value = parseCurrencyInput(productionEditForm.weeklyProductionValue);
    if (!productionEditForm.responsiblePerson.trim()) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }
    if (value < 0) {
      toast.error('Valor da produção semanal inválido');
      return;
    }
    updateProductionMutation.mutate({
      id: selectedProduction.id,
      data: {
        fillingDate: productionEditForm.fillingDate || toInputDate(selectedProduction.fillingDate),
        divSe: productionEditForm.divSe.trim(),
        weeklyProductionValue: value,
        responsiblePerson: productionEditForm.responsiblePerson.trim()
      }
    });
  };

  const gerarPleitoMutation = useMutation({
    mutationFn: async (items: { id: string; billingRequest: number; generatedByPleitear100?: boolean }[]) => {
      const now = new Date();
      const creationMonth = String(now.getMonth() + 1).padStart(2, '0');
      const creationYear = now.getFullYear();
      await Promise.all(
        items.map(async ({ id, billingRequest }) => {
          const source = pleitos.find((p) => p.id === id);
          if (!source) return;
          await api.post(`/contracts/${contractId}/pleitos`, {
            serviceOrderId: (source as { serviceOrderId?: string }).serviceOrderId,
            creationMonth,
            creationYear,
            startDate: source.startDate,
            endDate: source.endDate,
            budgetStatus: source.budgetStatus,
            folderNumber: source.folderNumber,
            lot: source.lot,
            divSe: source.divSe,
            location: source.location,
            unit: source.unit,
            serviceDescription: source.serviceDescription,
            budget: source.budget,
            executionStatus: source.executionStatus,
            billingStatus: 'nao-pago',
            billingRequest: billingRequest.toFixed(2),
            invoiceNumber: null,
            budgetAmount1: source.budgetAmount1,
            budgetAmount2: source.budgetAmount2,
            budgetAmount3: source.budgetAmount3,
            budgetAmount4: source.budgetAmount4,
            pv: source.pv,
            ipi: source.ipi,
            reportsBilling: PLEITO_HISTORY_MARKER,
            engineer: source.engineer,
            supervisor: source.supervisor
          });
        })
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
      const dataForResumo = variables.map(({ id, billingRequest }) => {
        const p = pleitos.find((x) => x.id === id)!;
        const orc = p.budget ? Number(p.budget) : 0;
        const pct = orc > 0 ? (billingRequest / orc) * 100 : 0;
        return { pleito: p, valorPleiteado: billingRequest, pctOrcamento: pct };
      });
      setPleitoGeradoData(dataForResumo);
      setShowPleitoValoresModal(false);
      setShowPleitoResumoModal(true);
      setSelectedForPleito(new Set());
      setValorPleiteado({});
      setPleitoValorInput({});
      toast.success('Pleito gerado com sucesso!');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao gerar pleito');
    }
  });

  const deletePleitosSelecionadosMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(
        ids.map((id) =>
          api.delete(`/pleitos/${id}`, { params: { excluirOrdemServico: true } })
        )
      );
    },
    onSuccess: (_data, ids) => {
      queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
      queryClient.invalidateQueries({ queryKey: ['pleitos'] });
      queryClient.invalidateQueries({ queryKey: ['pleitos-divse-list'] });
      setSelectedForPleito(new Set());
      setSelectedPleitoId((prev) => (prev && ids.includes(prev) ? null : prev));
      toast.success(
        ids.length === 1 ? 'Ordem de serviço excluída.' : `${ids.length} ordens de serviço excluídas.`
      );
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message || 'Erro ao excluir ordens de serviço');
    }
  });

  const handleExcluirPleitosSelecionados = () => {
    if (!canDeleteOs) {
      toast.error('Você não tem permissão para excluir ordem de serviço.');
      return;
    }
    const ids = Array.from(selectedForPleito).filter((id) => pleitos.some((p) => p.id === id));
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma ordem de serviço.');
      return;
    }
    if (
      !window.confirm(
        `Excluir ${ids.length} ordem(ns) de serviço selecionada(s)? Esta ação não pode ser desfeita.`
      )
    ) {
      return;
    }
    deletePleitosSelecionadosMutation.mutate(ids);
  };

  const toggleOsSelectionMenu = (button: HTMLButtonElement) => {
    setOsSelectionMenu((prev) => {
      if (prev) return null;
      const coords = computeRowActionMenuPosition(
        button.getBoundingClientRect(),
        ROW_ACTION_MENU_WIDTH_PX
      );
      return { rowId: 'os-selection-toolbar', ...coords };
    });
  };

  useEffect(() => {
    if (selectedForPleito.size === 0) setOsSelectionMenu(null);
  }, [selectedForPleito.size]);

  useEffect(() => {
    if (!osSelectionMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOsSelectionMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [osSelectionMenu]);

  const getSelectedOsPleiteadas100 = (ids: string[]): ContractPleito[] =>
    ids
      .map((id) => pleitos.find((x) => x.id === id))
      .filter((p): p is ContractPleito => !!p && isOsPleiteada100(p, allPleitos));

  const handleGerarPleito = () => {
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    const ids = Array.from(selectedForPleito);
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma ordem de serviço para gerar o pleito.');
      return;
    }
    const jaPleiteadas = getSelectedOsPleiteadas100(ids);
    if (jaPleiteadas.length > 0) {
      const labels = jaPleiteadas.map((p) => p.divSe || p.id).join(', ');
      toast.error(`OS já pleiteada(s) 100%: ${labels}. Desmarque para continuar.`);
      return;
    }
    setShowPleitoValoresModal(true);
  };

  const handleGerarPleitoParaOs = (pleitoId: string) => {
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    if (getSelectedOsPleiteadas100([pleitoId]).length > 0) {
      toast.error('Esta OS já está 100% pleiteada.');
      return;
    }
    setSelectedForPleito(new Set([pleitoId]));
    setShowPleitoValoresModal(true);
  };

  const handleExcluirPleitoOs = (pleito: ContractPleito) => {
    if (!canDeleteOs) {
      toast.error('Você não tem permissão para excluir ordem de serviço.');
      return;
    }
    const label = formatOsSePastaOrDash(pleito.divSe, pleito.folderNumber);
    if (
      !window.confirm(
        `Excluir a ordem de serviço ${label}? Esta ação não pode ser desfeita.`
      )
    ) {
      return;
    }
    deletePleitosSelecionadosMutation.mutate([pleito.id]);
  };

  const handleRemoverFaturamento = (billing: ContractBilling) => {
    closeBillingRowActionMenu();
    if (!window.confirm('Excluir este faturamento?')) {
      return;
    }
    deleteBillingMutation.mutate(billing.id);
  };

  const handleRemoverFaturamentosSelecionados = () => {
    const ids = Array.from(selectedForBilling).filter((id) => billings.some((b) => b.id === id));
    if (ids.length === 0) {
      toast.error('Selecione ao menos um faturamento.');
      return;
    }
    if (
      !window.confirm(
        ids.length === 1
          ? 'Excluir o faturamento selecionado?'
          : `Excluir ${ids.length} faturamentos selecionados?`
      )
    ) {
      return;
    }
    setBillingSelectionMenu(null);
    deleteBillingMutation.mutate(ids);
  };

  const handleEditarPleitoOs = (pleito: ContractPleito) => {
    if (!canEditContrato) {
      toast.error('Você não tem permissão para editar no módulo Contratos.');
      return;
    }
    closePleitoRowActionMenu();
    setPleitoToEdit({ ...(pleito as unknown as PleitoFormData), id: pleito.id });
  };

  const handleVisualizarPleito = () => {
    const ids = Array.from(selectedForPleito);
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma ordem de serviço para visualizar o pleito.');
      return;
    }
    setOsSelectionMenu(null);
    setShowVisualizarPleitoModal(true);
  };

  const handleGerarCronogramaMensal = () => {
    const ids = Array.from(selectedForPleito);
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma ordem de serviço para gerar o cronograma.');
      return;
    }
    setOsSelectionMenu(null);
    setShowCronogramaMensalModal(true);
  };

  const handleExportOsExcel = () => {
    if (filteredPleitos.length === 0) {
      toast.error('Não há ordens de serviço para exportar.');
      return;
    }
    try {
      const contractSlug = contract?.number?.replace(/[^\w-]+/g, '_') || contractId.slice(0, 8);
      exportPleitosOsToXlsx(
        filteredPleitos as PleitoOsExportRow[],
        billingsForOs,
        `ordens-servico-${contractSlug}`
      );
      toast.success(`${filteredPleitos.length} ordem(ns) exportada(s) para Excel.`);
      setShowOsExportModal(false);
    } catch {
      toast.error('Erro ao exportar para Excel.');
    }
  };

  const handleExportFaturamentoExcel = () => {
    if (filteredBillings.length === 0) {
      toast.error('Não há faturamentos para exportar.');
      return;
    }
    try {
      const contractSlug = contract?.number?.replace(/[^\w-]+/g, '_') || contractId.slice(0, 8);
      exportContractBillingsToXlsx(
        filteredBillings.map((b) => {
          const liquidoMissing = isNetValueMissing(b);
          return {
            id: b.id,
            displayId: formatDisplayId(billingDisplayIds, b.id),
            osSe: formatOsSePastaOrDash(b.serviceOrder, folderForDivSe(allPleitos, b.serviceOrder)),
            pleitoLabel: b.pleitoId ? formatDisplayId(pleitoDisplayIds, b.pleitoId) : '—',
            invoiceNumber: (b.invoiceNumber || '').trim() || '—',
            issueDateLabel: formatDate(b.issueDate),
            grossValue: Number(b.grossValue) || 0,
            netValue: liquidoMissing ? null : Number(b.netValue) || 0,
            status: liquidoMissing ? 'Líquido pendente' : 'Faturado',
          };
        }),
        `faturamento-${contractSlug}`
      );
      toast.success(`${filteredBillings.length} registro(s) de faturamento exportado(s).`);
    } catch {
      toast.error('Erro ao exportar faturamento para Excel.');
    }
  };

  const handleExportOsPdf = async () => {
    if (filteredPleitos.length === 0) {
      toast.error('Não há ordens de serviço para exportar.');
      return;
    }
    setExportingOsPdf(true);
    try {
      const contractSlug = contract?.number?.replace(/[^\w-]+/g, '_') || contractId.slice(0, 8);
      await exportHistoricoOsPdf(filteredPleitos as PleitoOsExportRow[], billingsForOs, {
        contractName: contract?.name,
        contractNumber: contract?.number,
        filenamePrefix: `ordens-servico-${contractSlug}`,
      });
      toast.success(`PDF gerado com ${filteredPleitos.length} ordem(ns) de serviço.`);
      setShowOsExportModal(false);
    } catch {
      toast.error('Erro ao gerar PDF.');
    } finally {
      setExportingOsPdf(false);
    }
  };

  const handleConfirmarPleito = () => {
    if (!canCreateContrato) {
      toast.error('Você não tem permissão para criar no módulo Contratos.');
      return;
    }
    const ids = Array.from(selectedForPleito);
    const result = buildPleitoGerarItems(ids, pleitos, allPleitos, (id) =>
      getPleitoGerarValorFromDraft(id, pleitos, valorPleiteado, pleitoValorInput)
    );
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    gerarPleitoMutation.mutate(result.items.map((item) => ({ ...item, generatedByPleitear100: false })));
  };

  const handlePleitar100PorcentoSelecionadas = () => {
    const ids = Array.from(selectedForPleito);
    if (ids.length === 0) {
      toast.error('Selecione ao menos uma ordem de serviço.');
      return;
    }
    const jaPleiteadas = getSelectedOsPleiteadas100(ids);
    if (jaPleiteadas.length > 0) {
      const labels = jaPleiteadas.map((p) => p.divSe || p.id).join(', ');
      toast.error(`OS já pleiteada(s) 100%: ${labels}. Desmarque para continuar.`);
      return;
    }
    if (
      !window.confirm(
        `Gerar pleito a 100% do orçamento para ${ids.length} OS(s) selecionada(s)?`
      )
    ) {
      return;
    }
    const result = buildPleitoGerarItems(ids, pleitos, allPleitos, (id) => {
      const p = pleitos.find((x) => x.id === id);
      if (!p) return 0;
      const orcamento = p.budget ? Number(p.budget) : 0;
      const alreadyPleiteado = sumOsPleiteadoTotal(allPleitos, p.divSe);
      return Math.max(0, orcamento - alreadyPleiteado);
    });
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    gerarPleitoMutation.mutate(result.items.map((item) => ({ ...item, generatedByPleitear100: true })));
  };

  const pleitoModalExcedeState = useMemo(() => {
    const ids = Array.from(selectedForPleito);
    const pendingByOs = new Map<string, number>();
    const byId: Record<string, boolean> = {};
    let anyExceeds = false;
    for (const id of ids) {
      const p = pleitos.find((x) => x.id === id);
      if (!p) {
        byId[id] = false;
        continue;
      }
      const orc = p.budget ? Number(p.budget) : 0;
      const valor = getPleitoGerarValorFromDraft(id, pleitos, valorPleiteado, pleitoValorInput);
      const osKey = (p.divSe || '').trim().toLowerCase();
      const already = sumOsPleiteadoTotal(allPleitos, p.divSe);
      const batchBefore = pendingByOs.get(osKey) || 0;
      const excede = orc > 0 && valor > 0 && already + batchBefore + valor > orc + 0.01;
      byId[id] = excede;
      if (excede) anyExceeds = true;
      if (orc > 0 && valor > 0) {
        pendingByOs.set(osKey, batchBefore + valor);
      }
    }
    return { anyExceeds, byId };
  }, [selectedForPleito, valorPleiteado, pleitoValorInput, pleitos, allPleitos]);

  const toggleSelectAllVisiblePleitos = (checked: boolean) => {
    if (checked) {
      setSelectedForPleito((prev) => {
        const next = new Set(prev);
        visiblePleitoIds.forEach((id) => next.add(id));
        return next;
      });
      return;
    }

    setSelectedForPleito((prev) => {
      const next = new Set(prev);
      visiblePleitoIds.forEach((id) => next.delete(id));
      return next;
    });
    setValorPleiteado((prev) => {
      const next = { ...prev };
      visiblePleitoIds.forEach((id) => delete next[id]);
      return next;
    });
    setPleitoValorInput((prev) => {
      const next = { ...prev };
      visiblePleitoIds.forEach((id) => delete next[id]);
      return next;
    });
  };

  const visualizarPleitos = useMemo(
    () => pleitos.filter((p) => selectedForPleito.has(p.id)),
    [pleitos, selectedForPleito]
  );

  const handleExportPleitoPDF = async () => {
    if (pleitoGeradoData.length === 0) return;
    try {
      const logoBase64 = await loadPdfBrandingLogoDataUrl({
        contextLabels: [
          contract?.name,
          contract?.number,
          contract?.costCenter?.name,
          contract?.costCenter?.code,
        ],
        maxW: 22,
        maxH: 20,
      });
      const { default: jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 18;
      const contentWidth = pageWidth - 2 * margin;
      let y = margin;
      const now = new Date();

      pdf.setFillColor(185, 28, 28);
      pdf.rect(0, 0, pageWidth, 36, 'F');
      if (logoBase64) {
        pdf.addImage(logoBase64, 'PNG', margin, 8, 22, 20);
      }
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(20);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Documento de Pleito', pageWidth / 2, 18, { align: 'center' });
      pdf.setFontSize(10);
      pdf.setFont('helvetica', 'normal');
      pdf.text(`Gerado em ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, pageWidth / 2, 28, { align: 'center' });
      if (contract) {
        pdf.setFontSize(9);
        pdf.text(`${contract.name} - nº ${contract.number}`, pageWidth / 2, 34, { align: 'center' });
      }
      pdf.setTextColor(0, 0, 0);
      y = 48;

      const colW = [42, 48, 35, 35, 25];
      const headers = ['OS/SE', 'Descrição', 'Orçamento', 'Valor Pleiteado', '%'];
      const totalW = colW.reduce((a, b) => a + b, 0);
      const rowH = 8;
      const cellPad = 3;

      pdf.setFontSize(11);
      pdf.setFont('helvetica', 'bold');
      pdf.text('Andamentos incluídos no pleito', margin, y);
      y += 10;

      pdf.setFillColor(55, 65, 81);
      pdf.rect(margin, y, totalW, rowH, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(8);
      pdf.setFont('helvetica', 'bold');
      let x = margin;
      headers.forEach((h, i) => {
        pdf.text(h, x + cellPad, y + 5.5);
        x += colW[i];
      });
      pdf.setTextColor(0, 0, 0);
      y += rowH;

      pleitoGeradoData.forEach(({ pleito, valorPleiteado: vp, pctOrcamento }, idx) => {
        if (y + rowH > pageHeight - margin - 10) {
          pdf.addPage();
          y = margin;
        }
        if (idx % 2 === 1) {
          pdf.setFillColor(249, 250, 251);
          pdf.rect(margin, y, totalW, rowH, 'F');
        }
        pdf.setDrawColor(229, 231, 235);
        pdf.line(margin, y, margin + totalW, y);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        x = margin;
        const orc = pleito.budget ? Number(pleito.budget) : 0;
        const cells = [
          formatOsSePasta(pleito.divSe, pleito.folderNumber).substring(0, 22) || '-',
          (pleito.serviceDescription || '-').substring(0, 38),
          formatCurrency(orc),
          formatCurrency(vp),
          `${pctOrcamento.toFixed(1)}%`
        ];
        cells.forEach((cell, i) => {
          pdf.text(cell, x + cellPad, y + 5.5);
          x += colW[i];
        });
        y += rowH;
      });

      pdf.setFillColor(243, 244, 246);
      pdf.rect(margin, y, totalW, rowH, 'F');
      pdf.setDrawColor(156, 163, 175);
      pdf.line(margin, y, margin + totalW, y);
      pdf.line(margin, y + rowH, margin + totalW, y + rowH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      const totalValor = pleitoGeradoData.reduce((s, d) => s + d.valorPleiteado, 0);
      x = margin;
      pdf.text('Total', x + cellPad, y + 5.5);
      x += colW[0] + colW[1] + colW[2];
      pdf.text(formatCurrency(totalValor), x + colW[3] - cellPad, y + 5.5, { align: 'right' });
      y += rowH + 8;

      pdf.save(`pleito-${now.toISOString().split('T')[0]}.pdf`);
      toast.success('PDF exportado com sucesso!');
    } catch (err) {
      toast.error('Erro ao exportar PDF');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/contratos" contractId={contractId}>
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  if (loadingContract || !contract) {
    return (
      <ProtectedRoute route="/ponto/contratos" contractId={contractId}>
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          {loadingContract ? (
            <ContractDetailSkeleton />
          ) : (
            <div className="flex items-center justify-center min-h-[400px]">
              <div className="text-center">
                <p className="text-gray-600 dark:text-gray-400">Contrato não encontrado.</p>
                <Link
                  href="/ponto/contratos"
                  className="mt-4 inline-flex items-center gap-2 text-red-600 dark:text-red-400 hover:underline"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Voltar para contratos
                </Link>
              </div>
            </div>
          )}
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/contratos" contractId={contractId}>
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <div ref={containerRef} className="space-y-5">
          {/* Header */}
          <div className="space-y-4">
            <div className="flex flex-col gap-4 py-1 xl:flex-row xl:items-center xl:gap-6">
              <div className="flex min-w-0 shrink-0 items-stretch gap-3 text-left">
                {/^#[0-9a-f]{6}$/i.test(contract.defaultTituloFundo ?? '') ? (
                  <span
                    aria-hidden
                    title="Cor do contrato"
                    className="w-1.5 shrink-0 self-stretch rounded-full"
                    style={{ backgroundColor: contract.defaultTituloFundo ?? undefined }}
                  />
                ) : null}
                <div className="min-w-0">
                  <h1 className="break-words text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">
                    {contract.name}
                  </h1>
                  <p className="mt-2 text-sm text-gray-600 dark:text-gray-400 sm:text-base">
                    Contrato nº {contract.number}
                  </p>
                </div>
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-center lg:justify-end lg:gap-4">
                <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-2 sm:gap-x-2">
                  {canSeeContratoResumoFinanceiro ? (
                    <FilterStatCard
                      variant="flat"
                      size="sm"
                      className="shrink-0"
                      icon={Scale}
                      label="Saldo pendente contratual"
                      count={formatCurrency(Math.max(0, pendenteParaFaturarTodosAnos ?? 0))}
                      iconBg="bg-gray-100 dark:bg-gray-700/60"
                      iconColor="text-gray-600 dark:text-gray-300"
                    />
                  ) : null}
                  {canSeeContratoResumoFinanceiro ? (
                    <>
                      <span
                        className="hidden h-8 w-px shrink-0 self-center bg-gray-200 dark:bg-gray-600 md:block"
                        aria-hidden
                      />
                      <FilterStatCard
                        variant="flat"
                        size="sm"
                        className="shrink-0"
                        icon={Fuel}
                        label="Abastecimento"
                        count={formatCurrency(abastecimentoResumo.total)}
                        loading={loadingCombustivelTotal}
                        iconBg="bg-gray-100 dark:bg-gray-700/60"
                        iconColor="text-gray-600 dark:text-gray-300"
                        onClick={() => setResumoPeriodoModal('abastecimento')}
                      />
                      <span
                        className="hidden h-8 w-px shrink-0 self-center bg-gray-200 dark:bg-gray-600 md:block"
                        aria-hidden
                      />
                      <FilterStatCard
                        variant="flat"
                        size="sm"
                        className="shrink-0"
                        icon={Wallet}
                        label="Caixinha"
                        count={formatCurrency(caixinhaResumo.total)}
                        loading={loadingCaixinhaTotal}
                        iconBg="bg-gray-100 dark:bg-gray-700/60"
                        iconColor="text-gray-600 dark:text-gray-300"
                        onClick={() => setResumoPeriodoModal('caixinha')}
                      />
                    </>
                  ) : null}
                  {canSeeContratoResumoFinanceiro && headerAlerta ? (
                    <>
                      <span
                        className="hidden h-8 w-px shrink-0 self-center bg-gray-200 dark:bg-gray-600 md:block"
                        aria-hidden
                      />
                      <div
                        className="flex min-w-0 max-w-full shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 sm:max-w-[17rem]"
                        title={headerAlerta.detail}
                        role="status"
                      >
                        <div
                          className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full ${
                            headerAlerta.tone === 'danger'
                              ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300'
                          }`}
                        >
                          {headerAlerta.id === 'abaixo-meta' || headerAlerta.id === 'sem-fat' ? (
                            <TrendingDown className="h-5 w-5" aria-hidden strokeWidth={2.25} />
                          ) : (
                            <AlertTriangle className="h-5 w-5" aria-hidden strokeWidth={2.25} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-medium ${
                              headerAlerta.tone === 'danger'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            Atenção
                          </p>
                          <p
                            className={`mt-0.5 truncate text-base font-bold leading-tight ${
                              headerAlerta.tone === 'danger'
                                ? 'text-rose-700 dark:text-rose-200'
                                : 'text-amber-700 dark:text-amber-200'
                            }`}
                          >
                            {headerAlerta.title}
                          </p>
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>

                {EXIBIR_GASTOS_CONTRATO_NA_UI ? (
                  <div className="flex shrink-0 items-center self-start lg:self-center">
                    <div className="shrink-0 text-right">
                    {paidDisplay.loading || totvsRmCarregando ? (
                      <div className="inline-flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        <span className="hidden sm:inline">Carregando…</span>
                      </div>
                    ) : paidDisplay.totvsErrorMessage ? (
                      <span className="text-xs text-amber-600 dark:text-amber-400" title={paidDisplay.totvsErrorMessage}>
                        RM indisponível
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openPaidNaturezaModal(null)}
                        className="rounded-lg px-1 py-0.5 text-base font-bold text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300 sm:text-lg"
                        title="Ver totais por natureza (RM)"
                      >
                        {paidHeaderTotal.toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL'
                        })}
                      </button>
                    )}
                  </div>
                  </div>
                ) : null}
              </div>
            </div>

            {!paidDisplay.loading &&
            !paidDisplay.totvsErrorMessage &&
            totvsTotalPagoRes?.success !== false &&
            totvsTotalPagoRes?.data?.configured === false ? (
              <p className="text-center text-xs text-amber-600 dark:text-amber-400">
                O servidor não está com o RM habilitado (faltam variáveis TOTVS_RM_* no ambiente do backend).
                Reinicie a API após alterar o .env.
              </p>
            ) : null}
            {EXIBIR_GASTOS_CONTRATO_NA_UI &&
            !paidDisplay.loading &&
            !paidDisplay.totvsErrorMessage &&
            totvsTotalPagoRes?.data?.configured === true &&
            paidHeaderTotal === 0 &&
            (totvsTotalPagoRes?.data?.matchedRowCount ?? 0) === 0 ? (
              <p className="text-center text-xs text-gray-500 dark:text-gray-400">
                Nenhuma linha do relatório RM (RELATORIOFIN) encontrada para o centro de custo deste contrato.
              </p>
            ) : null}

          </div>

          <ContratoAbasNav
            allowed={allowedMainTabs}
            active={mainTab}
            onChange={setMainTab}
            reunioesPendentes={mensalReportPendingForContract}
            trailing={
              !EXIBIR_GASTOS_CONTRATO_NA_UI ? (
                <ContratoPeriodoFilterControl
                  variant="underline"
                  from={periodFrom}
                  to={periodTo}
                  onPeriodChange={handlePeriodChange}
                />
              ) : null
            }
          />

          {mainTab === 'empenhos' && hasThisContractAccess && contractId ? (
            <div className="mt-4">
              <ContratoEmpenhosTab contractId={contractId} />
            </div>
          ) : null}

          {mainTab === 'reunioes' && canAccessGestorTabs ? (
            <ContratoAcompanhamentoListPage
              config={REUNIOES_CONFIG}
              splitWith={RELATORIO_MENSAL_CONFIG}
              showMonthlyControleGeral
              embedded
            />
          ) : null}

          {mainTab === 'obras' && canAccessObrasModulo ? <ContratoObrasTab contractId={contractId} canManage={canAccessObrasModulo} /> : null}

          {mainTab === 'medicao' && canAccessFaturamentoModulo ? (
            <ContratoMedicaoTab contractId={contractId} canManage={canAccessFaturamentoModulo} />
          ) : null}

          {mainTab === 'empreiteiros' && canAccessEmpreiteirosModulo ? (
            <ContratoEmpreiteirosTab contractId={contractId} canManage={canAccessEmpreiteirosModulo} />
          ) : null}

          {mainTab === 'resumo' && canAccessResumoModulo ? (
          <div className="space-y-5">
          <ContratoFaturamentoCharts
            faturamentoInsight={faturamentoInsight}
            progressoTitle={resumoProgresso.title}
            progressoBilled={resumoProgresso.billed}
            progressoTotal={resumoProgresso.total}
            osTotais={osResumoTotals}
            resumoKpis={resumoModulosKpis}
            visaoGeral={resumoVisaoGeral}
            modulos={
              <ContratoResumoModulos
                contractId={contractId}
                costCenterId={contract?.costCenterId}
                acesso={{
                  orcamentos: canAccessOrcamento,
                  cronogramas: canAccessCronogramasModulo,
                  diarios: isAdministrator || can(pathToModuleKey('/ponto/diario-obra')),
                  obras: canAccessObrasModulo,
                  fichasDemanda: isAdministrator || can(pathToModuleKey('/ponto/aprovacao-fds')),
                  ferramentas: isAdministrator || can(pathToModuleKey('/ponto/solicitar-ferramentas')),
                }}
              />
            }
            metaVsReal={resumoMetaVsReal}
            people={contratoPeople}
            peopleLoading={loadingContratoPeople}
            peopleError={contratoPeopleError}
            abastecimento={resumoAbastecimentoCota}
          />
                          </div>
                ) : null}

          {mainTab === 'controle' && canAccessGestorTabs ? (
          <div className="space-y-4">
          <ContractSurfaceCard accent={CONTRACT_PAGE_ACCENTS.indigo}>
            <CardHeader className="border-b-0 pb-1 !pt-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-center space-x-3">
                  <div className="rounded-lg bg-indigo-100 p-2 dark:bg-indigo-900/30 sm:p-3">
                    <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      {isAllYears ? 'Acumulado Anual' : 'Controle Geral'}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {isAllYears ? 'Indicadores anuais por ano' : 'Indicadores mensais do contrato'}
                    </p>
                  </div>
                </div>
                {availableYears.length > 0 ? (
                  <div className="flex shrink-0 items-center gap-0.5 self-end sm:self-start">
                    <button
                      type="button"
                      onClick={() => goControleYear(-1)}
                      disabled={!canGoPrevControleYear}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:pointer-events-none disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                      aria-label="Ano anterior"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="min-w-[3.5rem] text-center text-xs font-medium tabular-nums text-gray-600 dark:text-gray-300 sm:min-w-[4rem]">
                      {safeSelectedYear}
                    </span>
                    <button
                      type="button"
                      onClick={() => goControleYear(1)}
                      disabled={!canGoNextControleYear}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:pointer-events-none disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
                      aria-label="Próximo ano"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}
              </div>
              {EXIBIR_GASTOS_CONTRATO_NA_UI &&
              !isAllYears &&
              solicitacoesControleTotvsPronto &&
              !solicitacoesRmTemLancamentosNoRelatorio &&
              !totvsRmCarregando ? (
                <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                  <span className="font-medium">Gastos (RM):</span> não há linhas com o centro de custo deste
                  contrato na consulta de gastos (ou colunas não detectadas). Confira o cadastro do CC,{' '}
                  <span className="font-mono">TOTVS_RM_SOLICITACOES_PATH</span> (se for outra consulta no RM),{' '}
                  <span className="font-mono">TOTVS_RM_SOLICITACOES_CC_COLUMN</span>,{' '}
                  <span className="font-mono">TOTVS_RM_SOLICITACOES_DATE_COLUMN</span>,{' '}
                  <span className="font-mono">TOTVS_RM_SOLICITACOES_VALUE_COLUMN</span> e movimentos no ano{' '}
                  {safeSelectedYear}. O filtro de status da linha Gastos é opcional (
                  <span className="font-mono">TOTVS_RM_SOLICITACOES_USE_STATUS_FILTER</span>).
                </p>
              ) : null}
              {!isAllYears &&
              !gastosOperacionaisCarregando &&
              gastosOperacionaisNaoConfigurado ? (
                <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                  <span className="font-medium">Gastos Operacionais:</span> integração TOTVS RM não
                  configurada no servidor (
                  <span className="font-mono">TOTVS_RM_*</span>).
                </p>
              ) : null}
              {!isAllYears &&
              !gastosOperacionaisCarregando &&
              !gastosOperacionaisModuleIsError &&
              Boolean(gastosOperacionaisModuleData) &&
              !gastosOperacionaisTemDados ? (
                <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                  Nenhum gasto operacional encontrado no RM para este contrato/centro de custo (
                  {contract.name}
                  {contract.costCenter?.code ? ` · CC ${contract.costCenter.code}` : ''}).
                </p>
              ) : null}
            </CardHeader>
            <CardContent>
              <div className="table-scroll">
                {isAllYears ? (
                  <table className="w-full" data-cc-skip-column-customizer="1">
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="px-3 sm:px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider w-36 whitespace-nowrap">
                          Indicador
                        </th>
                        {availableYears.map((year) => (
                          <th
                            key={year}
                            className="px-3 sm:px-6 py-4 text-center text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap"
                          >
                            {year}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      <tr>
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Meta Anual
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-gray-900 dark:text-gray-100"
                          >
                            {valorAnualPorAno[year] != null ? formatCurrency(valorAnualPorAno[year]!) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-amber-50/50 dark:bg-amber-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-400">
                          Produção
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-amber-700 dark:text-amber-400"
                          >
                            {producaoPorAno[year] > 0 ? formatCurrency(producaoPorAno[year]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
                          Pleitos
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-red-600 dark:text-red-400"
                          >
                            {pleitosPorAno[year] > 0 ? formatCurrency(pleitosPorAno[year]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-green-50/50 dark:bg-green-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Faturamento
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-green-700 dark:text-green-400"
                          >
                            {faturamentoPorAno[year] > 0 ? formatCurrency(faturamentoPorAno[year]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-teal-50/50 dark:bg-teal-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-teal-800 dark:text-teal-300">
                          Prod. - Fat.
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-teal-700 dark:text-teal-400"
                          >
                            {prodMenosFatPorAno[year] !== 0
                              ? formatCurrency(prodMenosFatPorAno[year])
                              : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-sky-50/50 dark:bg-sky-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-sky-700 dark:text-sky-400">
                          Valor Orçado
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-sky-700 dark:text-sky-400"
                          >
                            {valorOrcadoPorAno[year] > 0 ? formatCurrency(valorOrcadoPorAno[year]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-green-50/50 dark:bg-green-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Pendente Faturamento
                        </td>
                        {availableYears.map((year) => (
                          <td
                            key={year}
                            className="px-4 py-3 text-center text-sm font-medium text-green-700 dark:text-green-400"
                          >
                            {pendenteFaturamentoPorAno[year] !== 0 ? formatCurrency(pendenteFaturamentoPorAno[year]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-indigo-50/40 dark:bg-indigo-900/15">
                        <td className="px-4 py-3 text-sm font-medium text-indigo-800 dark:text-indigo-300 whitespace-nowrap">
                          Teto de Gastos
                          {loadingTetoOrcamentario ? (
                            <Loader2
                              className="ml-1.5 inline h-3.5 w-3.5 shrink-0 animate-spin align-[-0.125em] text-indigo-600 dark:text-indigo-400"
                              aria-label="Carregando teto de gastos"
                            />
                          ) : null}
                        </td>
                        {availableYears.map((year) => {
                          const valor = tetoOrcamentarioPorAno[year] ?? 0;
                          return (
                            <td
                              key={year}
                              className="px-4 py-3 text-center text-sm font-medium text-indigo-800 dark:text-indigo-300"
                            >
                              {loadingTetoOrcamentario
                                ? '…'
                                : valor > 0
                                  ? formatCurrency(valor)
                                  : '-'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr className="bg-violet-50/40 dark:bg-violet-900/15">
                        <td className="px-4 py-3 text-sm font-medium text-violet-800 dark:text-violet-300">
                          <div className="flex items-center gap-2">
                            <span>Gastos</span>
                            {gastosOperacionaisCarregando ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-600 dark:text-violet-400"
                                aria-label="Carregando gastos"
                              />
                            ) : null}
                          </div>
                        </td>
                        {availableYears.map((year) => {
                          const valor = gastosOperacionaisPorAno[year] ?? 0;
                          const celulaClicavel =
                            !gastosOperacionaisCarregando && valor !== 0;
                          return (
                          <td
                            key={year}
                            role={celulaClicavel ? 'button' : undefined}
                            tabIndex={celulaClicavel ? 0 : undefined}
                            onClick={() => {
                              if (celulaClicavel) {
                                setGastosResumoModal({ kind: 'year', year });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (!celulaClicavel) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setGastosResumoModal({ kind: 'year', year });
                              }
                            }}
                            title={celulaClicavel ? 'Ver resumo por categoria' : undefined}
                            className={`px-4 py-3 text-center text-sm font-medium ${signedGastosValueClassName(valor)} ${
                              celulaClicavel
                                ? 'cursor-pointer transition-colors hover:bg-violet-100/70 dark:hover:bg-violet-900/35'
                                : ''
                            }`}
                          >
                            {gastosOperacionaisCarregando
                              ? '…'
                              : valor !== 0
                                ? formatCurrency(Math.abs(valor))
                                : '-'}
                          </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full" data-cc-skip-column-customizer="1">
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="px-3 sm:px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider w-36 whitespace-nowrap">
                          Indicador
                        </th>
                        {MESES.map((mes) => (
                          <th
                            key={mes}
                            className="px-3 sm:px-6 py-4 text-center text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap"
                          >
                            {mes}/{safeSelectedYear.toString().slice(-2)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      <tr>
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Meta Ideal
                        </td>
                        {MESES.map((mes, i) => {
                          const month = i + 1;
                          const cellMeta = metaSchedule.get(toYearMonthKey(safeSelectedYear, month)) ?? null;
                          return (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-gray-900 dark:text-gray-100"
                          >
                            {cellMeta !== null ? formatCurrency(cellMeta) : '-'}
                          </td>
                          );
                        })}
                      </tr>
                      <tr className="bg-emerald-50/40 dark:bg-emerald-900/15">
                        <td className="px-4 py-3 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                          Meta Real
                        </td>
                        {MESES.map((mes, i) => {
                          const v = metaRealPorMes[i];
                          return (
                            <td
                              key={mes}
                              className="px-4 py-3 text-center text-sm font-medium text-emerald-800 dark:text-emerald-300"
                            >
                              {v !== null ? formatCurrency(v) : '-'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr className="bg-indigo-50/40 dark:bg-indigo-900/15">
                        <td className="px-4 py-3 text-sm font-medium text-indigo-800 dark:text-indigo-300 whitespace-nowrap">
                          Teto de Gastos
                          {loadingTetoOrcamentario ? (
                            <Loader2
                              className="ml-1.5 inline h-3.5 w-3.5 shrink-0 animate-spin align-[-0.125em] text-indigo-600 dark:text-indigo-400"
                              aria-label="Carregando teto de gastos"
                            />
                          ) : null}
                        </td>
                        {MESES.map((mes, i) => {
                          const v = tetoOrcamentarioPorMes[i];
                          return (
                            <td
                              key={mes}
                              className="px-4 py-3 text-center text-sm font-medium text-indigo-800 dark:text-indigo-300"
                            >
                              {loadingTetoOrcamentario
                                ? '…'
                                : v != null && v > 0
                                  ? formatCurrency(v)
                                  : '-'}
                            </td>
                          );
                        })}
                      </tr>
                      {EXIBIR_GASTOS_CONTRATO_NA_UI ? (
                        <tr className="bg-red-50/40 dark:bg-red-900/15">
                          <td className="px-4 py-3 text-sm font-medium text-red-800 dark:text-red-300">
                            <div className="flex items-center gap-2">
                              <span>
                                {totvsRmCarregando ? 'Gastos (carregando…)' : 'Gastos'}
                              </span>
                              {totvsRmCarregando ? (
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin text-red-600 dark:text-red-400"
                                  aria-label="Carregando gastos RM"
                                />
                              ) : null}
                            </div>
                          </td>
                          {MESES.map((mes, i) => {
                            const v = solicitacoesRateioPorMes[i];
                            const semDadoRmSomado =
                              solicitacoesControleTotvsPronto &&
                              !solicitacoesRmTemLancamentosNoRelatorio &&
                              !totvsRmCarregando;
                            const mostrarZeroComoTraco =
                              v !== null && semDadoRmSomado && Math.abs(v) < 1e-9;
                            const textoCelula = totvsRmCarregando
                              ? '…'
                              : v === null
                                ? '-'
                                : mostrarZeroComoTraco
                                  ? '-'
                                  : formatCurrency(v);
                            const celulaClicavel =
                              !totvsRmCarregando && v !== null && !mostrarZeroComoTraco;
                            return (
                              <td
                                key={mes}
                                role={celulaClicavel ? 'button' : undefined}
                                tabIndex={celulaClicavel ? 0 : undefined}
                                onClick={() => {
                                  if (celulaClicavel) openPaidNaturezaModal(i);
                                }}
                                onKeyDown={(e) => {
                                  if (!celulaClicavel) return;
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openPaidNaturezaModal(i);
                                  }
                                }}
                                title={celulaClicavel ? 'Ver gastos por natureza' : undefined}
                                className={`px-4 py-3 text-center text-sm font-medium text-red-800 dark:text-red-300 ${
                                  celulaClicavel
                                    ? 'cursor-pointer transition-colors hover:bg-red-100/70 hover:underline dark:hover:bg-red-900/35'
                                    : ''
                                }`}
                              >
                                {textoCelula}
                              </td>
                            );
                          })}
                        </tr>
                      ) : null}
                      <tr className="bg-violet-50/40 dark:bg-violet-900/15">
                        <td className="px-4 py-3 text-sm font-medium text-violet-800 dark:text-violet-300">
                          <div className="flex items-center gap-2">
                            <span>Gastos</span>
                            {gastosOperacionaisCarregando ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-600 dark:text-violet-400"
                                aria-label="Carregando gastos"
                              />
                            ) : null}
                          </div>
                        </td>
                        {MESES.map((mes, i) => {
                          const valor = gastosOperacionaisPorMes[i];
                          const celulaClicavel =
                            !gastosOperacionaisCarregando && valor !== 0;
                          return (
                          <td
                            key={mes}
                            role={celulaClicavel ? 'button' : undefined}
                            tabIndex={celulaClicavel ? 0 : undefined}
                            onClick={() => {
                              if (celulaClicavel) {
                                setGastosResumoModal({ kind: 'month', mesIdx: i });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (!celulaClicavel) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setGastosResumoModal({ kind: 'month', mesIdx: i });
                              }
                            }}
                            title={celulaClicavel ? 'Ver resumo por categoria' : undefined}
                            className={`px-4 py-3 text-center text-sm font-medium ${signedGastosValueClassName(valor)} ${
                              celulaClicavel
                                ? 'cursor-pointer transition-colors hover:bg-violet-100/70 dark:hover:bg-violet-900/35'
                                : ''
                            }`}
                          >
                            {gastosOperacionaisCarregando
                              ? '…'
                              : valor !== 0
                                ? formatCurrency(Math.abs(valor))
                                : '-'}
                          </td>
                          );
                        })}
                      </tr>
                      <tr className="bg-amber-50/50 dark:bg-amber-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-400">
                          Produção
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-amber-700 dark:text-amber-400"
                          >
                            {producaoPorMes[i] > 0 ? formatCurrency(producaoPorMes[i]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
                          Pleitos
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-red-600 dark:text-red-400"
                          >
                            {pleitosPorMes[i] > 0 ? formatCurrency(pleitosPorMes[i]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-green-50/50 dark:bg-green-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Faturamento
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-green-700 dark:text-green-400"
                          >
                            {faturamentoPorMes[i] > 0 ? formatCurrency(faturamentoPorMes[i]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-teal-50/50 dark:bg-teal-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-teal-800 dark:text-teal-300">
                          Prod. - Fat.
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-teal-700 dark:text-teal-400"
                          >
                            {prodMenosFatPorMes[i] !== 0
                              ? formatCurrency(prodMenosFatPorMes[i])
                              : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-sky-50/50 dark:bg-sky-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-sky-700 dark:text-sky-400">
                          Valor Orçado
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-sky-700 dark:text-sky-400"
                          >
                            {valorOrcadoPorMes[i] > 0 ? formatCurrency(valorOrcadoPorMes[i]) : '-'}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-green-50/50 dark:bg-green-900/10">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-gray-100">
                          Pendente Faturamento
                        </td>
                        {MESES.map((mes, i) => (
                          <td
                            key={mes}
                            className="px-4 py-3 text-center text-sm font-medium text-green-700 dark:text-green-400"
                          >
                            {pendenteFaturamentoPorMes[i] !== 0 ? formatCurrency(pendenteFaturamentoPorMes[i]) : '-'}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>
            </CardContent>
          </ContractSurfaceCard>

          <ContratoControleGeralFluxoChart
            series={controleGeralFluxoSeries}
            periodLabel={isAllYears ? 'Toda a vigência' : String(safeSelectedYear)}
            loading={gastosOperacionaisCarregando}
          />
          </div>
          ) : null}

          {mainTab === 'producao' && canAccessProducaoSemanalModulo ? (
          <>
          {/* Produção Semanal */}
          <ContractSurfaceCard accent={CONTRACT_PAGE_ACCENTS.amber}>
            <CardHeader className={`${cadastroListClasses.cardHeader} !pt-5`}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-amber-100 p-2 dark:bg-amber-900/30 sm:p-3">
                    <BarChart3 className="h-5 w-5 text-amber-600 dark:text-amber-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                      Produção Semanal
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {loadingProductions
                        ? 'Carregando...'
                        : filteredProductions.length === 1
                          ? '1 registro'
                          : `${filteredProductions.length} registros`}
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="search"
                      value={searchTermProduction}
                      onChange={(e) => setSearchTermProduction(e.target.value)}
                      placeholder="Buscar OS, responsável, valor..."
                      className={LIST_SEARCH_INPUT_CLASS}
                    />
                    {searchTermProduction ? (
                      <button
                        type="button"
                        onClick={() => setSearchTermProduction('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className={cadastroListClasses.filterIconButtonWrap}>
                  <button
                    type="button"
                    onClick={() => setShowProductionFilterModal(true)}
                    className={`${cadastroListClasses.filterIconButton} transition-colors ${
                      hasActiveProductionFilter
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtro"
                    title={hasActiveProductionFilter ? 'Filtro (ativo)' : 'Filtro'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveProductionFilter ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProductionForm({
                        fillingDate: toInputDate(new Date()),
                        divSe: '',
                        weeklyProductionValue: '',
                        responsiblePerson: defaultProductionResponsiblePerson,
                      });
                      setShowProductionModal(true);
                    }}
                    disabled={!canCreateContrato}
                    className={OS_TOOLBAR_BTN_PRIMARY}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>Nova Produção Semanal</span>
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {loadingProductions ? (
                <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                  Carregando...
                </div>
              ) : filteredProductions.length === 0 ? (
                <div className="p-8 text-center">
                  <BarChart3 className="w-12 h-12 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                  <p className="text-gray-500 dark:text-gray-400">
                    Nenhuma produção semanal encontrada.
                  </p>
                  {productions.length === 0 && (
                  <button
                    onClick={() => {
                    setProductionForm({
                      fillingDate: toInputDate(new Date()),
                      divSe: '',
                      weeklyProductionValue: '',
                      responsiblePerson: defaultProductionResponsiblePerson,
                    });
                    setShowProductionModal(true);
                  }}
                    className="mt-3 text-amber-600 dark:text-amber-400 hover:underline text-sm font-medium"
                  >
                    Cadastrar produção semanal
                  </button>
                  )}
                </div>
              ) : (
                <>
                  <CadastroListSummary
                    startItem={productionListRange.startItem}
                    endItem={productionListRange.endItem}
                    total={filteredProductions.length}
                    itemLabel="registro"
                    itemLabelPlural="registros"
                    currentPage={productionListPage}
                    totalPages={productionListRange.totalPages}
                  />
                <div className={cadastroListClasses.tableScroll}>
                  <table className={cadastroListClasses.table} data-cc-skip-column-customizer="1">
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Semana</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">OS / SE</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor da Produção Semanal</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Responsável pelo Preenchimento</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Preenchimento</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase w-24">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {displayedProductions.map((p) => (
                        <tr
                          key={p.id}
                          className="hover:bg-gray-50 dark:hover:bg-gray-700/30"
                        >
                          <td className="px-4 py-3 text-sm whitespace-nowrap text-gray-900 dark:text-gray-100">
                            {formatProductionWeekDate(p.fillingDate)}
                          </td>
                          <td className={`${cadastroListClasses.td} whitespace-nowrap font-medium`}>
                            {formatOsSePastaOrDash(p.divSe, folderForDivSe(pleitos, p.divSe))}
                          </td>
                          <td className="px-4 py-3 text-sm text-right font-medium text-gray-900 dark:text-gray-100">{formatCurrency(p.weeklyProductionValue)}</td>
                          <td className="px-4 py-3 text-sm text-gray-900 dark:text-gray-100">{p.responsiblePerson}</td>
                          <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">{formatDateTimeBr(p.createdAt || '')}</td>
                          <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => {
                                  if (!canEditContrato) {
                                    toast.error('Você não tem permissão para editar no módulo Contratos.');
                                    return;
                                  }
                                  setSelectedProduction(p);
                                  setProductionEditForm({
                                    fillingDate: p.fillingDate ? toInputDate(p.fillingDate) : '',
                                    divSe: p.divSe,
                                    weeklyProductionValue: formatCurrencyInput(p.weeklyProductionValue),
                                    responsiblePerson: p.responsiblePerson
                                  });
                                  setEditingProduction(true);
                                }}
                                disabled={!canEditContrato}
                                className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Editar"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => {
                                  if (!canDeleteContrato) {
                                    toast.error('Você não tem permissão para excluir no módulo Contratos.');
                                    return;
                                  }
                                  if (confirm('Excluir esta produção semanal?')) {
                                    deleteProductionMutation.mutate(p.id);
                                  }
                                }}
                                disabled={!canDeleteContrato}
                                className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Excluir"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ListPagination
                  currentPage={productionListPage}
                  totalPages={productionListRange.totalPages}
                  onPageChange={setProductionListPage}
                />
                </>
              )}
            </CardContent>
              </ContractSurfaceCard>
          </>
          ) : null}

          {mainTab === 'os' && canAccessOrdemServicoModulo ? (
          <>
          {/* Ordem de Serviço - Lista de pleitos do contrato */}
          <ContractSurfaceCard accent={CONTRACT_PAGE_ACCENTS.blue}>
            <CardHeader className={`${cadastroListClasses.cardHeader} !pt-5`}>
              <div className="flex flex-col gap-4">
                <div className={cadastroListClasses.cardHeaderRow}>
                  <div className={cadastroListClasses.cardHeaderIconRow}>
                    <div className="rounded-lg bg-blue-100 p-2 dark:bg-blue-900/30 sm:p-3">
                      <ClipboardList className="h-5 w-5 text-blue-600 dark:text-blue-400 sm:h-6 sm:w-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                        Ordem de Serviço
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {loadingPleitos
                          ? 'Carregando...'
                          : filteredPleitos.length === 1
                            ? '1 ordem de serviço'
                            : `${filteredPleitos.length} ordens de serviço`}
                      </p>
                    </div>
                  </div>
                  <div className={cadastroListClasses.cardToolbar}>
                    {!loadingPleitos && pleitos.length > 0 && selectedForPleito.size > 0 && (
                      <button
                        type="button"
                        onClick={(e) => toggleOsSelectionMenu(e.currentTarget)}
                        className={`relative ${rowActionMenuButtonClass(osSelectionMenu !== null)}`}
                        aria-label="Ações das OS selecionadas"
                        aria-expanded={osSelectionMenu !== null}
                        aria-haspopup="menu"
                        title={`Ações (${selectedForPleito.size} selecionada${selectedForPleito.size === 1 ? '' : 's'})`}
                      >
                        <MoreVertical className="h-4 w-4" />
                        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold leading-none text-white">
                          {selectedForPleito.size}
                        </span>
                      </button>
                    )}
                    <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                      <input
                        type="search"
                        value={searchTermPleitos}
                        onChange={(e) => setSearchTermPleitos(e.target.value)}
                        placeholder="Buscar OS, descrição, lote..."
                        className={LIST_SEARCH_INPUT_CLASS}
                      />
                      {searchTermPleitos ? (
                        <button
                          type="button"
                          onClick={() => setSearchTermPleitos('')}
                          aria-label="Limpar busca"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                    <div className={cadastroListClasses.filterIconButtonWrap}>
                    <button
                      type="button"
                      onClick={() => setShowPleitosFilterModal(true)}
                      className={`${cadastroListClasses.filterIconButton} transition-colors ${
                        hasActivePleitosFilter
                          ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                          : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                      }`}
                      aria-label="Abrir filtro"
                      title={hasActivePleitosFilter ? 'Filtro (ativo)' : 'Filtro'}
                    >
                      <Filter className="h-4 w-4" />
                      {hasActivePleitosFilter ? (
                        <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                      ) : null}
                    </button>
                    </div>
                    <button
                      ref={osColunasBtnRef}
                      type="button"
                      onClick={() => {
                        const r = osColunasBtnRef.current?.getBoundingClientRect();
                        if (r) setOsColunasPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
                        setShowOsColunasMenu((v) => !v);
                      }}
                      className={OS_TOOLBAR_BTN_ICON_ONLY}
                      title="Colunas"
                      aria-label="Escolher colunas"
                      aria-expanded={showOsColunasMenu}
                    >
                      <Columns3 className="h-4 w-4" />
                    </button>
                    {showOsColunasMenu && osColunasPos
                      ? createPortal(
                          <div
                            ref={osColunasMenuRef}
                            style={{ position: 'fixed', top: osColunasPos.top, right: osColunasPos.right, maxHeight: `calc(100dvh - ${osColunasPos.top}px - 1rem)` }}
                            className="z-[60] w-64 overflow-y-auto rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-800"
                          >
                            <p className="px-2 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Colunas da lista
                            </p>
                            <p className="px-2 pb-2 text-xs text-gray-400 dark:text-gray-500">Arraste para mudar a ordem.</p>
                            {osColOrder.map((id) => {
                              const c = OS_COLUNAS_OPCOES.find((o) => o.id === id);
                              if (!c) return null;
                              return (
                                <div
                                  key={id}
                                  draggable
                                  onDragStart={() => setOsColDrag(id)}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={() => {
                                    if (osColDrag) moverOsColuna(osColDrag, id);
                                    setOsColDrag(null);
                                  }}
                                  onDragEnd={() => setOsColDrag(null)}
                                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-gray-800 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700 ${
                                    osColDrag === id ? 'opacity-40' : ''
                                  }`}
                                >
                                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-gray-400" aria-hidden />
                                  <TableCheckbox checked={!!COL[id]} onChange={() => alternarOsColuna(id)} ariaLabel={c.label} />
                                  <span className="min-w-0 flex-1 cursor-pointer select-none" onClick={() => alternarOsColuna(id)}>
                                    {c.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>,
                          document.body
                        )
                      : null}
                    <button
                      type="button"
                      onClick={() => setShowOsImportModal(true)}
                      disabled={!canCreateContrato}
                      className={OS_TOOLBAR_BTN_ICON_ONLY}
                      title="Importar"
                      aria-label="Importar"
                    >
                      <Upload className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowOsExportModal(true)}
                      disabled={filteredPleitos.length === 0 || exportingOsPdf}
                      className={OS_TOOLBAR_BTN_ICON_ONLY}
                      title="Exportar"
                      aria-label="Exportar"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPleitoModal(true)}
                      disabled={!canCreateContrato}
                      className={OS_TOOLBAR_BTN_PRIMARY}
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      Nova Ordem de Serviço
                    </button>
                  </div>
                </div>

              </div>
            </CardHeader>
            {osSelectionMenu ? (
              <RowActionMenuPortal
                menu={osSelectionMenu}
                onClose={() => setOsSelectionMenu(null)}
                onEdit={() => {}}
                onDelete={() => {}}
                hideDefaultActions
                extraItems={[
                  {
                    label: 'Visualizar Pleito',
                    onClick: handleVisualizarPleito,
                    icon: <Eye className={OS_TOOLBAR_BTN_ICON} />,
                  },
                  {
                    label: gerarPleitoMutation.isPending ? 'Gerando...' : 'Gerar Pleito',
                    onClick: handleGerarPleito,
                    disabled: !canCreateContrato || gerarPleitoMutation.isPending,
                    disabledTitle: gerarPleitoMutation.isPending
                      ? 'Gerando...'
                      : 'Sem permissão para gerar pleito',
                    icon: <FileDown className={OS_TOOLBAR_BTN_ICON} />,
                  },
                  {
                    label: gerarPleitoMutation.isPending ? 'Gerando...' : 'Pleitear 100%',
                    onClick: handlePleitar100PorcentoSelecionadas,
                    disabled: gerarPleitoMutation.isPending,
                    disabledTitle: 'Gerando...',
                    icon: <CheckCircle2 className={OS_TOOLBAR_BTN_ICON} />,
                  },
                  {
                    label: 'Faturar (sem pleito)',
                    onClick: handleFaturarOsSelecionadas,
                    disabled: !canCreateContrato,
                    disabledTitle: 'Sem permissão para faturar',
                    icon: <Plus className={OS_TOOLBAR_BTN_ICON} />,
                  },
                  {
                    label: 'Gerar cronograma mensal',
                    onClick: handleGerarCronogramaMensal,
                    icon: <CalendarDays className={OS_TOOLBAR_BTN_ICON} />,
                  },
                  {
                    label: deletePleitosSelecionadosMutation.isPending
                      ? 'Excluindo...'
                      : 'Excluir selecionadas',
                    onClick: handleExcluirPleitosSelecionados,
                    disabled: !canDeleteOs || deletePleitosSelecionadosMutation.isPending,
                    disabledTitle: deletePleitosSelecionadosMutation.isPending
                      ? 'Excluindo...'
                      : 'Sem permissão para excluir OS',
                    icon: (
                      <Trash2
                        className={`h-4 w-4 shrink-0 ${
                          !canDeleteOs || deletePleitosSelecionadosMutation.isPending
                            ? 'text-gray-400 dark:text-gray-500'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      />
                    ),
                  },
                ]}
              />
            ) : null}
            <CardContent className={cadastroListClasses.cardContent}>
              {loadingPleitos ? (
                <CadastroListLoading message="Carregando ordens de serviço..." />
              ) : filteredPleitos.length === 0 ? (
                // Mesmo vazio das outras listas do sistema (o botão de criar fica no topo).
                <CadastroListEmpty
                  icon={ClipboardList}
                  title={
                    allPleitos.some((p) => !isPleitoHistorico(p))
                      ? 'Nenhuma ordem de serviço encontrada'
                      : 'Nenhuma ordem de serviço cadastrada'
                  }
                  hint={
                    allPleitos.some((p) => !isPleitoHistorico(p))
                      ? 'Tente outro termo na busca, outros filtros ou outro período.'
                      : 'Use "Nova Ordem de Serviço" para cadastrar a primeira.'
                  }
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={pleitosListRange.startItem}
                    endItem={pleitosListRange.endItem}
                    total={filteredPleitos.length}
                    itemLabel="ordem de serviço"
                    itemLabelPlural="ordens de serviço"
                    currentPage={pleitosListPage}
                    totalPages={pleitosListRange.totalPages}
                  />
                <div className={`${cadastroListClasses.tableScroll} overflow-y-hidden`}>
                  <table className="w-full text-sm" data-cc-skip-column-customizer="1">
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="px-3 py-3 text-center text-xs font-medium text-gray-500 dark:text-gray-400 uppercase w-12 align-middle">
                          <div className="flex justify-center">
                            <TableCheckbox
                              checked={allVisibleSelected}
                              indeterminate={someVisibleSelected && !allVisibleSelected}
                              onChange={toggleSelectAllVisiblePleitos}
                              onClick={(e) => e.stopPropagation()}
                              ariaLabel="Selecionar todas as ordens de serviço visíveis"
                            />
                          </div>
                        </th>
                        {(() => {
                          const osHeaders: Record<string, React.ReactNode> = {
                            id: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>ID</th>),
                            os: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>OS</th>),
                            pasta: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Pasta</th>),
                            descricao: (<th className={`${cadastroListClasses.th} align-middle`}>Descrição</th>),
                            local: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Local / Unidade</th>),
                            orcamento: (<th className={`${cadastroListClasses.thNumeric} align-middle`}>Orçamento</th>),
                            complemento: (<th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Complemento/Glosa</th>),
                            pct: (<th className={`${cadastroListClasses.thCenter} align-middle whitespace-nowrap`}>% Pleiteado</th>),
                            valorPleiteado: (<th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Valor pleiteado</th>),
                            restantePleitear: (<th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Restante a pleitear</th>),
                            statusPleito: (<th className={`${cadastroListClasses.thCenter} align-middle whitespace-nowrap`}>Status Pleito</th>),
                            statusFat: (<th className={`${cadastroListClasses.thCenter} align-middle whitespace-nowrap`}>Status Faturamento</th>),
                            total: (<th className={`${cadastroListClasses.thNumeric} align-middle`}>Total</th>),
                            restanteFaturar: (<th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Restante a faturar</th>),
                            obra: (<th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>Obra</th>),
                            lote: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Lote</th>),
                            engenheiro: (<th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>Engenheiro</th>),
                            encarregado: (<th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>Encarregado</th>),
                            dataInicio: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Data início</th>),
                            dataTermino: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Data término</th>),
                            statusOrcamento: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Status orçamento</th>),
                            statusExecucao: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Status execução</th>),
                            acumuladoFaturado: (<th className={`${cadastroListClasses.thNumeric} whitespace-nowrap align-middle`}>Acumulado faturado</th>),
                            pctFaturado: (<th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>% Faturado</th>),
                          };
                          return osColOrder.filter((id) => COL[id]).map((id) => <React.Fragment key={id}>{osHeaders[id]}</React.Fragment>);
                        })()}
                        <th className={`${listTableRowClasses.actionTh} align-middle`}>Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                      {displayedPleitos.map((p) => {
                        const osStatus = getOsStatus(p, billingsForOs, allPleitos);
                        const osStatusFat = getOsStatusFaturamento(p, billingsForOs);
                        const pctPleiteado = getOsPleiteadoPct(p, allPleitos);
                        const restantePleitear = getOsRestantePleitear(p, allPleitos);
                        const restanteFaturar = getOsRestanteFaturar(p, billingsForOs);
                        const isSelected = selectedForPleito.has(p.id);
                        const linkedPleitos = getOsLinkedPleitos(allPleitos, p.divSe);
                        const osFdReprovada = (() => {
                          const isReprovado = (s: string | undefined) => String(s || '').trim().toLowerCase() === 'em_correcao';
                          const orcId = p.linkedOrcamentoId;
                          if (orcId) {
                            const orc = orcamentosLista.find((o) => o.id === orcId);
                            if (orc) return isReprovado(orc.statusAprovacao);
                          }
                          const osDivSe = (p.divSe || '').trim().toLowerCase();
                          const osFolder = (p.folderNumber || '').trim().toLowerCase();
                          if (osDivSe && osFolder) {
                            return orcamentosLista.some((o) =>
                              (o.osCodigo || '').trim().toLowerCase() === osDivSe &&
                              (o.numeroPasta || '').trim().toLowerCase() === osFolder &&
                              isReprovado(o.statusAprovacao)
                            );
                          }
                          if (osDivSe) {
                            return orcamentosLista.some((o) =>
                              (o.osCodigo || '').trim().toLowerCase() === osDivSe &&
                              isReprovado(o.statusAprovacao)
                            );
                          }
                          return false;
                        })();
      const osCells: Record<string, React.ReactNode> = {
        id: (
          <td className={`${cadastroListClasses.tdMono} text-center align-middle`}>
            {p.displayNumber != null ? p.displayNumber : '—'}
          </td>
        ),
        os: (
          <td className={`${cadastroListClasses.tdMono} text-center align-middle`}>
            {stripOsSePrefix(p.divSe) || '—'}
          </td>
        ),
        pasta: (
          <td className={`${cadastroListClasses.tdMono} text-center align-middle`}>
            {(p.folderNumber || '').trim() || '—'}
          </td>
        ),
        descricao: (
                          <td className={`${cadastroListClasses.tdTruncate} align-middle`} title={p.serviceDescription}>
                            <div className="flex items-center gap-2">
                              <span className="block truncate">{p.serviceDescription || '-'}</span>
                              {osFdReprovada && (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">
                                  FD Reprovada
                                </span>
                              )}
                            </div>
                          </td>
        ),
        obra: (
          <td className={`${cadastroListClasses.tdTruncate} align-middle`}>
            {(p as { obra?: string | null }).obra?.trim() || '—'}
          </td>
        ),
        lote: (
          <td className={`${cadastroListClasses.tdCenter} align-middle`}>
            {p.lot?.trim() || '—'}
          </td>
        ),
        engenheiro: (
          <td className={`${cadastroListClasses.td} align-middle whitespace-nowrap`}>
            {p.engineer?.trim() || '—'}
          </td>
        ),
        encarregado: (
          <td className={`${cadastroListClasses.td} align-middle whitespace-nowrap`}>
            {p.supervisor?.trim() || '—'}
          </td>
        ),
        dataInicio: (
          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
            {p.startDate ? formatDate(p.startDate) : '—'}
          </td>
        ),
        dataTermino: (
          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
            {p.endDate ? formatDate(p.endDate) : '—'}
          </td>
        ),
        statusOrcamento: (
          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
            {p.budgetStatus?.trim() || '—'}
          </td>
        ),
        statusExecucao: (
          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
            {p.executionStatus?.trim() || '—'}
          </td>
        ),
        acumuladoFaturado: (
          <td className={`${cadastroListClasses.tdNumeric} align-middle`}>
            {formatCurrency(getOsFaturamentoAcumulado(p, billingsForOs))}
          </td>
        ),
        pctFaturado: (
          <td className={`${cadastroListClasses.tdCenter} align-middle`}>
            {getOsOrcamentoTotal(p) > 0 ? `${((getOsFaturamentoAcumulado(p, billingsForOs) / getOsOrcamentoTotal(p)) * 100).toFixed(1)}%` : '—'}
          </td>
        ),
        local: (
                          <td className={`${cadastroListClasses.tdCenter} align-middle`}>
                            {(p.location || '').trim() || (p.unit || '').trim() ? (
                              <>
                                {(p.location || '').trim() ? <span className="block">{(p.location || '').trim()}</span> : null}
                                {(p.unit || '').trim() ? (
                                  <span className="block text-xs text-gray-500 dark:text-gray-400">{(p.unit || '').trim()}</span>
                                ) : null}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
        ),
        orcamento: (
                          <td className={`${cadastroListClasses.tdNumeric} align-middle font-medium text-gray-900 dark:text-gray-100`}>
                            {p.budget ? formatCurrency(Number(p.budget)) : '-'}
                          </td>
        ),
        complemento: (
                          <td
                            className={`${cadastroListClasses.tdNumeric} align-middle font-medium ${
                              Number(p.budgetComplement) < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-gray-900 dark:text-gray-100'
                            }`}
                          >
                            {p.budgetComplement != null && Number(p.budgetComplement) !== 0
                              ? formatCurrency(Number(p.budgetComplement))
                              : '—'}
                          </td>
        ),
        pct: (
                          <td className={`${cadastroListClasses.tdCenter} align-middle text-gray-900 dark:text-gray-100`}>
                            {pctPleiteado != null ? `${pctPleiteado.toFixed(1)}%` : '—'}
                          </td>
        ),
        valorPleiteado: (
                          <td className={`${cadastroListClasses.tdNumeric} align-middle text-gray-900 dark:text-gray-100`}>
                            {linkedPleitos.length === 0 ? (
                              <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
                            ) : (
                              <div className="flex flex-col items-end gap-0.5">
                                {linkedPleitos.map((lp) => {
                                  const valorLp = lp.billingRequest != null ? Number(lp.billingRequest) : 0;
                                  return (
                                    <span
                                      key={lp.id}
                                      className="block whitespace-nowrap text-xs font-medium tabular-nums"
                                      title={`Pleito ${formatDisplayId(pleitoDisplayIds, lp.id)}`}
                                    >
                                      {formatCurrency(Number.isFinite(valorLp) ? valorLp : 0)}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </td>
        ),
        restantePleitear: (
                          <td className={`${cadastroListClasses.tdNumeric} align-middle text-gray-900 dark:text-gray-100`}>
                            {restantePleitear != null ? formatCurrency(restantePleitear) : '—'}
                          </td>
        ),
        statusPleito: (
                          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${osStatusBadgeClass(osStatus)}`}
                            >
                              {osStatus}
                            </span>
                          </td>
        ),
        statusFat: (
                          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${osStatusBadgeClass(osStatusFat)}`}
                            >
                              {osStatusFat}
                            </span>
                          </td>
        ),
        total: (
                          <td className={`${cadastroListClasses.tdNumeric} align-middle font-semibold text-gray-900 dark:text-gray-100`}>
                            {getOsOrcamentoTotal(p) > 0 ? formatCurrency(getOsOrcamentoTotal(p)) : '-'}
                          </td>
        ),
        restanteFaturar: (
                          <td className={`${cadastroListClasses.tdNumeric} align-middle text-gray-900 dark:text-gray-100`}>
                            {restanteFaturar != null ? formatCurrency(restanteFaturar) : '—'}
                          </td>
        ),
      };
                        return (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedPleitoId(p.id)}
                          className={`group cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/30 ${isSelected ? 'bg-blue-50/50 dark:bg-blue-900/10' : ''}`}
                        >
                          <td className="px-3 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-center">
                              <TableCheckbox
                                checked={isSelected}
                                onChange={(next) => {
                                  if (next) {
                                    setSelectedForPleito((prev) => {
                                      const nextSet = new Set(prev);
                                      nextSet.add(p.id);
                                      return nextSet;
                                    });
                                  } else {
                                    setSelectedForPleito((prev) => {
                                      const nextSet = new Set(prev);
                                      nextSet.delete(p.id);
                                      return nextSet;
                                    });
                                    setValorPleiteado((prev) => {
                                      const nextVal = { ...prev };
                                      delete nextVal[p.id];
                                      return nextVal;
                                    });
                                    setPleitoValorInput((prev) => {
                                      const nextVal = { ...prev };
                                      delete nextVal[p.id];
                                      return nextVal;
                                    });
                                  }
                                }}
                                ariaLabel={`Selecionar ordem de serviço ${formatOsSePastaOrDash(p.divSe, p.folderNumber)}`}
                              />
                            </div>
                          </td>
                          {osColOrder.filter((id) => COL[id]).map((id) => (
                            <React.Fragment key={id}>{osCells[id]}</React.Fragment>
                          ))}
                          <RowActionMenuCell
                            isOpen={isPleitoRowMenuOpen(p.id)}
                            onToggle={(e) => togglePleitoRowActionMenu(p.id, e.currentTarget)}
                            className={`${listTableRowClasses.actionTd} text-right`}
                          />
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {pleitoRowActionMenu && pleitoRowForActionMenu ? (
                    <RowActionMenuPortal
                      menu={pleitoRowActionMenu}
                      onClose={closePleitoRowActionMenu}
                      onEdit={() => {}}
                      onDelete={() => {}}
                      hideDefaultActions
                      extraItems={[
                        {
                          label: 'Editar',
                          onClick: () =>
                            handleEditarPleitoOs(pleitoRowForActionMenu as ContractPleito),
                          disabled: !canEditContrato,
                          disabledTitle: 'Sem permissão para editar',
                          icon: (
                            <Edit2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                          ),
                        },
                        (() => {
                          const p = pleitoRowForActionMenu as ContractPleito & { linkedOrcamentoId?: string | null };
                          let orcMedicaoId = p.linkedOrcamentoId;
                          if (!orcMedicaoId && orcamentosLista.length > 0) {
                            const norm = (s: string) => (s || '').trim().toLowerCase();
                            orcMedicaoId = orcamentosLista.find(
                              (o: { id: string; osCodigo?: string; numeroPasta?: string }) =>
                                norm(o.osCodigo || '') === norm(p.divSe || '') &&
                                norm(o.numeroPasta || '') === norm(p.folderNumber || '')
                            )?.id;
                          }
                          return {
                            label: 'Preencher medição',
                            onClick: () => {
                              closePleitoRowActionMenu();
                              if (orcMedicaoId) setMedicaoOrcamentoId(orcMedicaoId);
                            },
                            disabled: !canAccessOrcamento || !canAccessFaturamentoModulo || !orcMedicaoId,
                            disabledTitle: !orcMedicaoId
                              ? 'Ligue um orçamento a esta OS para preencher a medição'
                              : 'Sem permissão para preencher a medição',
                            icon: <Ruler className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />,
                          };
                        })(),
                        (() => {
                          const p = pleitoRowForActionMenu as ContractPleito & { linkedOrcamentoId?: string | null };
                          let targetOrcId = p.linkedOrcamentoId;
                          if (!targetOrcId && orcamentosLista.length > 0) {
                            const norm = (s: string) => (s || '').trim().toLowerCase();
                            const match = orcamentosLista.find(
                              (o: { id: string; osCodigo?: string; numeroPasta?: string }) =>
                                norm(o.osCodigo || '') === norm(p.divSe || '') &&
                                norm(o.numeroPasta || '') === norm(p.folderNumber || '')
                            );
                            if (match) targetOrcId = match.id;
                          }
                          if (targetOrcId) {
                            return {
                              label: 'Ver orçamento',
                              onClick: () => router.push(`/ponto/contratos/${contractId}/orcamento/${targetOrcId}`),
                              disabled: !canAccessOrcamento,
                              disabledTitle: 'Sem permissão para acessar orçamento',
                              icon: <Eye className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
                            };
                          }
                          return {
                            label: 'Vincular orçamento',
                            onClick: () => {
                              closePleitoRowActionMenu();
                              setVincularOrcamentoId('');
                              setVincularOrcamentoPleito({ id: p.id, divSe: p.divSe });
                            },
                            disabled: !canEditContrato || orcamentosCount === 0,
                            disabledTitle: orcamentosCount === 0 ? 'Nenhum orçamento disponível neste contrato' : 'Sem permissão para editar',
                            icon: <Link2 className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
                          };
                        })(),
                        {
                          label: 'Gerar pleito',
                          onClick: () => handleGerarPleitoParaOs(pleitoRowForActionMenu.id),
                          disabled:
                            !canCreateContrato ||
                            gerarPleitoMutation.isPending ||
                            isOsPleiteada100(pleitoRowForActionMenu, allPleitos),
                          disabledTitle: gerarPleitoMutation.isPending
                            ? 'Gerando...'
                            : isOsPleiteada100(pleitoRowForActionMenu, allPleitos)
                              ? 'OS já pleiteada 100%'
                              : 'Sem permissão para gerar pleito',
                          icon: (
                            <FileDown className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                          ),
                        },
                        {
                          label: 'Faturar (sem pleito)',
                          onClick: () =>
                            openBillingForOs(pleitoRowForActionMenu as ContractPleito),
                          disabled:
                            !canCreateContrato ||
                            isOsConcluida(pleitoRowForActionMenu, billingsForOs),
                          disabledTitle: isOsConcluida(pleitoRowForActionMenu, billingsForOs)
                            ? 'OS já faturada 100%'
                            : 'Sem permissão para faturar',
                          icon: (
                            <Plus className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ),
                        },
                        {
                          label: 'Excluir',
                          onClick: () =>
                            handleExcluirPleitoOs(pleitoRowForActionMenu as ContractPleito),
                          disabled:
                            !canDeleteOs || deletePleitosSelecionadosMutation.isPending,
                          disabledTitle: deletePleitosSelecionadosMutation.isPending
                            ? 'Excluindo...'
                            : 'Sem permissão para excluir OS',
                          icon: (
                            <Trash2 className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                          ),
                        },
                      ]}
                    />
                  ) : null}
                </div>
                <ListPagination
                  currentPage={pleitosListPage}
                  totalPages={pleitosListRange.totalPages}
                  onPageChange={setPleitosListPage}
                />
                </>
              )}
            </CardContent>
              </ContractSurfaceCard>
          </>
          ) : null}

          {mainTab === 'pleitos' && canAccessPleitosModulo ? (
          <ContractHistoricoPleitosPanel contractId={contractId} />
          ) : null}

          {mainTab === 'fluig' && canAccessFluigModulo ? (
          <FluigSolicitacoesPage
            config={{
              embedded: true,
              // Processos G3, G4 e G5 do centro de custo do contrato (seletor no topo, como em Fluig - Processos).
              datasets: ['DataSet_G3FollowUp', 'DataSet_G4FollowUp', G5_RELATORIO_DATASET_ID],
              datasetTabLabels: {
                DataSet_G3FollowUp: 'G3',
                DataSet_G4FollowUp: 'G4',
                [G5_RELATORIO_DATASET_ID]: 'G5',
              },
              g5TitleDatasets: [G5_RELATORIO_DATASET_ID],
              allowedFiliais: null,
              allowedFiliaisDatasets: ['DataSet_G3FollowUp'],
              excludedFiliais: ['FILIAL PB'],
              hideFilialFilter: true,
              showProcessCard: true,
              useEmployeeListLayout: true,
              leadTimeColumn: 'Início Data',
              fixedCostCenter: {
                code: contract?.costCenter?.code,
                name: contract?.costCenter?.name,
              },
              hideSetorSolicitanteFilter: true,
              excludedSetoresSolicitantes: ['Departamento Pessoal', 'Contratos', 'Assistência diretoria Gennesis', 'Jurídico', 'Logística', 'Administrativo'],
            }}
          />
          ) : null}

          {mainTab === 'faturamento' && canAccessFaturamentoModulo ? (
          <ContractSurfaceCard accent={CONTRACT_PAGE_ACCENTS.green}>
            <CardHeader className={`${cadastroListClasses.cardHeader} !pt-5`}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-green-100 p-2 dark:bg-green-900/30 sm:p-3">
                    <Receipt className="h-5 w-5 text-green-600 dark:text-green-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                      Faturamento
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {loadingBillings
                        ? 'Carregando...'
                        : filteredBillings.length === 1
                          ? '1 registro'
                          : `${filteredBillings.length} registros`}
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  {selectedForBilling.size > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => toggleBillingSelectionMenu(e.currentTarget)}
                      className={`relative ${rowActionMenuButtonClass(billingSelectionMenu !== null)}`}
                      aria-label="Ações dos faturamentos selecionados"
                      aria-expanded={billingSelectionMenu !== null}
                      aria-haspopup="menu"
                      title={`Ações (${selectedForBilling.size} selecionado${selectedForBilling.size === 1 ? '' : 's'})`}
                    >
                      <MoreVertical className="h-4 w-4" />
                      <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-green-600 px-1 text-[10px] font-semibold leading-none text-white">
                        {selectedForBilling.size}
                      </span>
                    </button>
                  ) : null}
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="search"
                      value={searchTermBillings}
                      onChange={(e) => setSearchTermBillings(e.target.value)}
                      placeholder="Buscar nota, OS, valor..."
                      className={LIST_SEARCH_INPUT_CLASS}
                    />
                    {searchTermBillings ? (
                      <button
                        type="button"
                        onClick={() => setSearchTermBillings('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className={cadastroListClasses.filterIconButtonWrap}>
                  <button
                    type="button"
                    onClick={() => setShowBillingFilterModal(true)}
                    className={`${cadastroListClasses.filterIconButton} transition-colors ${
                      hasActiveBillingFilter
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtro"
                    title={hasActiveBillingFilter ? 'Filtro (ativo)' : 'Filtro'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveBillingFilter ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  </div>
                  {contract?.allowBillingImportWithoutOsPleito ? (
                    <button
                      type="button"
                      onClick={() => setShowBillingOnlyImportModal(true)}
                      disabled={!canCreateContrato}
                      className={OS_TOOLBAR_BTN_ICON_ONLY}
                      title="Importar"
                      aria-label="Importar"
                    >
                      <Upload className="h-4 w-4" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleExportFaturamentoExcel}
                    disabled={filteredBillings.length === 0}
                    className={OS_TOOLBAR_BTN_ICON_ONLY}
                    title="Exportar"
                    aria-label="Exportar"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBillingModal(true)}
                    disabled={!canCreateContrato}
                    className={OS_TOOLBAR_BTN_PRIMARY}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>Novo Faturamento</span>
                  </button>
                </div>
              </div>
            </CardHeader>
            {billingSelectionMenu ? (
              <RowActionMenuPortal
                menu={billingSelectionMenu}
                onClose={() => setBillingSelectionMenu(null)}
                onEdit={() => {}}
                onDelete={() => {}}
                hideDefaultActions
                extraItems={[
                  {
                    label: deleteBillingMutation.isPending ? 'Excluindo...' : 'Excluir',
                    disabled: deleteBillingMutation.isPending,
                    disabledTitle: 'Excluindo...',
                    onClick: handleRemoverFaturamentosSelecionados,
                    icon: <Trash2 className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
                  },
                ]}
              />
            ) : null}
            <CardContent className={cadastroListClasses.cardContent}>
              {loadingBillings ? (
                <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                  Carregando...
                </div>
              ) : filteredBillings.length === 0 ? (
                <div className="p-8 text-center">
                  <Receipt className="w-12 h-12 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                  <p className="text-gray-500 dark:text-gray-400">
                    {billings.length === 0
                      ? 'Nenhum faturamento cadastrado.'
                      : searchTermBillings.trim() || hasActiveBillingFilter
                        ? 'Nenhum faturamento encontrado com os filtros atuais.'
                        : `Nenhum faturamento no período selecionado (${formatContratoPeriodRangeLabel(periodFrom, periodTo)}).`}
                  </p>
                  {billings.length > 0 &&
                  !(searchTermBillings.trim() || hasActiveBillingFilter) ? (
                    <button
                      type="button"
                      onClick={() => handlePeriodChange('', '')}
                      className="mt-3 text-green-600 dark:text-green-400 hover:underline text-sm font-medium"
                    >
                      Ver {billings.length} faturamento{billings.length === 1 ? '' : 's'} em todo o contrato
                    </button>
                  ) : (
                    <button
                      onClick={() => setShowBillingModal(true)}
                      disabled={!canCreateContrato}
                      className="mt-3 text-green-600 dark:text-green-400 hover:underline disabled:opacity-50 disabled:no-underline text-sm font-medium"
                    >
                      Cadastrar primeiro faturamento
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <CadastroListSummary
                    startItem={billingsListRange.startItem}
                    endItem={billingsListRange.endItem}
                    total={filteredBillings.length}
                    itemLabel="registro"
                    itemLabelPlural="registros"
                    currentPage={billingsListPage}
                    totalPages={billingsListRange.totalPages}
                  />
                <div className={cadastroListClasses.tableScroll}>
                  <table className="w-full text-sm" data-cc-skip-column-customizer="1">
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="w-12 px-3 py-3 text-center text-xs font-medium uppercase text-gray-500 dark:text-gray-400 align-middle">
                          <div className="flex justify-center">
                            <TableCheckbox
                              checked={allVisibleBillingsSelected}
                              indeterminate={someVisibleBillingsSelected && !allVisibleBillingsSelected}
                              onChange={toggleSelectAllVisibleBillings}
                              onClick={(e) => e.stopPropagation()}
                              ariaLabel="Selecionar faturamentos visíveis"
                            />
                          </div>
                        </th>
                        <th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>ID</th>
                        <th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>OS / SE</th>
                        <th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Pleito</th>
                        <th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>Nº NF</th>
                        <th className={`${cadastroListClasses.th} whitespace-nowrap align-middle`}>Medição</th>
                        <th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Data emissão</th>
                        <th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Valor bruto</th>
                        <th className={`${cadastroListClasses.thNumeric} align-middle whitespace-nowrap`}>Valor líquido</th>
                        <th className={`${cadastroListClasses.thCenter} whitespace-nowrap align-middle`}>Status</th>
                        <th className={`${listTableRowClasses.actionTh} align-middle`}>Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                      {displayedBillings.map((b) => {
                        const liquidoMissing = isNetValueMissing(b);
                        const fatStatus = liquidoMissing ? 'Líquido pendente' : 'Faturado';
                        const isSelected = selectedForBilling.has(b.id);
                        return (
                        <tr
                          key={b.id}
                          onClick={() => setSelectedBilling(b)}
                          className={`${listTableRowClasses.trNavigable} ${isSelected ? 'bg-green-50/50 dark:bg-green-900/10' : ''}`}
                        >
                          <td className="px-3 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-center">
                              <TableCheckbox
                                checked={isSelected}
                                onChange={(checked) =>
                                  setSelectedForBilling((prev) => {
                                    const next = new Set(prev);
                                    if (checked) next.add(b.id);
                                    else next.delete(b.id);
                                    return next;
                                  })
                                }
                                ariaLabel={`Selecionar faturamento ${formatDisplayId(billingDisplayIds, b.id)}`}
                              />
                            </div>
                          </td>
                          <td className={`${cadastroListClasses.tdMono} align-middle whitespace-nowrap`}>
                            {formatDisplayId(billingDisplayIds, b.id)}
                          </td>
                          <td className={`${cadastroListClasses.tdMono} align-middle whitespace-nowrap`}>
                            {formatOsSePastaOrDash(b.serviceOrder, folderForDivSe(allPleitos, b.serviceOrder))}
                          </td>
                          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
                            {b.pleitoId ? (
                              <span className="font-mono text-xs font-medium text-gray-900 dark:text-gray-100">
                                {formatDisplayId(pleitoDisplayIds, b.pleitoId)}
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
                            )}
                          </td>
                          <td className={`${cadastroListClasses.tdMono} align-middle whitespace-nowrap`}>
                            {(b.invoiceNumber || '').trim() || '—'}
                          </td>
                          <td className={`${cadastroListClasses.td} align-middle whitespace-nowrap text-gray-900 dark:text-gray-100`}>
                            {formatMedicao(b)}
                          </td>
                          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap text-gray-900 dark:text-gray-100`}>
                            {formatDate(b.issueDate)}
                          </td>
                          <td className={`${cadastroListClasses.tdNumeric} align-middle font-medium text-gray-900 dark:text-gray-100`}>
                            {formatCurrency(b.grossValue)}
                          </td>
                          <td className={`${cadastroListClasses.tdNumeric} align-middle text-gray-900 dark:text-gray-100`}>
                            {liquidoMissing ? '—' : formatCurrency(b.netValue)}
                          </td>
                          <td className={`${cadastroListClasses.tdCenter} align-middle whitespace-nowrap`}>
                            <span className={billingAndamentoBadgeClass(fatStatus)}>
                              {fatStatus}
                            </span>
                          </td>
                          <RowActionMenuCell
                            isOpen={isBillingRowMenuOpen(b.id)}
                            onToggle={(e) => toggleBillingRowActionMenu(b.id, e.currentTarget)}
                          />
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {billingRowActionMenu && billingRowForActionMenu ? (
                    <RowActionMenuPortal
                      menu={billingRowActionMenu}
                      onClose={closeBillingRowActionMenu}
                      onEdit={() => {}}
                      onDelete={() => {}}
                      hideDefaultActions
                      extraItems={[
                        {
                          label: deleteBillingMutation.isPending ? 'Excluindo...' : 'Excluir',
                          onClick: () => handleRemoverFaturamento(billingRowForActionMenu),
                          disabled: deleteBillingMutation.isPending,
                          disabledTitle: 'Excluindo...',
                          icon: (
                            <Trash2 className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                          ),
                        },
                      ]}
                    />
                  ) : null}
                </div>
                <ListPagination
                  currentPage={billingsListPage}
                  totalPages={billingsListRange.totalPages}
                  onPageChange={setBillingsListPage}
                />
                </>
              )}
            </CardContent>
              </ContractSurfaceCard>
          ) : null}

          {mainTab === 'dados' && canAccessGestorTabs ? (
            <ContractSurfaceCard>
              <CardHeader className={`${cadastroListClasses.cardHeader} !pt-5`}>
                <div className={cadastroListClasses.cardHeaderRow}>
                  <div className={cadastroListClasses.cardHeaderIconRow}>
                    <div className="rounded-lg bg-blue-100 p-2 dark:bg-blue-900/30 sm:p-3">
                      <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400 sm:h-6 sm:w-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                        Dados do contrato
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        Contrato nº {contract.number}
                      </p>
                    </div>
                  </div>
                  <div className={cadastroListClasses.cardToolbar}>
                    <button
                      type="button"
                      onClick={() => setShowAddendumModal(true)}
                      className={OS_TOOLBAR_BTN}
                      title="Cadastrar aditivo"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Aditivo</span>
                    </button>
                    <button
                      type="button"
                      disabled={isAllYears}
                      onClick={() => {
                        setAdjFormYear(safeSelectedYear);
                        setShowValorAnualAdjustModal(true);
                      }}
                      className={OS_TOOLBAR_BTN}
                      title="Ajustar valor anual"
                    >
                      <Edit2 className="h-4 w-4" />
                      <span>Valor anual</span>
                    </button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className={cadastroListClasses.cardContent}>
                <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Nome
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">{contract.name || '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Número
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">{contract.number || '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Centro de custo
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                      {contract.costCenter
                        ? `${contract.costCenter.code}${contract.costCenter.name ? ` · ${contract.costCenter.name}` : ''}`
                        : '—'}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Início
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">{formatDate(contract.startDate)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Término
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">{formatDate(contract.endDate)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Duração
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                      {contractYearsCount > 0 ? `${contractYearsCount} ano(s)` : '—'}
                      {contractVigenciaMonthCount > 0 ? ` · ${contractVigenciaMonthCount} mês(es)` : ''}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Valor contratual
                    </dt>
                    <dd className="mt-1 text-sm tabular-nums text-gray-900 dark:text-gray-100">
                      {formatCurrency(contract.valuePlusAddenda)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Aditivos
                    </dt>
                    <dd className="mt-1 text-sm tabular-nums text-gray-900 dark:text-gray-100">
                      {totalAddenda === 0
                        ? 'Sem aditivos'
                        : `${totalAddenda >= 0 ? '+' : ''}${formatCurrency(totalAddenda)}`}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Total
                    </dt>
                    <dd className="mt-1 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                      {formatCurrency(valorMaisAditivosTotal)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Valor anual
                    </dt>
                    <dd className="mt-1 text-sm tabular-nums text-gray-900 dark:text-gray-100">
                      {isAllYears
                        ? 'Selecione um ano no filtro'
                        : valorAnualAjustado !== null
                          ? formatCurrency(valorAnualAjustado)
                          : '—'}
                    </dd>
                    {!isAllYears ? (
                      <p className="mt-1 text-[11px] text-gray-400 dark:text-gray-500">
                        Referência {safeSelectedYear}
                        {contractMonthsInSelectedYear > 0 ? ` · ${contractMonthsInSelectedYear} mês(es)` : ''}
                      </p>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Importar faturamento sem OS
                    </dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                      {contract.allowBillingImportWithoutOsPleito ? 'Sim' : 'Não'}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </ContractSurfaceCard>
          ) : null}

          {mainTab === 'dados' && canAccessGestorTabs ? (
            <ContractSurfaceCard>
              <CardHeader className={`${cadastroListClasses.cardHeader} !pt-5`}>
                <div className={cadastroListClasses.cardHeaderRow}>
                  <div className={cadastroListClasses.cardHeaderIconRow}>
                    <div className="rounded-lg bg-blue-100 p-2 dark:bg-blue-900/30 sm:p-3">
                      <History className="h-5 w-5 text-blue-600 dark:text-blue-400 sm:h-6 sm:w-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 sm:text-xl">
                        Histórico de aditivos
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {addenda.length === 0
                          ? 'Nenhum aditivo cadastrado'
                          : `${addenda.length} aditivo(s) · ${totalAddenda >= 0 ? '+' : ''}${formatCurrency(totalAddenda)}`}
                      </p>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className={cadastroListClasses.cardContent}>
                {addenda.length === 0 ? (
                  <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                    Use o botão Aditivo para cadastrar o primeiro.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="w-full table-fixed">
                      <colgroup>
                        <col className="w-[12%]" />
                        <col className="w-[16%]" />
                        <col className="w-[22%]" />
                        <col className="w-[26%]" />
                        <col />
                      </colgroup>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr className="text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
                          <th className="px-3 py-3 text-center font-medium">Nº</th>
                          <th className="px-3 py-3 text-center font-medium">Data</th>
                          <th className="px-3 py-3 text-center font-medium">Valor do aditivo</th>
                          <th className="px-3 py-3 text-center font-medium">Valor do contrato após o aditivo</th>
                          <th className="px-3 py-3 text-center font-medium">Observação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-700/80">
                        {(() => {
                          let running = Number(contract.valuePlusAddenda) || 0;
                          return addenda.map((a) => {
                            running += Number(a.amount) || 0;
                            return (
                              <tr key={a.id} className="text-sm text-gray-900 dark:text-gray-100">
                                <td className="whitespace-nowrap px-3 py-3 text-center font-medium">{a.addendumNumber || '—'}</td>
                                <td className="whitespace-nowrap px-3 py-3 text-center">{formatDate(a.effectiveDate)}</td>
                                <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums">
                                  {Math.abs(a.amount) < 1e-9 ? 'Sem valor' : `${a.amount >= 0 ? '+' : ''}${formatCurrency(a.amount)}`}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-gray-600 dark:text-gray-300">
                                  {formatCurrency(running)}
                                </td>
                                <td className="px-3 py-3 text-center text-gray-600 dark:text-gray-300">{a.note || '—'}</td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                      <tfoot className="border-t-2 border-gray-300 dark:border-gray-600">
                        <tr className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          <td className="px-3 py-3 text-center">Total</td>
                          <td className="px-3 py-3 text-center" />
                          <td className="px-3 py-3 text-center tabular-nums">
                            {totalAddenda >= 0 ? '+' : ''}
                            {formatCurrency(totalAddenda)}
                          </td>
                          <td className="px-3 py-3 text-center tabular-nums">{formatCurrency(valorMaisAditivosTotal)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </CardContent>
            </ContractSurfaceCard>
          ) : null}

          <ContractGastosResumoModal
            isOpen={gastosResumoModal != null}
            onClose={() => setGastosResumoModal(null)}
            title={gastosResumoModalTitle}
            naturezaRows={gastosResumoModalNaturezaRows}
          />

          <Modal
            isOpen={showPaidNaturezaModal}
            onClose={() => {
              setShowPaidNaturezaModal(false);
              setNaturezaModalMesIdx(null);
              setExpandedNaturezaKey(null);
            }}
            title={naturezaModalTitulo}
            size="xl"
          >
            <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">
              {naturezaModalMesIdx === null
                ? 'Naturezas que entram no Total Pago deste contrato (centro de custo no relatório RM).'
                : `Gastos do mês com data de pagamento no RM (${safeSelectedYear}).`}
            </p>
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-500">
              Clique em uma natureza para expandir os lançamentos
              {rmLinhasDetalheFonte === 'solicitacoes'
                ? ' (data de pagamento no RM).'
                : rmLinhasDetalheFonte === 'paid'
                  ? ' (relatório financeiro RM — detalhe de solicitações indisponível).'
                  : '.'}
            </p>
            {naturezaModalRowsAtivos.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                {naturezaModalMesIdx === null
                  ? 'Nenhuma natureza com valor no RM para este contrato.'
                  : 'Nenhuma natureza com lançamento detalhado neste mês.'}
              </p>
            ) : (
              <div className="table-scroll max-h-[70vh]">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                  <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Natureza
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Valor
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Lançamentos
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-900">
                    {naturezaModalRowsAtivos.map((row) => {
                      const naturezaKey = normalizeNaturezaLabel(row.natureza);
                      const isExpanded = expandedNaturezaKey === naturezaKey;
                      const linhas = solicitacoesLinesAtivos.get(naturezaKey) ?? [];
                      const linhasTotal = linhas.reduce((s, l) => s + l.valor, 0);

                      return (
                        <React.Fragment key={row.natureza}>
                          <tr
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setExpandedNaturezaKey(isExpanded ? null : naturezaKey)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedNaturezaKey(isExpanded ? null : naturezaKey);
                              }
                            }}
                            className={`cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50 ${
                              isExpanded ? 'bg-gray-50 dark:bg-gray-800/60' : ''
                            }`}
                          >
                            <td className="px-4 py-3 text-sm text-gray-900 dark:text-gray-100">
                              <span className="flex items-start gap-2">
                                <ChevronDown
                                  className={`mt-0.5 h-4 w-4 shrink-0 text-gray-400 transition-transform ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                                <span>{row.natureza}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right text-sm font-medium text-gray-900 dark:text-gray-100">
                              {row.total.toLocaleString('pt-BR', {
                                style: 'currency',
                                currency: 'BRL'
                              })}
                            </td>
                            <td className="px-4 py-3 text-right text-sm text-gray-600 dark:text-gray-400">
                              {row.count}
                            </td>
                          </tr>
                          {isExpanded ? (
                            <tr>
                              <td colSpan={3} className="px-4 py-3">
                                {linhas.length === 0 ? (
                                  <p className="py-2 text-center text-sm text-gray-500 dark:text-gray-400">
                                    Nenhum lançamento detalhado retornado pelo RM para esta natureza.
                                    Reinicie a API após atualizar o backend se o detalhe ainda não carregar.
                                  </p>
                                ) : (
                                  <div className="table-scroll rounded-lg border border-gray-200 dark:border-gray-700">
                                    <table className="min-w-full text-sm">
                                      <thead className="bg-white dark:bg-gray-900">
                                        <tr>
                                          <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                            Data pagamento
                                          </th>
                                          <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                            Competência
                                          </th>
                                          <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                            Valor
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900">
                                        {linhas.map((linha, idx) => (
                                          <tr key={`${linha.dataISO ?? 'nd'}-${linha.valor}-${idx}`}>
                                            <td className="whitespace-nowrap px-3 py-2 text-gray-800 dark:text-gray-200">
                                              {linha.dataISO
                                                ? formatDate(linha.dataISO)
                                                : '—'}
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2 text-gray-600 dark:text-gray-400">
                                              {linha.competencia ?? '—'}
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-gray-900 dark:text-gray-100">
                                              {linha.valor.toLocaleString('pt-BR', {
                                                style: 'currency',
                                                currency: 'BRL'
                                              })}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                      <tfoot className="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800">
                                        <tr>
                                          <td
                                            colSpan={2}
                                            className="px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-400"
                                          >
                                            {linhas.length}{' '}
                                            {linhas.length === 1 ? 'lançamento' : 'lançamentos'}
                                            {linhas.length < row.count
                                              ? ` (amostra; total RM: ${row.count})`
                                              : ''}
                                          </td>
                                          <td className="px-3 py-2 text-right text-sm font-semibold text-gray-900 dark:text-gray-100">
                                            {linhasTotal.toLocaleString('pt-BR', {
                                              style: 'currency',
                                              currency: 'BRL'
                                            })}
                                          </td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t-2 border-gray-200 bg-gray-50 dark:border-gray-600 dark:bg-gray-800">
                    <tr>
                      <td className="px-4 py-3 text-sm font-semibold text-gray-900 dark:text-gray-100">
                        Total
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-gray-900 dark:text-gray-100">
                        {naturezaModalTotalAtivo.toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL'
                        })}
                      </td>
                      <td className="px-4 py-3 text-right text-sm text-gray-600 dark:text-gray-400">
                        {naturezaModalRowsAtivos.reduce((s, r) => s + r.count, 0)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Modal>

          {/* Modal filtros — Ordem de Serviço */}
          <Modal
            isOpen={showPleitosFilterModal}
            onClose={() => setShowPleitosFilterModal(false)}
            title="Filtros — Ordem de Serviço"
            size="md"
          >
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Status Pleito
                </label>
                <StringSingleSelectDropdown
                  value={filterOsStatus}
                  onChange={setFilterOsStatus}
                  options={FILTER_OS_STATUS_OPTIONS}
                  allowEmpty={false}
                  className="w-full"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Status Faturamento
                </label>
                <StringSingleSelectDropdown
                  value={filterOsStatusFat}
                  onChange={setFilterOsStatusFat}
                  options={FILTER_OS_STATUS_FATURAMENTO_OPTIONS}
                  allowEmpty={false}
                  className="w-full"
                />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <Button type="button" variant="outline" onClick={clearPleitosFilters}>
                  Limpar filtros
                </Button>
                <Button type="button" onClick={() => setShowPleitosFilterModal(false)}>
                  Fechar
                </Button>
              </div>
            </div>
          </Modal>

          {/* Modal exportar — Ordem de Serviço */}
          <Modal
            isOpen={showOsExportModal}
            onClose={() => !exportingOsPdf && setShowOsExportModal(false)}
            title="Exportar ordens de serviço"
            size="sm"
          >
            <div className="space-y-3">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Escolha o formato de exportação
                {filteredPleitos.length > 0
                  ? ` (${filteredPleitos.length} ordem${filteredPleitos.length === 1 ? '' : 'ns'}).`
                  : '.'}
              </p>
              <button
                type="button"
                onClick={handleExportOsExcel}
                disabled={filteredPleitos.length === 0 || exportingOsPdf}
                className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700/60"
              >
                <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Excel</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Arquivo .xlsx</p>
                </div>
              </button>
              <button
                type="button"
                onClick={handleExportOsPdf}
                disabled={filteredPleitos.length === 0 || exportingOsPdf}
                className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700/60"
              >
                <FileDown className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                <div>
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    {exportingOsPdf ? 'Gerando PDF…' : 'PDF'}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Arquivo .pdf</p>
                </div>
              </button>
              <div className="flex justify-end border-t border-gray-200 pt-3 dark:border-gray-700">
                <Button
                  type="button"
                  variant="outline"
                  disabled={exportingOsPdf}
                  onClick={() => setShowOsExportModal(false)}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          </Modal>

          <OsPleitoBillingImportModal
            isOpen={showOsImportModal}
            onClose={() => setShowOsImportModal(false)}
            contractId={contractId}
            existingPleitos={allPleitos}
            billings={billings}
            canDelete={canDeleteOs}
            onImported={() => {
              void queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
              void queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] });
              void queryClient.invalidateQueries({ queryKey: ['pleitos-divse-list'] });
            }}
          />

          <BillingOnlyImportModal
            isOpen={showBillingOnlyImportModal}
            onClose={() => setShowBillingOnlyImportModal(false)}
            contractId={contractId}
            onImported={() => {
              void queryClient.invalidateQueries({ queryKey: ['contract-billings', contractId] });
            }}
          />

          {/* Modal filtros — Produção Semanal */}
          <Modal
            isOpen={showProductionFilterModal}
            onClose={() => setShowProductionFilterModal(false)}
            title="Filtros — Produção Semanal"
            size="md"
          >
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  OS / SE
                </label>
                <input
                  type="text"
                  value={filterProductionOsSe}
                  onChange={(e) => setFilterProductionOsSe(e.target.value)}
                  placeholder="Filtrar por OS / SE"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Responsável
                </label>
                <input
                  type="text"
                  value={filterProductionResponsible}
                  onChange={(e) => setFilterProductionResponsible(e.target.value)}
                  placeholder="Filtrar por responsável"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <Button type="button" variant="outline" onClick={clearProductionFilters}>
                  Limpar filtros
                </Button>
                <Button type="button" onClick={() => setShowProductionFilterModal(false)}>
                  Fechar
                </Button>
              </div>
            </div>
          </Modal>

          {/* Modal filtros — Faturamento */}
          <Modal
            isOpen={showBillingFilterModal}
            onClose={() => setShowBillingFilterModal(false)}
            title="Filtros — Faturamento"
            size="md"
          >
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  OS / SE
                </label>
                <input
                  type="text"
                  value={filterBillingOsSe}
                  onChange={(e) => setFilterBillingOsSe(e.target.value)}
                  placeholder="Filtrar por OS / SE"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Nº Nota Fiscal
                </label>
                <input
                  type="text"
                  value={filterBillingInvoice}
                  onChange={(e) => setFilterBillingInvoice(e.target.value)}
                  placeholder="Filtrar por nota fiscal"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Valor bruto
                </label>
                <input
                  type="text"
                  value={filterBillingGross}
                  onChange={(e) => setFilterBillingGross(e.target.value)}
                  placeholder="Filtrar por valor"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <Button type="button" variant="outline" onClick={clearBillingFilters}>
                  Limpar filtros
                </Button>
                <Button type="button" onClick={() => setShowBillingFilterModal(false)}>
                  Fechar
                </Button>
              </div>
            </div>
          </Modal>

          {/* Modal de aditivos do contrato */}
          {showAddendumModal && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={requestCloseAddendumModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <Plus className="w-5 h-5" />
                    Aditivos do contrato
                  </h3>
                  <button type="button" onClick={requestCloseAddendumModal} className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Cada aditivo recalcula a meta ideal a partir da data informada até o fim da vigência.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Data *
                      </label>
                      <DatePickerField
                        value={addendumDate}
                        onChange={setAddendumDate}
                        placeholder="dd/mm/aaaa"
                        aria-label="Data do aditivo"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Valor (R$)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">
                          R$
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0,00"
                          value={addendumAmount}
                          onChange={(e) => setAddendumAmount(maskAjusteValorInput(e.target.value))}
                          className="h-10 w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                        />
                      </div>
                    </div>
                    <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => {
                        const amount = addendumAmount.trim() === '' ? 0 : parseAjusteValorInput(addendumAmount);
                        if (!addendumDate) return toast.error('Informe a data do aditivo');
                        if (Number.isNaN(amount)) return toast.error('Valor do aditivo inválido');
                        if (Math.abs(amount) < 1e-9 && !addendumNote.trim()) {
                          return toast.error('Aditivo sem valor precisa de uma observação (ex.: aditivo de prazo)');
                        }
                        createAddendumMutation.mutate({
                          effectiveDate: addendumDate,
                          amount,
                          note: addendumNote.trim() || null,
                          addendumNumber: addendumNumber.trim() || null
                        });
                      }}
                      className="h-10 w-full px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 text-sm font-medium"
                      disabled={createAddendumMutation.isPending}
                    >
                      {createAddendumMutation.isPending ? 'Salvando…' : 'Adicionar'}
                    </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Nº do aditivo
                      </label>
                      <input
                        type="text"
                        placeholder="Ex.: 2º TA"
                        value={addendumNumber}
                        onChange={(e) => setAddendumNumber(e.target.value)}
                        className="h-10 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Observação
                      </label>
                      <input
                        type="text"
                        placeholder="Observação (opcional)"
                        value={addendumNote}
                        onChange={(e) => setAddendumNote(e.target.value)}
                        className="h-10 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                      />
                    </div>
                  </div>
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
                    <table className="w-full">
                      <thead className="bg-gray-50 dark:bg-gray-900/40">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs text-gray-500">Nº</th>
                          <th className="px-3 py-2 text-left text-xs text-gray-500">Data</th>
                          <th className="px-3 py-2 text-left text-xs text-gray-500">Valor</th>
                          <th className="px-3 py-2 text-left text-xs text-gray-500">Obs.</th>
                          <th className="px-3 py-2 text-right text-xs text-gray-500">Ação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {addenda.length === 0 ? (
                          <tr>
                            <td className="px-3 py-3 text-sm text-gray-500" colSpan={5}>Nenhum aditivo cadastrado.</td>
                          </tr>
                        ) : addenda.map((a) => (
                          <tr key={a.id} className="border-t border-gray-200 dark:border-gray-700">
                            <td className="px-3 py-2 text-sm font-medium text-gray-900 dark:text-gray-100">{a.addendumNumber || '-'}</td>
                            <td className="px-3 py-2 text-sm text-gray-900 dark:text-gray-100">{formatDate(a.effectiveDate)}</td>
                            <td className="px-3 py-2 text-sm text-gray-900 dark:text-gray-100">{Math.abs(a.amount) < 1e-9 ? 'Sem valor' : `${a.amount >= 0 ? '+' : ''}${formatCurrency(a.amount)}`}</td>
                            <td className="px-3 py-2 text-sm text-gray-600 dark:text-gray-300">{a.note || '-'}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                                onClick={() => deleteAddendumMutation.mutate(a.id)}
                                title="Excluir aditivo"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </AppModalOverlay>
          )}
          {addendumModalConfirmUi}

          {/* Modal ajuste valor anual (orçamento do órgão) */}
          {showValorAnualAdjustModal && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={requestCloseValorAnualAdjustModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <Edit2 className="w-5 h-5" />
                    Ajuste do valor anual
                  </h3>
                  <button
                    type="button"
                    onClick={requestCloseValorAnualAdjustModal}
                    className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Informe o <strong>ajuste</strong> (positivo ou negativo) e a <strong>data</strong>. Só o valor do ajuste
                    é redistribuído nas metas do <strong>mês da data até dezembro daquele ano</strong> — a meta mensal
                    não é recalculada pela fatia anual inteira. Anos seguintes e o quadro &quot;Valor + Aditivos&quot; não mudam.
                    Aditivos em &quot;Valor + Aditivos&quot; seguem outra regra e alteram a meta até o fim da vigência.
                  </p>
                  {valorAnualBase !== null && (
                    <p className="text-sm text-gray-700 dark:text-gray-300">
                      Valor anual base: <span className="font-medium">{formatCurrency(valorAnualBase)}</span>
                    </p>
                  )}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Ano civil</label>
                    <StringSingleSelectDropdown
                      value={String(adjFormYear)}
                      onChange={(v) => setAdjFormYear(Number(v))}
                      options={adjYearSelectOptions}
                      allowEmpty={false}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Ajuste (R$){' '}
                      <span className="font-normal text-gray-500">positivo soma, negativo retira</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={adjFormDeltaStr}
                        onChange={(e) => setAdjFormDeltaStr(maskAjusteValorInput(e.target.value))}
                        placeholder="0,00"
                        className="w-full h-10 pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Data do aditivo *
                    </label>
                    <DatePickerField
                      value={adjFormDate}
                      onChange={setAdjFormDate}
                      placeholder="dd/mm/aaaa"
                      aria-label="Data do aditivo"
                    />
                  </div>
                  {valorAnualBase !== null && (
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Referência (base + aditivo no ano):{' '}
                      <span className="font-semibold text-gray-900 dark:text-gray-100">
                        {formatCurrency(
                          valorAnualBase + (parseAjusteValorInput(adjFormDeltaStr || '0') || 0)
                        )}
                      </span>
                      <span className="block mt-1 text-xs">
                        A meta ideal pós-aditivo não é esse valor ÷ 12; use a tabela Controle Geral para ver o rateio.
                      </span>
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      disabled={saveAnnualAdjustmentMutation.isPending || clearAnnualAdjustmentMutation.isPending}
                      onClick={() => {
                        clearAnnualAdjustmentMutation.mutate(adjFormYear);
                      }}
                      className="h-10 px-4 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 text-sm font-medium"
                    >
                      {clearAnnualAdjustmentMutation.isPending ? 'Removendo…' : 'Remover ajuste'}
                    </button>
                    <button
                      type="button"
                      disabled={saveAnnualAdjustmentMutation.isPending || clearAnnualAdjustmentMutation.isPending}
                      onClick={() => {
                        const delta = parseAjusteValorInput(adjFormDeltaStr || '0');
                        if (!adjFormDate.trim()) {
                          toast.error('Informe a data do aditivo');
                          return;
                        }
                        if (Number.isNaN(delta) || Math.abs(delta) < 1e-9) {
                          toast.error('Informe um valor de ajuste diferente de zero ou use Remover ajuste');
                          return;
                        }
                        saveAnnualAdjustmentMutation.mutate({
                          year: adjFormYear,
                          budgetAdjustmentDelta: delta,
                          budgetAdjustmentEffectiveDate: adjFormDate
                        });
                      }}
                      className="h-10 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 text-sm font-medium"
                    >
                      {saveAnnualAdjustmentMutation.isPending ? 'Salvando…' : 'Salvar'}
                    </button>
                  </div>
                </div>
              </div>
            </AppModalOverlay>
          )}
          {valorAnualAdjustModalConfirmUi}

          {/* Modal Cadastrar Produção Semanal */}
          {showProductionModal && !editingProduction && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50">
              <div className="absolute inset-0" onClick={requestCloseProductionModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <BarChart3 className="w-5 h-5" />
                    Cadastrar Produção Semanal
                  </h3>
                  <button
                    onClick={requestCloseProductionModal}
                    className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form onSubmit={handleProductionSubmit} className="p-6 space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Data</label>
                    <DatePickerField
                      value={productionForm.fillingDate || toInputDate(new Date())}
                      onChange={(fillingDate) => setProductionForm({ ...productionForm, fillingDate })}
                      placeholder="dd/mm/aaaa"
                      aria-label="Data do preenchimento"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Data em que o preenchimento está sendo realizado. Semana:{' '}
                      {formatProductionWeekDate(productionForm.fillingDate || toInputDate(new Date()))}.
                    </p>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">OS / SE</label>
                    <StringSingleSelectDropdown
                      value={productionForm.divSe}
                      onChange={(divSe) => setProductionForm({ ...productionForm, divSe })}
                      options={divSeSelectOptions}
                      allowEmpty
                      emptyOptionLabel="Nenhuma"
                      placeholder="Selecionar OS / SE"
                      searchPlaceholder="Pesquisar OS / SE..."
                      emptyOptionsMessage="Nenhuma OS cadastrada neste contrato."
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor da Produção Semanal *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                      <input
                        type="text"
                        value={productionForm.weeklyProductionValue}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '');
                          const formatted = v ? (Number(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
                          setProductionForm({ ...productionForm, weeklyProductionValue: formatted });
                        }}
                        className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                        placeholder="0,00"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                    <button
                      type="button"
                      onClick={requestCloseProductionModal}
                      className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={createProductionMutation.isPending}
                      className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
                    >
                      {createProductionMutation.isPending ? 'Salvando...' : 'Cadastrar'}
                    </button>
                  </div>
                </form>
              </div>
            </AppModalOverlay>
          )}
          {productionModalConfirmUi}

          {/* Modal Editar Produção Semanal */}
          {editingProduction && selectedProduction && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50">
              <div className="absolute inset-0" onClick={requestCloseEditingProduction} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <BarChart3 className="w-5 h-5" />
                    Editar Produção Semanal
                  </h3>
                  <button
                    onClick={requestCloseEditingProduction}
                    className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form onSubmit={handleProductionEditSubmit} className="p-6 space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Data</label>
                    <DatePickerField
                      value={
                        productionEditForm.fillingDate ||
                        (selectedProduction?.fillingDate ? toInputDate(selectedProduction.fillingDate) : '')
                      }
                      onChange={(fillingDate) => setProductionEditForm({ ...productionEditForm, fillingDate })}
                      placeholder="dd/mm/aaaa"
                      aria-label="Data do preenchimento"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Data em que o preenchimento foi realizado. Semana:{' '}
                      {formatProductionWeekDate(
                        productionEditForm.fillingDate || selectedProduction?.fillingDate
                      )}
                      .
                    </p>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">OS / SE</label>
                    <StringSingleSelectDropdown
                      value={productionEditForm.divSe}
                      onChange={(divSe) => setProductionEditForm({ ...productionEditForm, divSe })}
                      options={divSeSelectOptions}
                      allowEmpty
                      emptyOptionLabel="Nenhuma"
                      placeholder="Selecionar OS / SE"
                      searchPlaceholder="Pesquisar OS / SE..."
                      emptyOptionsMessage="Nenhuma OS cadastrada neste contrato."
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor da Produção Semanal *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                      <input
                        type="text"
                        value={productionEditForm.weeklyProductionValue}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '');
                          const formatted = v ? (Number(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
                          setProductionEditForm({ ...productionEditForm, weeklyProductionValue: formatted });
                        }}
                        className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                        placeholder="0,00"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Responsável pelo Preenchimento *</label>
                    <input
                      type="text"
                      required
                      value={productionEditForm.responsiblePerson}
                      onChange={(e) => setProductionEditForm({ ...productionEditForm, responsiblePerson: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                      placeholder="Nome do responsável"
                    />
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                    <button
                      type="button"
                      onClick={requestCloseEditingProduction}
                      className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={updateProductionMutation.isPending}
                      className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
                    >
                      {updateProductionMutation.isPending ? 'Salvando...' : 'Salvar'}
                    </button>
                  </div>
                </form>
              </div>
            </AppModalOverlay>
          )}
          {editingProductionConfirmUi}

          {/* Modal Cadastrar Faturamento */}
          <Modal
            isOpen={showOsFaturarModal}
            onClose={() => {
              if (isSavingOsFaturar) return;
              setShowOsFaturarModal(false);
            }}
            title="Faturar OS selecionadas"
            size="md"
            elevated
          >
            <div className="space-y-4">
              <div>
                <p className="mb-3 text-sm font-medium text-gray-700 dark:text-gray-300">
                  Tipo de faturamento
                </p>
                <div className="space-y-2">
                  <OsFaturamentoModeRadio
                    checked={osFaturarMode === 'saldo'}
                    onChange={() => setOsFaturarMode('saldo')}
                    title="Faturar saldo total"
                    description="Quita o restante a faturar de cada OS selecionada (100% ou saldo pendente)."
                  />
                  <OsFaturamentoModeRadio
                    checked={osFaturarMode === 'parcial'}
                    onChange={() => setOsFaturarMode('parcial')}
                    disabled={osFaturarTargets.length !== 1}
                    title="Faturar valor parcial"
                    description={
                      osFaturarTargets.length !== 1
                        ? 'Disponível apenas com uma OS selecionada.'
                        : osFaturarPartialMax != null
                          ? `Informe um valor até ${formatCurrency(osFaturarPartialMax)}.`
                          : 'Informe o valor a faturar.'
                    }
                  />
                </div>
              </div>

              {osFaturarMode === 'parcial' && osFaturarTargets.length === 1 ? (
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Valor a faturar
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500 dark:text-gray-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={osFaturarPartial}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        setOsFaturarPartial(formatBillingCurrencyFromDigits(digits));
                      }}
                      placeholder="0,00"
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-violet-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                  </div>
                </div>
              ) : null}

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Número da Nota Fiscal
                </label>
                <input
                  type="text"
                  value={osFaturarInvoice}
                  onChange={(e) => setOsFaturarInvoice(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void confirmOsFaturarSemPleito();
                  }}
                  placeholder="Ex: 000123"
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-violet-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>
              <MedicaoFields
                value={osFaturarMedicao}
                onChange={setOsFaturarMedicao}
                disabled={isSavingOsFaturar}
                focusRingClass="focus:ring-violet-500"
              />
              <div className="flex justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowOsFaturarModal(false)}
                  disabled={isSavingOsFaturar}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={() => void confirmOsFaturarSemPleito()}
                  disabled={isSavingOsFaturar}
                >
                  {isSavingOsFaturar ? 'Faturando...' : 'Confirmar'}
                </Button>
              </div>
            </div>
          </Modal>

          {showBillingModal && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50">
              <div className="absolute inset-0" onClick={requestCloseBillingModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <Receipt className="w-5 h-5" />
                    Cadastrar Faturamento
                  </h3>
                  <button
                    onClick={requestCloseBillingModal}
                    className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <form onSubmit={handleBillingSubmit} className="p-6 space-y-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Data de Emissão *</label>
                    <DatePickerField
                      value={billingForm.issueDate}
                      onChange={(issueDate) => setBillingForm({ ...billingForm, issueDate })}
                      placeholder="dd/mm/aaaa"
                      aria-label="Data de emissão"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Número da Nota Fiscal *</label>
                    <input
                      type="text"
                      required
                      value={billingForm.invoiceNumber}
                      onChange={(e) => setBillingForm({ ...billingForm, invoiceNumber: e.target.value })}
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      placeholder="Ex: 000123"
                    />
                  </div>
                  <MedicaoFields value={billingMedicao} onChange={setBillingMedicao} />
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">OS / SE</label>
                    <StringSingleSelectDropdown
                      value={billingForm.serviceOrder}
                      onChange={(serviceOrder) => {
                        setBillingForm((prev) => {
                          const osTrimmed = serviceOrder.trim();
                          const pleito = allPleitos.find((p) => p.id === prev.pleitoId);
                          const pleitoStillValid =
                            !!pleito && (!osTrimmed || (pleito.divSe || '').trim() === osTrimmed);
                          return {
                            ...prev,
                            serviceOrder,
                            pleitoId: pleitoStillValid ? prev.pleitoId : '',
                          };
                        });
                      }}
                      options={divSeSelectOptions}
                      allowEmpty
                      placeholder="Selecionar OS / SE"
                      searchPlaceholder="Pesquisar OS / SE..."
                      emptyOptionsMessage="Nenhuma OS cadastrada neste contrato."
                      className="w-full"
                    />
                    {divSeOptions.length === 0 && (
                      <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                        Nenhuma OS cadastrada em Ordem de Serviço. Cadastre uma ordem de serviço com o campo OS / SE.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Pleito vinculado <span className="font-normal text-gray-500">(opcional)</span>
                    </label>
                    <StringSingleSelectDropdown
                      value={billingForm.pleitoId}
                      onChange={(pleitoId) => {
                        const pleito = pleitosForBillingForm.find((p) => p.id === pleitoId);
                        setBillingForm((prev) => ({
                          ...prev,
                          pleitoId,
                          serviceOrder: pleito?.divSe?.trim() || prev.serviceOrder,
                        }));
                      }}
                      options={pleitosForBillingSelectOptions}
                      allowEmpty
                      emptyOptionLabel="Sem pleito (faturar só pela OS)"
                      placeholder="Sem pleito (faturar só pela OS)"
                      searchPlaceholder="Pesquisar pleito..."
                      emptyOptionsMessage="Nenhum pleito apto — você pode faturar só pela OS."
                      className="w-full"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Pode pular o pleito: selecione a OS e lance o faturamento normalmente.
                    </p>
                    {selectedBillingPleitoSaldo != null && billingForm.pleitoId && (
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Saldo disponível do pleito: {formatCurrency(selectedBillingPleitoSaldo)}
                      </p>
                    )}
                    {!billingForm.pleitoId.trim() && selectedBillingOsRestante != null && (
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Restante a faturar da OS: {formatCurrency(selectedBillingOsRestante)}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor Bruto *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                      <input
                        type="text"
                        required
                        value={billingForm.grossValue}
                        onChange={(e) => {
                          const formatted = formatBillingCurrencyFromDigits(
                            e.target.value.replace(/\D/g, '')
                          );
                          setBillingForm({
                            ...billingForm,
                            grossValue: formatted,
                            ...(usesUnbBillingNetFactor
                              ? { netValue: calcBillingNetFromGrossFormatted(formatted) }
                              : {})
                          });
                        }}
                        className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                        placeholder="0,00"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor Líquido *</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                      <input
                        type="text"
                        required
                        value={billingForm.netValue}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '');
                          const formatted = v ? (Number(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
                          setBillingForm({ ...billingForm, netValue: formatted });
                        }}
                        className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                        placeholder="0,00"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                    <button
                      type="button"
                      onClick={requestCloseBillingModal}
                      className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={createBillingMutation.isPending}
                      className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
                    >
                      {createBillingMutation.isPending ? 'Salvando...' : 'Cadastrar'}
                    </button>
                  </div>
                </form>
              </div>
            </AppModalOverlay>
          )}
          {billingModalConfirmUi}

          {/* Modal Novo Ordem de Serviço */}
          {showPleitoModal && !pleitoToEdit && (
            <PleitoFormModal
              contractId={contractId}
              orcamentos={orcamentosParaOs()}
              onClose={() => setShowPleitoModal(false)}
              onSuccess={() => {
                queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
              }}
            />
          )}

          {/* Modal Editar Ordem de Serviço */}
          {pleitoToEdit && (
            <PleitoFormModal
              contractId={contractId}
              pleitoToEdit={pleitoToEdit}
              orcamentos={orcamentosParaOs(pleitoToEdit)}
              onClose={() => setPleitoToEdit(null)}
              onSuccess={() => {
                queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
                queryClient.invalidateQueries({ queryKey: ['pleito', pleitoToEdit.id] });
              }}
            />
          )}

          {/* Modal Vincular Orçamento */}
          {vincularOrcamentoPleito && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={() => setVincularOrcamentoPleito(null)} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-xl w-full mx-4" onClick={(e) => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Vincular orçamento</h3>
                  <button onClick={() => setVincularOrcamentoPleito(null)} className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Selecione o orçamento para vincular à OS <strong>{vincularOrcamentoPleito.divSe || '—'}</strong>:
                  </p>
                  <select
                    className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={vincularOrcamentoId}
                    onChange={(e) => setVincularOrcamentoId(e.target.value)}
                  >
                    <option value="">Selecione um orçamento...</option>
                    {orcamentosLista.map((o) => (
                      <option key={o.id} value={o.id}>{o.nome || o.id.slice(0, 8)}</option>
                    ))}
                  </select>
                </div>
                <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3">
                  <button
                    onClick={() => setVincularOrcamentoPleito(null)}
                    className="px-4 py-2 text-sm rounded-md border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    Cancelar
                  </button>
                  <button
                    disabled={!vincularOrcamentoId || vincularSaving}
                    onClick={async () => {
                      if (!vincularOrcamentoId || !vincularOrcamentoPleito) return;
                      setVincularSaving(true);
                      try {
                        await api.patch(`/pleitos/${vincularOrcamentoPleito.id}`, { linkedOrcamentoId: vincularOrcamentoId });
                        queryClient.invalidateQueries({ queryKey: ['contract-pleitos', contractId] });
                        toast.success('Orçamento vinculado com sucesso!');
                        setVincularOrcamentoPleito(null);
                      } catch {
                        toast.error('Erro ao vincular orçamento.');
                      } finally {
                        setVincularSaving(false);
                      }
                    }}
                    className="px-4 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {vincularSaving ? 'Salvando...' : 'Vincular'}
                  </button>
                </div>
              </div>
            </AppModalOverlay>
          )}

          {/* Modal Informar Valores do Pleito */}
          {showPleitoValoresModal && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={requestClosePleitoValoresModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-lg w-full mx-4 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Informar valores do pleito</h3>
                  <button onClick={requestClosePleitoValoresModal} className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Informe a % do orçamento ou o valor em R$ para cada OS selecionada:
                  </p>
                  {Array.from(selectedForPleito).map((id) => {
                    const p = pleitos.find((x) => x.id === id);
                    if (!p) return null;
                    const orc = p.budget ? Number(p.budget) : 0;
                    const selectedIds = Array.from(selectedForPleito);
                    const alreadyPleiteado = sumOsPleiteadoTotal(allPleitos, p.divSe);
                    const maxValor = getMaxPleitoValorForOs(
                      id,
                      pleitos,
                      allPleitos,
                      selectedIds,
                      valorPleiteado,
                      pleitoValorInput
                    );
                    const restantePleitear = orc > 0 ? maxValor : null;
                    return (
                      <div key={id} className="p-3 border border-gray-200 dark:border-gray-600 rounded-lg space-y-2">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          OS/SE: {formatOsSePastaOrDash(p.divSe, p.folderNumber)} — {p.serviceDescription?.substring(0, 40) || '-'}
                          {p.serviceDescription && p.serviceDescription.length > 40 ? '...' : ''}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">Orçamento: {p.budget ? formatCurrency(Number(p.budget)) : '-'}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Restante a pleitear:{' '}
                          {restantePleitear != null ? formatCurrency(restantePleitear) : '—'}
                        </p>
                        <div className="flex gap-4 items-end">
                          <div className="flex-1">
                            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">% Orçamento</label>
                            <div className="relative">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={valorPleiteado[id] || ''}
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/\D/g, '');
                                  const formatted = digits
                                    ? (Number(digits) / 100).toLocaleString('pt-BR', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })
                                    : '';
                                  const pct = parseCurrencyInput(formatted);
                                  const draft = pleitoDraftFromPct(pct, orc, maxValor);
                                  setValorPleiteado((prev) => ({ ...prev, [id]: draft.pct }));
                                  setPleitoValorInput((prev) => ({ ...prev, [id]: draft.valor }));
                                }}
                                placeholder="0,00"
                                className="w-full px-3 py-2 pr-8 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                              />
                              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                                %
                              </span>
                            </div>
                          </div>
                          <div className="flex-1">
                            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Valor pleiteado</label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500 dark:text-gray-400">
                                R$
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={pleitoValorInput[id] || ''}
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/\D/g, '');
                                  const formatted = digits
                                    ? (Number(digits) / 100).toLocaleString('pt-BR', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })
                                    : '';
                                  const valor = parseCurrencyInput(formatted);
                                  const draft = pleitoDraftFromValor(valor, orc, maxValor);
                                  setPleitoValorInput((prev) => ({ ...prev, [id]: draft.valor }));
                                  setValorPleiteado((prev) => ({ ...prev, [id]: draft.pct }));
                                }}
                                placeholder="0,00"
                                className="w-full py-2 pl-10 pr-3 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3">
                  <button onClick={requestClosePleitoValoresModal} className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600">
                    Cancelar
                  </button>
                  <button
                    onClick={handleConfirmarPleito}
                    disabled={gerarPleitoMutation.isPending || pleitoModalExcedeState.anyExceeds}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-50"
                  >
                    {gerarPleitoMutation.isPending ? 'Gerando...' : 'Confirmar e Gerar'}
                  </button>
                </div>
              </div>
            </AppModalOverlay>
          )}
          {pleitoValoresModalConfirmUi}

          {/* Modal Resumo do Pleito */}
          {showPleitoResumoModal && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={requestClosePleitoResumoModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Resumo do Pleito</h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleExportPleitoPDF}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium"
                    >
                      <FileDown className="w-4 h-4" />
                      Exportar PDF
                    </button>
                    <button onClick={requestClosePleitoResumoModal} className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>
                <div className="p-6">
                  {contract && (
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{contract.name} - nº {contract.number}</p>
                  )}
                  <div className={cadastroListClasses.tableScroll}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 dark:border-gray-700">
                          <th className="px-3 py-2 text-left font-medium text-gray-600 dark:text-gray-400">OS/SE</th>
                          <th className="px-3 py-2 text-left font-medium text-gray-600 dark:text-gray-400">Descrição</th>
                          <th className="px-3 py-2 text-right font-medium text-gray-600 dark:text-gray-400">Orçamento</th>
                          <th className="px-3 py-2 text-right font-medium text-gray-600 dark:text-gray-400">Valor Pleiteado</th>
                          <th className="px-3 py-2 text-center font-medium text-gray-600 dark:text-gray-400">% Orçamento</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pleitoGeradoData.map(({ pleito, valorPleiteado: vp, pctOrcamento }) => (
                          <tr key={pleito.id} className="border-b border-gray-100 dark:border-gray-700">
                            <td className="px-3 py-2 text-gray-900 dark:text-gray-100">
                              {formatOsSePastaOrDash(pleito.divSe, pleito.folderNumber)}
                            </td>
                            <td className="px-3 py-2 text-gray-900 dark:text-gray-100 max-w-xs truncate" title={pleito.serviceDescription}>{pleito.serviceDescription || '-'}</td>
                            <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100">{pleito.budget ? formatCurrency(Number(pleito.budget)) : '-'}</td>
                            <td className="px-3 py-2 text-right font-medium text-gray-900 dark:text-gray-100">{formatCurrency(vp)}</td>
                            <td className="px-3 py-2 text-center text-gray-900 dark:text-gray-100">{pctOrcamento.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={3} className="px-3 py-2 text-gray-900 dark:text-gray-100">Total</td>
                          <td className="px-3 py-2 text-right text-gray-900 dark:text-gray-100">{formatCurrency(pleitoGeradoData.reduce((s, d) => s + d.valorPleiteado, 0))}</td>
                          <td className="px-3 py-2" />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            </AppModalOverlay>
          )}
          {pleitoResumoModalConfirmUi}

          {/* Modal Detalhes do Faturamento */}
          {selectedBilling && (
            <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-2">
              <div className="absolute inset-0" onClick={requestCloseSelectedBillingModal} />
              <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                    <Receipt className="w-5 h-5" />
                    {editingBilling ? 'Editar Faturamento' : 'Detalhes do Faturamento'}
                  </h3>
                  <div className="flex items-center gap-2">
                    {!editingBilling && (
                      <button
                        onClick={() => {
                          setBillingEditForm({
                            issueDate: selectedBilling.issueDate.split('T')[0],
                            invoiceNumber: selectedBilling.invoiceNumber,
                            serviceOrder: selectedBilling.serviceOrder,
                            grossValue: formatCurrencyInput(selectedBilling.grossValue),
                            netValue: isNetValueMissing(selectedBilling) ? '' : formatCurrencyInput(selectedBilling.netValue)
                          });
                          setBillingEditMedicao(medicaoDoFaturamento(selectedBilling));
                          setEditingBilling(true);
                        }}
                        className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg"
                      >
                        <Edit2 className="w-4 h-4" />
                        Editar
                      </button>
                    )}
                    <button onClick={requestCloseSelectedBillingModal} className="p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>
                {editingBilling ? (
                  <form onSubmit={handleBillingEditSubmit} className="p-6 space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Data de Emissão *</label>
                      <DatePickerField
                        value={billingEditForm.issueDate}
                        onChange={(issueDate) => setBillingEditForm({ ...billingEditForm, issueDate })}
                        placeholder="dd/mm/aaaa"
                        aria-label="Data de emissão"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">Número da Nota Fiscal *</label>
                      <input
                        type="text"
                        required
                        value={billingEditForm.invoiceNumber}
                        onChange={(e) => setBillingEditForm({ ...billingEditForm, invoiceNumber: e.target.value })}
                        className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                        placeholder="Ex: 000123"
                      />
                    </div>
                    <MedicaoFields value={billingEditMedicao} onChange={setBillingEditMedicao} />
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">OS / SE</label>
                      <StringSingleSelectDropdown
                        value={billingEditForm.serviceOrder}
                        onChange={(serviceOrder) =>
                          setBillingEditForm({ ...billingEditForm, serviceOrder })
                        }
                        options={divSeSelectOptions}
                        allowEmpty
                        placeholder="Selecionar OS / SE"
                        searchPlaceholder="Pesquisar OS / SE..."
                        emptyOptionsMessage="Nenhuma OS cadastrada neste contrato."
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor Bruto *</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                        <input
                          type="text"
                          required
                          value={billingEditForm.grossValue}
                          onChange={(e) => {
                            const formatted = formatBillingCurrencyFromDigits(
                              e.target.value.replace(/\D/g, '')
                            );
                            setBillingEditForm({
                              ...billingEditForm,
                              grossValue: formatted,
                              ...(usesUnbBillingNetFactor
                                ? { netValue: calcBillingNetFromGrossFormatted(formatted) }
                                : {})
                            });
                          }}
                          className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                          placeholder="0,00"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Valor Líquido *</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">R$</span>
                        <input
                          type="text"
                          required
                          value={billingEditForm.netValue}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, '');
                            const formatted = v
                              ? (Number(v) / 100).toLocaleString('pt-BR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2
                                })
                              : '';
                            setBillingEditForm({ ...billingEditForm, netValue: formatted });
                          }}
                          className="w-full pl-10 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                          placeholder="0,00"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                      <button
                        type="button"
                        onClick={() => setEditingBilling(false)}
                        className="px-4 py-2 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={updateBillingMutation.isPending}
                        className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
                      >
                        {updateBillingMutation.isPending ? 'Salvando...' : 'Salvar'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-6 space-y-4">
                    {contract && (
                      <div className="pb-4 border-b border-gray-200 dark:border-gray-700">
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Contrato</p>
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100 mt-0.5">{contract.name} - nº {contract.number}</p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Data de Emissão</p>
                      <p className="text-sm text-gray-900 dark:text-gray-100 mt-0.5">{formatDate(selectedBilling.issueDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Número da Nota Fiscal</p>
                      <p className="text-sm font-mono text-gray-900 dark:text-gray-100 mt-0.5">{selectedBilling.invoiceNumber}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Medição</p>
                      <p className="text-sm text-gray-900 dark:text-gray-100 mt-0.5">{formatMedicao(selectedBilling)}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">OS / SE</p>
                      <p className="text-sm text-gray-900 dark:text-gray-100 mt-0.5">
                        {formatOsSePastaOrDash(selectedBilling.serviceOrder, folderForDivSe(pleitos, selectedBilling.serviceOrder))}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor Bruto</p>
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100 mt-0.5">{formatCurrency(selectedBilling.grossValue)}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Valor Líquido</p>
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100 mt-0.5">
                        {isNetValueMissing(selectedBilling) ? formatCurrency(0) : formatCurrency(selectedBilling.netValue)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </AppModalOverlay>
          )}
          {selectedBillingModalConfirmUi}

          <MedicaoOrcamentoModal
            contractId={contractId}
            orcamentoId={medicaoOrcamentoId}
            onClose={() => setMedicaoOrcamentoId(null)}
          />

          <ContractOsDetailModal
            isOpen={!!selectedPleitoId}
            onClose={closeSelectedPleitoModal}
            loading={loadingPleitoDetail}
            pleito={pleitoDetailData?.data ?? null}
            contract={contract}
            contractId={contractId}
            canMedicao={canAccessFaturamentoModulo}
            allPleitos={allPleitos}
            billings={billings}
          />

          <Modal
            isOpen={showVisualizarPleitoModal}
            onClose={() => setShowVisualizarPleitoModal(false)}
            title="Visualizar Pleito"
            size="xl"
          >
            <ContractOsPleitoListPanel
              pleitos={visualizarPleitos}
              billings={billingsForOs}
              emptyMessage="Nenhuma ordem selecionada."
            />
          </Modal>

          <Modal
            isOpen={showCronogramaMensalModal}
            onClose={() => setShowCronogramaMensalModal(false)}
            title="Cronograma mensal"
            size="full"
          >
            <ContractCronogramaMensalPanel
              contractId={contractId}
              selectedIds={Array.from(selectedForPleito)}
            />
          </Modal>

          <Modal
            isOpen={resumoPeriodoModal === 'abastecimento'}
            onClose={() => setResumoPeriodoModal(null)}
            title="Abastecimento no período"
            size="lg"
          >
            <div className="space-y-3">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Solicitações de {resumoPeriodLabel}
                {abastecimentoResumo.count > 0
                  ? ` · ${abastecimentoResumo.count} registro(s) · ${formatCurrency(abastecimentoResumo.total)}`
                  : null}
              </p>
              {loadingCombustivelTotal ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-label="Carregando" />
                </div>
              ) : abastecimentoPeriodoRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-500">
                  Nenhuma solicitação neste período.
                </p>
              ) : (
                <ul className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
                  {abastecimentoPeriodoRows.map(({ row, total, when }) => (
                    <li
                      key={row.id}
                      className="flex items-start justify-between gap-3 px-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {row.displayNumber != null ? `#${row.displayNumber}` : 'Solicitação'}
                          <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                            {when ? formatDate(when.toISOString()) : '—'}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                          {[row.driverName, row.vehiclePlate].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-sm tabular-nums">
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {formatCurrency(total)}
                        </p>
                        <p className="text-xs text-gray-400">Liberado</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Modal>

          <Modal
            isOpen={resumoPeriodoModal === 'caixinha'}
            onClose={() => setResumoPeriodoModal(null)}
            title="Caixinha no período"
            size="lg"
          >
            <div className="space-y-3">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Compras de {resumoPeriodLabel}
                {caixinhaResumo.count > 0
                  ? ` · ${caixinhaResumo.count} registro(s) · ${formatCurrency(caixinhaResumo.total)}`
                  : null}
              </p>
              {loadingCaixinhaTotal ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-label="Carregando" />
                </div>
              ) : caixinhaPeriodoRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-500">
                  Nenhuma solicitação neste período.
                </p>
              ) : (
                <ul className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
                  {caixinhaPeriodoRows.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-start justify-between gap-3 px-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {row.personName?.trim() || 'Sem nome'}
                          <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                            {row.purchaseDate ? formatDate(row.purchaseDate) : '—'}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                          {[row.storeName, row.caixinha, row.osNumber ? `OS ${row.osNumber}` : null]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-sm tabular-nums">
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {formatCurrency(Number(row.amount) || 0)}
                        </p>
                        {row.invoiceNumber ? (
                          <p className="text-xs text-gray-400">NF {row.invoiceNumber}</p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Modal>

        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
