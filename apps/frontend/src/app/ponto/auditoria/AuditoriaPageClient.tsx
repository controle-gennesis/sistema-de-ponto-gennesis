'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Download, Eye, Filter, ScrollText, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { ListPagination } from '@/components/ui/ListPagination';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  getCadastroListRange,
} from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses, listTableRowClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import api from '@/lib/api';

type AuditRow = {
  id: string;
  at: string;
  userName: string | null;
  unit: string | null;
  module: string;
  entity: string;
  entityId: string | null;
  reference: string | null;
  actionLabel: string;
  summary: string | null;
  details: Array<{ label: string; from?: string; to?: string }>;
  ipAddress: string | null;
};

const inputClass =
  'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const btnOutline =
  'flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
const td = 'px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6';
const PAGE_SIZE = 25;

export default function AuditoriaPageClient() {
  const router = useRouter();
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };
  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const empty = { from: '', to: '', user: '', unit: '', module: '', action: '', q: '', transactionId: '' };
  const [draft, setDraft] = useState(empty);
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const { data: meta } = useQuery({
    queryKey: ['audit-meta'],
    queryFn: async () =>
      (await api.get('/audit-logs/meta')).data?.data as {
        modules: string[];
        actions: Array<{ value: string; label: string }>;
      }
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['audit-logs', filters, page],
    queryFn: async () => {
      const res = await api.get('/audit-logs', { params: { ...filters, page, limit: 25 } });
      return res.data as {
        data: AuditRow[];
        pagination: { page: number; pages: number; total: number };
      };
    }
  });

  const hasActiveFilters = Object.entries(filters).some(([k, v]) => k !== 'q' && v !== '');

  const apply = () => {
    setFilters(draft);
    setPage(1);
  };
  const clear = () => {
    setDraft(empty);
    setFilters(empty);
    setPage(1);
  };
  const exportCsv = async () => {
    try {
      const res = await api.get('/audit-logs/export', { params: filters, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'auditoria.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error('Não foi possível exportar. Restrinja o período ou os filtros.');
    }
  };

  const setField = (key: keyof typeof empty) => (value: string) => setDraft((prev) => ({ ...prev, [key]: value }));
  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });

  const rows = data?.data ?? [];
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } = useRowActionMenu(rows);

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;

  const total = data?.pagination?.total ?? 0;
  const totalPages = data?.pagination?.pages ?? 1;
  const { startItem, endItem } = getCadastroListRange(page, PAGE_SIZE, total);
  const moduleOptions = labeledToSelectOptions((meta?.modules ?? []).map((m) => ({ value: m, label: m })));
  const actionOptions = labeledToSelectOptions((meta?.actions ?? []).map((a) => ({ value: a.value, label: a.label })));

  return (
    <ProtectedRoute route="/ponto/auditoria">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Auditoria"
            description="Consulte quem fez, quando, sobre qual registro e o que mudou nas operações do sistema"
          />

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                    <ScrollText className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Operações Registradas</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {total} {total === 1 ? 'evento encontrado' : 'eventos encontrados'}
                      {isFetching ? ' · atualizando...' : ''}
                    </p>
                  </div>
                </div>
                <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[320px] sm:min-w-[260px] sm:flex-none sm:basis-auto">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      value={draft.q}
                      onChange={(e) => setField('q')(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && apply()}
                      placeholder="Pesquisar OS, documento ou descrição..."
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {draft.q ? (
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...draft, q: '' };
                          setDraft(next);
                          setFilters(next);
                          setPage(1);
                        }}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFilters(true)}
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
                  <button type="button" onClick={exportCsv} className={btnOutline}>
                    <Download className="h-4 w-4 shrink-0" />
                    <span>Exportar CSV</span>
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isLoading ? (
                <CadastroListLoading message="Carregando eventos..." />
              ) : rows.length === 0 ? (
                <CadastroListEmpty icon={ScrollText} title="Nenhum evento encontrado" hint="Ajuste os filtros para ver outras operações" />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={startItem}
                    endItem={endItem}
                    total={total}
                    itemLabel="evento"
                    itemLabelPlural="eventos"
                    currentPage={page}
                    totalPages={totalPages}
                  />
                  <div className="table-scroll">
                    <table className={cadastroListClasses.table}>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th scope="col" className={cadastroListClasses.thCenter}>Data e Hora</th>
                          <th scope="col" className={cadastroListClasses.th}>Usuário</th>
                          <th scope="col" className={cadastroListClasses.thCenter}>Módulo</th>
                          <th scope="col" className={cadastroListClasses.thCenter}>Operação</th>
                          <th scope="col" className={cadastroListClasses.th}>Registro</th>
                          <th scope="col" className={cadastroListClasses.th}>Efeito</th>
                          <th scope="col" className={cadastroListClasses.thRight}>Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {rows.map((row) => (
                          <React.Fragment key={row.id}>
                            <tr className={`${listTableRowClasses.tr} align-top`}>
                              <td className={`${td} whitespace-nowrap text-center tabular-nums`}>{when(row.at)}</td>
                              <td className="px-3 py-4 sm:px-6">
                                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{row.userName ?? '-'}</div>
                                {row.unit ? <div className="text-xs text-gray-500">{row.unit}</div> : null}
                              </td>
                              <td className={`${td} text-center`}>{row.module}</td>
                              <td className={`${td} text-center`}>{row.actionLabel}</td>
                              <td className="px-3 py-4 sm:px-6">
                                <div className="text-sm text-gray-900 dark:text-gray-100">{row.entity}</div>
                                {row.reference ? <div className="text-xs text-gray-500">{row.reference}</div> : null}
                              </td>
                              <td className={td}>{row.summary}</td>
                              <RowActionMenuCell
                                isOpen={isRowMenuOpen(row.id)}
                                onToggle={(e) => toggleRowActionMenu(row.id, e.currentTarget as HTMLButtonElement)}
                              />
                            </tr>
                            {openId === row.id ? (
                              <tr className="bg-gray-50 dark:bg-gray-800/50">
                                <td colSpan={7} className="px-3 py-4 text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                                  {row.details.length > 0 ? (
                                    <ul className="space-y-1">
                                      {row.details.map((d, i) => (
                                        <li key={`${d.label}-${i}`}>
                                          <span className="font-medium">{d.label}:</span>{' '}
                                          {d.from !== undefined ? `${d.from} → ${d.to}` : d.to}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p>Sem detalhes adicionais.</p>
                                  )}
                                  <p className="mt-2 text-xs text-gray-500">
                                    ID do evento: {row.id}
                                    {row.entityId ? ` · ID do registro: ${row.entityId}` : ''}
                                    {row.ipAddress ? ` · IP: ${row.ipAddress}` : ''}
                                  </p>
                                </td>
                              </tr>
                            ) : null}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rowActionMenu && rowForActionMenu && (
                    <RowActionMenuPortal
                      menu={rowActionMenu}
                      onClose={closeRowActionMenu}
                      hideDefaultActions
                      extraItems={[
                        {
                          label: openId === rowForActionMenu.id ? 'Ocultar Detalhes' : 'Ver Detalhes',
                          icon: <Eye className="h-4 w-4" />,
                          onClick: () => setOpenId((prev) => (prev === rowForActionMenu.id ? null : rowForActionMenu.id)),
                        },
                      ]}
                    />
                  )}
                  <ListPagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
                </>
              )}
            </CardContent>
          </Card>

          <Modal isOpen={showFilters} onClose={() => setShowFilters(false)} title="Filtros" size="lg">
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelClass}>De</label>
                  <DatePickerField value={draft.from} onChange={setField('from')} />
                </div>
                <div>
                  <label className={labelClass}>Até</label>
                  <DatePickerField value={draft.to} onChange={setField('to')} />
                </div>
                <div>
                  <label className={labelClass}>Usuário</label>
                  <input className={inputClass} placeholder="Digite o nome do usuário" value={draft.user} onChange={(e) => setField('user')(e.target.value)} />
                </div>
                <div>
                  <label className={labelClass}>Unidade administrativa</label>
                  <input className={inputClass} placeholder="Digite o centro de custo ou setor" value={draft.unit} onChange={(e) => setField('unit')(e.target.value)} />
                </div>
                <div>
                  <label className={labelClass}>Módulo</label>
                  <StringSingleSelectDropdown value={draft.module} onChange={setField('module')} options={moduleOptions} placeholder="Todos" emptyOptionLabel="Todos" />
                </div>
                <div>
                  <label className={labelClass}>Tipo de operação</label>
                  <StringSingleSelectDropdown value={draft.action} onChange={setField('action')} options={actionOptions} placeholder="Todas" emptyOptionLabel="Todas" />
                </div>
              </div>
              <div>
                <label className={labelClass}>ID da transação</label>
                <input className={inputClass} placeholder="Digite o ID do evento ou do registro" value={draft.transactionId} onChange={(e) => setField('transactionId')(e.target.value)} />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...empty, q: draft.q };
                    setDraft(next);
                    setFilters(next);
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Limpar filtros
                </button>
                <button
                  type="button"
                  onClick={() => {
                    apply();
                    setShowFilters(false);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </Modal>
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
