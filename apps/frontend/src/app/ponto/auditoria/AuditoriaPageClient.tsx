'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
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
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300';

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

  const set = (key: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((prev) => ({ ...prev, [key]: e.target.value }));
  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;
  const rows = data?.data ?? [];

  return (
    <ProtectedRoute route="/ponto/auditoria">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Auditoria das operações"
            description="Consulta somente leitura: quem fez, quando, sobre qual registro e o que mudou."
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelClass}>De</label>
              <input type="date" className={inputClass} value={draft.from} onChange={set('from')} />
            </div>
            <div>
              <label className={labelClass}>Até</label>
              <input type="date" className={inputClass} value={draft.to} onChange={set('to')} />
            </div>
            <div>
              <label className={labelClass}>Usuário</label>
              <input className={inputClass} placeholder="Nome" value={draft.user} onChange={set('user')} />
            </div>
            <div>
              <label className={labelClass}>Unidade administrativa</label>
              <input className={inputClass} placeholder="Centro de custo ou setor" value={draft.unit} onChange={set('unit')} />
            </div>
            <div>
              <label className={labelClass}>Módulo</label>
              <select className={inputClass} value={draft.module} onChange={set('module')}>
                <option value="">Todos</option>
                {(meta?.modules ?? []).map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Tipo de operação</label>
              <select className={inputClass} value={draft.action} onChange={set('action')}>
                <option value="">Todas</option>
                {(meta?.actions ?? []).map((a) => (
                  <option key={a.value} value={a.value}>{a.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>OS, documento ou descrição</label>
              <input className={inputClass} placeholder="Ex.: OS #12, nome do documento" value={draft.q} onChange={set('q')} />
            </div>
            <div>
              <label className={labelClass}>ID da transação</label>
              <input className={inputClass} placeholder="ID do evento ou do registro" value={draft.transactionId} onChange={set('transactionId')} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={apply} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">
              Consultar
            </button>
            <button type="button" onClick={clear} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800">
              Limpar
            </button>
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800">
              <Download className="h-4 w-4" />
              Exportar CSV
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
            <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <tr>
                  <th className="px-3 py-2">Data e hora</th>
                  <th className="px-3 py-2">Usuário</th>
                  <th className="px-3 py-2">Módulo</th>
                  <th className="px-3 py-2">Operação</th>
                  <th className="px-3 py-2">Registro</th>
                  <th className="px-3 py-2">Efeito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {isLoading ? (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">Carregando...</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">Nenhum evento encontrado.</td></tr>
                ) : (
                  rows.map((row) => (
                    <React.Fragment key={row.id}>
                      <tr className="align-top">
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{when(row.at)}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-gray-900 dark:text-gray-100">{row.userName ?? '—'}</div>
                          {row.unit ? <div className="text-xs text-gray-500">{row.unit}</div> : null}
                        </td>
                        <td className="px-3 py-2">{row.module}</td>
                        <td className="px-3 py-2">{row.actionLabel}</td>
                        <td className="px-3 py-2">
                          <div>{row.entity}</div>
                          {row.reference ? <div className="text-xs text-gray-500">{row.reference}</div> : null}
                        </td>
                        <td className="px-3 py-2">
                          <div>{row.summary}</div>
                          {row.details.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setOpenId((prev) => (prev === row.id ? null : row.id))}
                              className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                            >
                              {openId === row.id ? 'Ocultar detalhes' : 'Ver detalhes'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {openId === row.id ? (
                        <tr className="bg-gray-50 dark:bg-gray-800/50">
                          <td colSpan={6} className="px-3 py-2 text-xs text-gray-700 dark:text-gray-300">
                            <ul className="space-y-0.5">
                              {row.details.map((d, i) => (
                                <li key={`${d.label}-${i}`}>
                                  <span className="font-medium">{d.label}:</span>{' '}
                                  {d.from !== undefined ? `${d.from} → ${d.to}` : d.to}
                                </li>
                              ))}
                            </ul>
                            <p className="mt-1 text-gray-500">
                              ID do evento: {row.id}
                              {row.entityId ? ` · ID do registro: ${row.entityId}` : ''}
                              {row.ipAddress ? ` · IP: ${row.ipAddress}` : ''}
                            </p>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data?.pagination ? (
            <div className="flex items-center justify-between text-sm text-gray-600 dark:text-gray-300">
              <span>
                {data.pagination.total} {data.pagination.total === 1 ? 'evento' : 'eventos'}
                {isFetching ? ' · atualizando...' : ''}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 disabled:opacity-50 dark:border-gray-600">
                  Anterior
                </button>
                <span>
                  Página {data.pagination.page} de {data.pagination.pages}
                </span>
                <button type="button" disabled={page >= data.pagination.pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 disabled:opacity-50 dark:border-gray-600">
                  Próxima
                </button>
              </div>
            </div>
          ) : null}
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
