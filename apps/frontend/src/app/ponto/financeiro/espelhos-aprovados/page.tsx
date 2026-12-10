'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Download, Eye, FileSpreadsheet, FileText, Filter, Paperclip, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { Modal } from '@/components/ui/Modal';
import { FileDropZone } from '@/components/ui/FileDropZone';
import { ListPagination } from '@/components/ui/ListPagination';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  getCadastroListRange,
} from '@/components/ui/CadastroListSummary';
import { getListTableRowClassName, ListRowNavigableLabel } from '@/components/ui/listTableUi';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { RowActionMenuCell, RowActionMenuPortal } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import {
  DetailInfoSection,
  type DetailInfoField,
} from '@/components/ui/DetailInfoLayout';
import {
  EspelhoNfPeriodoCampos,
  EspelhoNfResumoCards,
  espelhoNoPeriodo,
  federalRatesForTaxCode,
} from '@/components/espelho-nf/EspelhoNfResumo';
import {
  buildEspelhoDetailRows,
  espelhoMirrorForExport,
  exportEspelhoNfPdf,
  fmtEspelhoBrl,
  parseEspelhoBrCurrencyToNumber,
  type EspelhoExportBank,
  type EspelhoExportProvider,
  type EspelhoExportTaker,
  type EspelhoExportTaxCode,
  type EspelhoFederalRates,
  type EspelhoMirrorDraft,
} from '@/lib/exportEspelhoNfLayout';
import {
  ESPELHO_APPROVAL_STATUS_LABELS,
  finalizeEspelhoWithNf,
  resolveEspelhoApprovalStatus,
  type EspelhoApprovalStatus,
} from '@/lib/espelhoNfApproval';
import { useEspelhoNfBootstrap } from '@/hooks/useEspelhoNfBootstrap';
import { useCostCenters } from '@/hooks/useCostCenters';
import api from '@/lib/api';

const PAGE_SIZE = 20;

type Attachment = { name: string; mimeType: string; size: number; dataUrl: string };

type ApprovedMirror = EspelhoMirrorDraft & {
  id: string;
  createdAt?: string;
  approvalDecidedAt?: string | null;
  approvalDecidedByName?: string;
  /** APPROVED = aguardando NF; FINALIZED = NF anexada. */
  status: EspelhoApprovalStatus;
  nfNumber?: string;
  finalizedAt?: string | null;
  displayNumber?: number | null;
  finalizedByName?: string;
  nfAttachment?: Attachment;
  xmlAttachment?: Attachment;
};

function humanFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const NF_MAX_BYTES = 10 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

const STATUS_BADGE_CLASS: Partial<Record<EspelhoApprovalStatus, string>> = {
  APPROVED: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  FINALIZED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
};

function formatDateBr(value?: string | null): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '—';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}

function normalizeAttachment(raw: unknown): Attachment | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const name = String(o.name ?? '').trim();
  const dataUrl = String(o.dataUrl ?? '').trim();
  if (!name || !dataUrl) return undefined;
  return {
    name,
    mimeType: String(o.mimeType ?? 'application/octet-stream'),
    size: Number.isFinite(Number(o.size)) ? Math.max(0, Number(o.size)) : 0,
    dataUrl,
  };
}

export default function EspelhosAprovadosPage() {
  const router = useRouter();
  const { costCenters } = useCostCenters();
  const { data: bootstrap, isLoading } = useEspelhoNfBootstrap();
  const [search, setSearch] = useState('');
  /** Filtros: tomador, centro de custo e período (de / até). */
  const [filtroTomador, setFiltroTomador] = useState('');
  const [filtroCentroCusto, setFiltroCentroCusto] = useState('');
  const [filtroDe, setFiltroDe] = useState('');
  const [filtroAte, setFiltroAte] = useState('');
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const temFiltros = !!(filtroTomador || filtroCentroCusto || filtroDe || filtroAte);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<ApprovedMirror | null>(null);
  const queryClient = useQueryClient();
  const [nfTarget, setNfTarget] = useState<ApprovedMirror | null>(null);
  const [nfFile, setNfFile] = useState<File | null>(null);
  const [nfNumber, setNfNumber] = useState('');
  const [nfSaving, setNfSaving] = useState(false);

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const costCentersForEspelho = useMemo(
    () => (costCenters ?? []).map((cc) => ({ id: cc.id, code: cc.code, name: cc.name })),
    [costCenters]
  );

  const providers = useMemo(
    () => (bootstrap?.providers ?? []) as EspelhoExportProvider[],
    [bootstrap]
  );
  const takers = useMemo(() => (bootstrap?.takers ?? []) as EspelhoExportTaker[], [bootstrap]);
  const banks = useMemo(() => (bootstrap?.bankAccounts ?? []) as EspelhoExportBank[], [bootstrap]);
  const taxCodes = useMemo(
    () => (bootstrap?.taxCodes ?? []) as EspelhoExportTaxCode[],
    [bootstrap]
  );

  const approved = useMemo<ApprovedMirror[]>(() => {
    const providerById = new Map(providers.map((p) => [p.id, p]));
    const takerById = new Map(takers.map((t) => [t.id, t]));
    const bankById = new Map(banks.map((b) => [b.id, b]));
    const taxById = new Map(taxCodes.map((t) => [t.id, t]));
    return ((bootstrap?.mirrors ?? []) as Array<Record<string, unknown>>)
      .filter((m) => {
        const st = resolveEspelhoApprovalStatus(String(m.id ?? ''), String(m.approvalStatus ?? ''));
        return st === 'APPROVED' || st === 'FINALIZED';
      })
      .map((m) => {
        const providerId = String(m.providerId ?? '');
        const takerId = String(m.takerId ?? '');
        const bankAccountId = String(m.bankAccountId ?? '');
        const taxCodeId = String(m.taxCodeId ?? '');
        return {
          ...(m as object),
          id: String(m.id ?? ''),
          displayNumber: (m.displayNumber as number | null | undefined) ?? null,
          createdAt: m.createdAt ? String(m.createdAt) : undefined,
          approvalDecidedAt: m.approvalDecidedAt ? String(m.approvalDecidedAt) : null,
          approvalDecidedByName: String(m.approvalDecidedByName ?? ''),
          status: resolveEspelhoApprovalStatus(String(m.id ?? ''), String(m.approvalStatus ?? '')),
          nfNumber: String(m.nfNumber ?? ''),
          finalizedAt: m.finalizedAt ? String(m.finalizedAt) : null,
          finalizedByName: String(m.finalizedByName ?? ''),
          measurementRef: String(m.measurementRef ?? ''),
          costCenterId: String(m.costCenterId ?? ''),
          dueDate: String(m.dueDate ?? ''),
          empenhoNumber: String(m.empenhoNumber ?? ''),
          processNumber: String(m.processNumber ?? ''),
          serviceOrder: String(m.serviceOrder ?? ''),
          buildingUnit: String(m.buildingUnit ?? ''),
          observations: String(m.observations ?? ''),
          notes: String(m.notes ?? ''),
          measurementAmount: String(m.measurementAmount ?? ''),
          laborAmount: String(m.laborAmount ?? ''),
          materialAmount: String(m.materialAmount ?? ''),
          providerId,
          providerName: String(m.providerName || providerById.get(providerId)?.corporateName || ''),
          takerId,
          takerName: String(m.takerName || takerById.get(takerId)?.corporateName || ''),
          bankAccountId,
          bankAccountName: String(m.bankAccountName || bankById.get(bankAccountId)?.name || ''),
          taxCodeId,
          taxCodeCityName: String(m.taxCodeCityName || taxById.get(taxCodeId)?.cityName || ''),
          nfAttachment: normalizeAttachment(m.nfAttachment),
          xmlAttachment: normalizeAttachment(m.xmlAttachment),
        } as ApprovedMirror;
      })
      .sort((a, b) =>
        String(b.approvalDecidedAt ?? b.createdAt ?? '').localeCompare(
          String(a.approvalDecidedAt ?? a.createdAt ?? '')
        )
      );
  }, [bootstrap, providers, takers, banks, taxCodes]);

  const costCenterName = (id: string) => {
    const cc = costCentersForEspelho.find((c) => c.id === id);
    return cc ? cc.name || cc.code || '—' : '—';
  };

  const filtered = useMemo(() => {
    const q = search
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    const base = approved.filter(
      (m) =>
        (!filtroTomador || m.takerId === filtroTomador) &&
        (!filtroCentroCusto || m.costCenterId === filtroCentroCusto) &&
        espelhoNoPeriodo(m as never, filtroDe, filtroAte)
    );
    if (!q) return base;
    return base.filter((m) =>
      [String(m.displayNumber ?? ''), m.takerName, m.providerName, m.measurementRef, costCenterName(m.costCenterId)]
        .join(' ')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .includes(q)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approved, search, costCentersForEspelho, filtroTomador, filtroCentroCusto, filtroDe, filtroAte]);

  const range = getCadastroListRange(page, PAGE_SIZE, filtered.length);
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(filtered);

  const handleExportPdf = (mirror: ApprovedMirror) => {
    exportEspelhoNfPdf(
      espelhoMirrorForExport(mirror, costCentersForEspelho),
      providers,
      takers,
      banks,
      taxCodes,
      federalRatesForTaxCode(taxCodes.find((t) => t.id === mirror.taxCodeId))
    );
    toast.success('Arquivo PDF gerado.');
  };

  const openNfModal = (mirror: ApprovedMirror) => {
    setNfTarget(mirror);
    setNfFile(null);
    setNfNumber(mirror.nfNumber ?? '');
  };

  const confirmNf = async () => {
    if (!nfTarget || nfSaving) return;
    if (!nfFile) {
      toast.error('Selecione o arquivo da nota fiscal.');
      return;
    }
    if (nfFile.size > NF_MAX_BYTES) {
      toast.error('O arquivo da nota fiscal deve ter até 10 MB.');
      return;
    }
    setNfSaving(true);
    try {
      const dataUrl = await readFileAsDataUrl(nfFile);
      await finalizeEspelhoWithNf(nfTarget.id, {
        nfNumber,
        attachment: {
          name: nfFile.name,
          mimeType: nfFile.type || 'application/octet-stream',
          size: nfFile.size,
          dataUrl,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ['espelho-nf-bootstrap'] });
      setNfTarget(null);
      setDetail(null);
      toast.success('Nota fiscal anexada. Espelho finalizado.');
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || 'Não foi possível anexar a nota fiscal.');
    } finally {
      setNfSaving(false);
    }
  };

  const handleDownloadAttachment = (attachment: Attachment) => {
    const anchor = document.createElement('a');
    anchor.href = attachment.dataUrl;
    anchor.download = attachment.name;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const layout = (children: React.ReactNode) => (
    <ProtectedRoute route="/ponto/financeiro/espelhos-aprovados">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        {children}
      </MainLayout>
    </ProtectedRoute>
  );

  if (loadingUser) return layout(<Loading message="Carregando..." fullScreen size="lg" />);

  return layout(
    <PageStack>
      <ListPageHeader
        title="Espelhos de NF"
        description="Acompanhe e gerencie os espelhos de nota fiscal."
      />

      <EspelhoNfResumoCards
        itens={filtered as never}
        cadastros={{ providers, takers, banks, taxCodes }}
        pendentesDetalhe="Aprovados aguardando NF"
      />

      <Modal isOpen={filtrosAbertos} onClose={() => setFiltrosAbertos(false)} title="Filtros" size="md">
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Tomador</label>
            <select
              value={filtroTomador}
              onChange={(e) => {
                setFiltroTomador(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
              <option value="">Todos</option>
              {[...takers]
                .sort((a, b) => String(a.corporateName ?? '').localeCompare(String(b.corporateName ?? ''), 'pt-BR'))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.corporateName}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Centro de custo</label>
            <select
              value={filtroCentroCusto}
              onChange={(e) => {
                setFiltroCentroCusto(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
              <option value="">Todos</option>
              {costCentersForEspelho
                .filter((cc) => approved.some((m) => m.costCenterId === cc.id))
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.name || cc.code}
                  </option>
                ))}
            </select>
          </div>
          <EspelhoNfPeriodoCampos
            de={filtroDe}
            ate={filtroAte}
            onDe={(v) => {
              setFiltroDe(v);
              setPage(1);
            }}
            onAte={(v) => {
              setFiltroAte(v);
              setPage(1);
            }}
          />
        </div>
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
          <button
            type="button"
            onClick={() => {
              setFiltroTomador('');
              setFiltroCentroCusto('');
              setFiltroDe('');
              setFiltroAte('');
              setPage(1);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            Limpar filtros
          </button>
          <button
            type="button"
            onClick={() => setFiltrosAbertos(false)}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            Aplicar
          </button>
        </div>
      </Modal>

      <Card className="w-full">
        <CardHeader className="border-b-0 pb-1">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center space-x-3">
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <FileSpreadsheet className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Espelhos aprovados
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Criados, aprovados e liberados para o Financeiro
                </p>
              </div>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar tomador, prestador ou referência"
                className="h-10 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setFiltrosAbertos(true)}
              className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                temFiltros
                  ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
              }`}
              aria-label="Abrir filtros"
              title={temFiltros ? 'Filtros ativos' : 'Filtros'}
            >
              <Filter className="h-4 w-4" />
              {temFiltros ? (
                <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
              ) : null}
            </button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <CadastroListLoading message="Carregando espelhos..." />
          ) : filtered.length === 0 ? (
            <CadastroListEmpty
              icon={FileSpreadsheet}
              title={
                approved.length === 0
                  ? 'Nenhum espelho aprovado ainda'
                  : 'Nenhum espelho corresponde à busca'
              }
              hint={
                approved.length === 0
                  ? 'Os espelhos aparecem aqui depois de aprovados.'
                  : undefined
              }
            />
          ) : (
            <>
              <CadastroListSummary
                startItem={range.startItem}
                endItem={range.endItem}
                total={filtered.length}
                itemLabel="espelho"
                itemLabelPlural="espelhos"
                currentPage={page}
                totalPages={range.totalPages}
              />
              <div className="table-scroll">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      {[
                        ['center', 'ID'],
                        ['left', 'Espelho'],
                        ['left', 'Prestador'],
                        ['left', 'Centro de custo'],
                        ['right', 'Valor da medição'],
                        ['center', 'Vencimento'],
                        ['center', 'Aprovado em'],
                        ['center', 'Status'],
                      ].map(([align, label]) => (
                        <th
                          key={label}
                          className={`px-3 py-4 text-${align} text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6`}
                        >
                          {label}
                        </th>
                      ))}
                      <th className="w-14 min-w-[3.5rem] px-2 py-3 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-3 sm:py-4">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {pageRows.map((m) => {
                      const medValue = parseEspelhoBrCurrencyToNumber(m.measurementAmount);
                      return (
                        <tr
                          key={m.id}
                          onClick={() => setDetail(m)}
                          className={getListTableRowClassName(true)}
                        >
                          <td className="whitespace-nowrap px-3 py-3 text-center text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 sm:px-6">
                            {m.displayNumber ?? '—'}
                          </td>
                          <td className="px-3 py-3 text-left sm:px-6">
                            {/* Largura fixa: texto longo é cortado em vez de alargar a tabela. */}
                            <div className="w-52 min-w-0 xl:w-72" title={`${m.takerName}\n${m.measurementRef}`}>
                              <ListRowNavigableLabel className="block truncate text-sm font-semibold">
                                {m.takerName.trim() || 'Tomador não informado'}
                              </ListRowNavigableLabel>
                              <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                                {m.measurementRef.trim() || 'Sem referência'}
                              </p>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-left text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                            {m.providerName.trim() || '—'}
                          </td>
                          <td className="px-3 py-3 text-left text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                            {costCenterName(m.costCenterId)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 sm:px-6">
                            {medValue !== null ? fmtEspelhoBrl(medValue) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                            {formatDateBr(m.dueDate)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                            {formatDateBr(m.approvalDecidedAt)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-center sm:px-6">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_BADGE_CLASS[m.status] ?? ''}`}
                            >
                              {ESPELHO_APPROVAL_STATUS_LABELS[m.status]}
                            </span>
                          </td>
                          <RowActionMenuCell
                            isOpen={isRowMenuOpen(m.id)}
                            onToggle={(e) => toggleRowActionMenu(m.id, e.currentTarget)}
                            align="center"
                          />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ListPagination currentPage={page} totalPages={range.totalPages} onPageChange={setPage} />
              {rowActionMenu && rowForActionMenu ? (
                <RowActionMenuPortal
                  menu={rowActionMenu}
                  onClose={closeRowActionMenu}
                  hideDefaultActions
                  extraItems={[
                    {
                      label: 'Ver detalhes',
                      icon: <Eye className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />,
                      onClick: () => setDetail(rowForActionMenu),
                    },
                    ...(rowForActionMenu.status === 'APPROVED'
                      ? [
                          {
                            label: 'Anexar NF',
                            icon: <Paperclip className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
                            onClick: () => openNfModal(rowForActionMenu),
                          },
                        ]
                      : []),
                    ...(rowForActionMenu.status === 'FINALIZED' && rowForActionMenu.nfAttachment
                      ? [
                          {
                            label: 'Baixar NF',
                            icon: <Download className="h-4 w-4 shrink-0 text-gray-600 dark:text-gray-300" />,
                            onClick: () => handleDownloadAttachment(rowForActionMenu.nfAttachment!),
                          },
                        ]
                      : []),
                    {
                      label: 'Exportar PDF',
                      icon: <FileSpreadsheet className="h-4 w-4 shrink-0 text-gray-600 dark:text-gray-300" />,
                      onClick: () => handleExportPdf(rowForActionMenu),
                    },
                  ]}
                />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={!!detail}
        onClose={() => setDetail(null)}
        title="Detalhes do espelho"
        size="lg"
        footer={
          detail ? (
            <>
              {detail.status === 'APPROVED' ? (
                <button
                  type="button"
                  onClick={() => openNfModal(detail)}
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  Anexar NF
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => handleExportPdf(detail)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Exportar PDF
              </button>
            </>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-6">
            {(() => {
              const taxCodeRow = taxCodes.find((t) => t.id === detail.taxCodeId) ?? null;
              const rows = buildEspelhoDetailRows(
                detail,
                costCentersForEspelho,
                taxCodeRow as never,
                (taxCodeRow as { iss?: never } | null)?.iss ?? null,
                federalRatesForTaxCode(taxCodeRow)
              );
              const pick = (labels: string[]): DetailInfoField[] =>
                labels
                  .map((label) => rows.find(([l]) => l === label))
                  .filter((r): r is [string, string] => !!r)
                  .map(([label, value]) => ({
                    label,
                    value,
                    stacked: label === 'Observações' || label === 'Outras informações',
                  }));
              return (
                <>
                  <DetailInfoSection
                    title="Aprovação"
                    fields={[
                      { label: 'Status', value: ESPELHO_APPROVAL_STATUS_LABELS[detail.status] },
                      { label: 'Aprovado em', value: formatDateBr(detail.approvalDecidedAt) },
                      { label: 'Aprovado por', value: detail.approvalDecidedByName || '—' },
                      ...(detail.status === 'FINALIZED'
                        ? [
                            { label: 'Nº da nota fiscal', value: detail.nfNumber || '—' },
                            { label: 'Finalizado em', value: formatDateBr(detail.finalizedAt) },
                            { label: 'Finalizado por', value: detail.finalizedByName || '—' },
                          ]
                        : []),
                    ]}
                  />
                  <DetailInfoSection
                    title="Medição"
                    fields={pick([
                      'Referência da medição',
                      'Medição (R$)',
                      'Mão de obra (R$)',
                      'Material (R$)',
                      'Valor final da nota (R$)',
                      'Vencimento',
                      'Início da medição',
                      'Fim da medição',
                    ])}
                  />
                  <DetailInfoSection
                    title="Material e bases de cálculo"
                    fields={pick([
                      'Limite Material INSS',
                      'Limite Material ISS',
                      'Base de cálculo INSS',
                      'Base de cálculo ISS',
                    ])}
                  />
                  <DetailInfoSection
                    title="Dados da nota"
                    fields={pick([
                      'Prestador',
                      'Tomador',
                      'Centro de custo',
                      'Conta bancária',
                      'Código tributário (contrato)',
                      'Nº Empenho',
                      'Nº Processo',
                      'Ordem de Serviço',
                      'Unidade Predial',
                      'Observações',
                      'Outras informações',
                    ])}
                  />
                </>
              );
            })()}
            {detail.nfAttachment || detail.xmlAttachment ? (
              <DetailInfoSection title="Anexos">
                <div className="divide-y divide-gray-200 dark:divide-gray-700">
                  {(
                    [
                      { att: detail.nfAttachment, label: 'Nota fiscal (PDF ou imagem)' },
                      { att: detail.xmlAttachment, label: 'XML da nota fiscal' },
                    ] as const
                  )
                    .filter((row) => !!row.att)
                    .map(({ att, label }) => (
                      <div key={label} className="space-y-2 py-3">
                        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="min-w-[12rem] grow break-all text-gray-900 dark:text-gray-100">
                            {att!.name} ({humanFileSize(att!.size)})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(att!)}
                            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                          >
                            Baixar
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </DetailInfoSection>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={!!nfTarget}
        onClose={() => !nfSaving && setNfTarget(null)}
        title="Anexar nota fiscal"
        size="md"
        closeOnOverlayClick={!nfSaving}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Ao anexar a nota fiscal, o espelho{' '}
            <span className="font-semibold text-gray-900 dark:text-gray-100">
              {nfTarget?.measurementRef.trim() || nfTarget?.takerName || ''}
            </span>{' '}
            fica <strong>Finalizado</strong> e a NF passa a aparecer na página de Espelhos de NF.
          </p>
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Nota fiscal (PDF ou imagem) *
            </label>
            {nfFile ? (
              <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-gray-700 dark:bg-gray-800/60">
                <div className="rounded-md bg-red-100 p-2 dark:bg-red-900/30">
                  <FileText className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                    {nfFile.name}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {humanFileSize(nfFile.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNfFile(null)}
                  disabled={nfSaving}
                  className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                  title="Remover arquivo"
                  aria-label="Remover arquivo"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <FileDropZone
                label="Adicionar nota fiscal"
                hint="Clique ou arraste PDF ou imagem (até 10 MB)"
                accept=".pdf,image/*"
                disabled={nfSaving}
                onFiles={(files) => setNfFile(files[0] ?? null)}
              />
            )}
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Nº da nota fiscal
            </label>
            <input
              type="text"
              value={nfNumber}
              onChange={(e) => setNfNumber(e.target.value)}
              placeholder="Ex: 1234"
              disabled={nfSaving}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
            <button
              type="button"
              onClick={() => setNfTarget(null)}
              disabled={nfSaving}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void confirmNf()}
              disabled={nfSaving || !nfFile}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
            >
              {nfSaving ? 'Anexando…' : 'Anexar e finalizar'}
            </button>
          </div>
        </div>
      </Modal>
    </PageStack>
  );
}
