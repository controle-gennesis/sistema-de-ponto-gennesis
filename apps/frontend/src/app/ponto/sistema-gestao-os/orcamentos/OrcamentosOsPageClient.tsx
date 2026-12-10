'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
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

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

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

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budget-detail', openId] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budget-inbox'] });
  };

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;
  const rows = (data?.items ?? []).filter((r) => !onlyMine || r.waitingMe);
  const ACTIVE: BudgetStatus[] = ['DRAFT', 'IN_ANALYSIS', 'NEEDS_COMPLEMENT', 'CONTESTED', 'VALIDATED', 'APPROVED'];

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/orcamentos">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Orçamentos de OS"
            description="Orçamentos das ordens de serviço: validação técnica, aprovação e consulta por situação."
          />

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className={labelClass}>Buscar</label>
              <input className={inputClass} placeholder="Nº do orçamento, imóvel, escopo ou quem elaborou" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="w-48">
              <label className={labelClass}>Situação</label>
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              Só os que aguardam minha ação
            </label>
          </div>

          {isLoading ? (
            <Loading message="Carregando orçamentos..." />
          ) : error ? (
            <p className="text-sm text-red-600">
              {(error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível carregar'}
            </p>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              {onlyMine ? 'Nenhum orçamento aguardando sua ação.' : 'Nenhum orçamento encontrado.'}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800/60">
                  <tr className="text-left text-[11px] uppercase text-gray-500 dark:text-gray-400">
                    <th className="px-3 py-2">Nº</th>
                    <th className="px-3 py-2">Chamado / OS</th>
                    <th className="px-3 py-2">Imóvel / unidade</th>
                    <th className="px-3 py-2">Elaborado por</th>
                    <th className="px-3 py-2">Total</th>
                    <th className="px-3 py-2">Situação</th>
                    <th className="px-3 py-2">Atualizado</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className={`cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/40 ${openId === r.id ? 'bg-red-50/60 dark:bg-red-900/10' : ''}`}
                      onClick={() => setOpenId(openId === r.id ? null : r.id)}
                    >
                      <td className="px-3 py-2 font-semibold">
                        {r.number}
                        {r.waitingMe ? <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Sua vez</span> : null}
                      </td>
                      <td className="px-3 py-2">
                        {r.displayNumber != null ? `Chamado #${r.displayNumber}` : '—'}
                        {r.osNumber != null ? ` · OS #${r.osNumber}` : ''}
                        {r.osTitle ? <span className="block text-xs text-gray-500">{r.osTitle}</span> : null}
                      </td>
                      <td className="px-3 py-2">
                        {r.buildingName || '—'}
                        {r.unitLabel ? <span className="block text-xs text-gray-500">{r.unitLabel}</span> : null}
                      </td>
                      <td className="px-3 py-2">{r.createdByName || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{money(r.total)}</td>
                      <td className="px-3 py-2"><BudgetBadge status={r.status} label={r.statusLabel} /></td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-gray-500">
                        {new Date(r.updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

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
      </MainLayout>
    </ProtectedRoute>
  );
}
