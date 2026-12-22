'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Calculator, Eye, Filter, Search, X } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
} from '@/components/ui/CadastroListSummary';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
  listTableRowClasses,
} from '@/components/ui/RowActionMenu';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import api from '@/lib/api';
import {
  BudgetBadge,
  GestaoOsBudgetView,
  type Budget,
  type BudgetRights,
  type BudgetStatus
} from '@/components/gestao-os/GestaoOsBudgetTab';

/** Orçamentos de OS (req 13 e 18): fila de validação técnica e aprovação, e consulta por situação. */

type Row = {
  id: string;
  number: number;
  workOrderId: string;
  osNumber: number | null;
  displayNumber: number | null;
  osTitle: string | null;
  status: BudgetStatus;
  statusLabel: string;
  total: number;
  buildingName: string | null;
  unitLabel: string | null;
  createdByName: string | null;
  updatedAt: string;
  waitingMe: boolean;
};

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'IN_ANALYSIS', label: 'Em análise' },
  { value: 'CONTESTED', label: 'Em contestação' },
  { value: 'VALIDATED', label: 'Validado' },
  { value: 'NEEDS_COMPLEMENT', label: 'Em complementação' },
  { value: 'DRAFT', label: 'Em elaboração' },
  { value: 'APPROVED', label: 'Aprovado' },
  { value: 'REJECTED', label: 'Rejeitado' },
  { value: 'CANCELLED', label: 'Cancelado' }
];
const STATUS_SELECT_OPTIONS = labeledToSelectOptions(STATUS_OPTIONS);

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const labelClass = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';

export default function OrcamentosOsPageClient() {
  const router = useRouter();
  const queryClient = useQueryClient();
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

  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['gestao-os-budgets', status, search],
    queryFn: async () =>
      (await api.get('/gestao-os/budgets', { params: { status: status || undefined, search: search || undefined } })).data
        ?.data as { rights: BudgetRights; items: Row[] },
    retry: false
  });
  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ['gestao-os-budget-detail', openId],
    queryFn: async () => (await api.get(`/gestao-os/budgets/${openId}`)).data?.data as { budget: Budget; rights: BudgetRights },
    enabled: !!openId
  });

  const rows = useMemo(
    () => (data?.items ?? []).filter((r) => !onlyMine || r.waitingMe),
    [data, onlyMine]
  );
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(rows);
  const rowDoMenu = rowForActionMenu as Row | null;
  const hasActiveFilters = status !== '' || onlyMine;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budget-detail', openId] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budget-inbox'] });
  };

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;
  const ACTIVE: BudgetStatus[] = ['DRAFT', 'IN_ANALYSIS', 'NEEDS_COMPLEMENT', 'CONTESTED', 'VALIDATED', 'APPROVED'];
  const errorMessage = error
    ? (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível carregar'
    : null;

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/orcamentos">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Orçamentos de OS"
            description="Consulte e acompanhe os orçamentos das ordens de serviço."
          />

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                    <Calculator className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Orçamentos</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {rows.length} {rows.length === 1 ? 'orçamento' : 'orçamentos'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Pesquisar..."
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {search ? (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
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
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isLoading ? (
                <CadastroListLoading message="Carregando orçamentos..." />
              ) : errorMessage ? (
                <p className="py-8 text-center text-sm text-red-600">{errorMessage}</p>
              ) : rows.length === 0 ? (
                <CadastroListEmpty
                  icon={Calculator}
                  title={onlyMine && !search.trim() && !status ? 'Nenhum orçamento aguardando sua ação' : 'Nenhum orçamento encontrado'}
                  hint={
                    onlyMine
                      ? 'Abra o filtro e desmarque “Só os que aguardam minha ação” para ver todos'
                      : 'Tente ajustar a busca ou os filtros'
                  }
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={1}
                    endItem={rows.length}
                    total={rows.length}
                    itemLabel="registro"
                    itemLabelPlural="registros"
                  />
                  <div className="table-scroll">
                    <table className={cadastroListClasses.table}>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th className={`${cadastroListClasses.th} w-20 whitespace-nowrap !px-2 sm:!px-3`}>Nº</th>
                          <th className={cadastroListClasses.th}>Chamado / OS</th>
                          <th className={cadastroListClasses.th}>Imóvel / Unidade</th>
                          <th className={cadastroListClasses.th}>Elaborado por</th>
                          <th className={cadastroListClasses.thRight}>Total</th>
                          <th className={cadastroListClasses.thCenter}>Situação</th>
                          <th className={cadastroListClasses.thCenter}>Atualizado</th>
                          <th className={cadastroListClasses.thRight}>Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {rows.map((r) => (
                          <tr
                            key={r.id}
                            className={`${listTableRowClasses.trNavigable} ${openId === r.id ? 'bg-red-50/60 dark:bg-red-900/10' : ''}`}
                            onClick={() => setOpenId(openId === r.id ? null : r.id)}
                          >
                            <td className={`${cadastroListClasses.tdMono} w-20 !px-2 sm:!px-3`}>
                              {r.number}
                              {r.waitingMe ? (
                                <div className="mt-1">
                                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white">
                                    Sua vez
                                  </span>
                                </div>
                              ) : null}
                            </td>
                            <td className="px-3 py-4 sm:px-6">
                              <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                                {r.displayNumber != null ? `Chamado #${r.displayNumber}` : '-'}
                                {r.osNumber != null ? ` · OS #${r.osNumber}` : ''}
                              </div>
                              {r.osTitle ? <div className="text-xs text-gray-500 dark:text-gray-400">{r.osTitle}</div> : null}
                            </td>
                            <td className="px-3 py-4 sm:px-6">
                              <div className="text-sm text-gray-900 dark:text-gray-100">{r.buildingName || '-'}</div>
                              {r.unitLabel ? <div className="text-xs text-gray-500 dark:text-gray-400">{r.unitLabel}</div> : null}
                            </td>
                            <td className="px-3 py-4 text-sm text-gray-700 dark:text-gray-300 sm:px-6">{r.createdByName || '-'}</td>
                            <td className="whitespace-nowrap px-3 py-4 text-right text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 sm:px-6">
                              {money(r.total)}
                            </td>
                            <td className={cadastroListClasses.tdCenter}>
                              <BudgetBadge status={r.status} label={r.statusLabel} />
                            </td>
                            <td className={`${cadastroListClasses.tdCenter} whitespace-nowrap`}>
                              {new Date(r.updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                            </td>
                            <RowActionMenuCell
                              isOpen={isRowMenuOpen(r.id)}
                              onToggle={(e) => toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)}
                            />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rowActionMenu && rowDoMenu ? (
                    <RowActionMenuPortal
                      menu={rowActionMenu}
                      onClose={closeRowActionMenu}
                      hideDefaultActions
                      extraItems={[
                        {
                          label: openId === rowDoMenu.id ? 'Fechar Orçamento' : 'Abrir Orçamento',
                          icon: <Eye className="h-4 w-4" />,
                          onClick: () => {
                            setOpenId(openId === rowDoMenu.id ? null : rowDoMenu.id);
                            closeRowActionMenu();
                          },
                        },
                      ]}
                    />
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          {openId ? (
            loadingDetail || !detail ? (
              <Loading message="Abrindo orçamento..." />
            ) : (
              <GestaoOsBudgetView
                budget={detail.budget}
                rights={detail.rights}
                isActive={ACTIVE.includes(detail.budget.status)}
                onChanged={refresh}
              />
            )
          ) : null}
        </PageStack>

        <Modal isOpen={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filtros" size="md">
          <div className="space-y-4">
            <div>
              <label className={labelClass}>Situação</label>
              <StringSingleSelectDropdown
                value={status}
                onChange={setStatus}
                options={STATUS_SELECT_OPTIONS}
                allowEmpty={false}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={onlyMine}
                onChange={(e) => setOnlyMine(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
              />
              Só os que aguardam minha ação
            </label>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
              <button
                type="button"
                onClick={() => {
                  setStatus('');
                  setOnlyMine(false);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Limpar filtros
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                Aplicar
              </button>
            </div>
          </div>
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
