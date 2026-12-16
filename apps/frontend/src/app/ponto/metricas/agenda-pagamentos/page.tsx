'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Clock, RefreshCw } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import {
  AgendaPagamentosView,
  fmtDataHora,
  type AgendaPagamentosSnapshot as Snapshot,
} from '@/components/metricas/AgendaPagamentosView';
import api from '@/lib/api';

/**
 * Agenda de Pagamentos — SOMENTE CONSULTA da consulta CONTASAPAGAR do TOTVS.
 * Nada aqui grava, edita ou exclui no TOTVS ou no Fluig. O TOTVS é lido às 02:00 e às 13:00
 * ou quando o usuário clica em Atualizar; a tela mostra a última leitura guardada no Conecta.
 */
const ROUTE = '/ponto/metricas/agenda-pagamentos';
const QUERY_KEY = ['agenda-pagamentos'];

export default function AgendaPagamentosPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  // Lê só a cópia guardada no Conecta — não chama o TOTVS.
  const { data, isLoading, isError, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => (await api.get<{ success: boolean; data: Snapshot }>('/metricas/agenda-pagamentos')).data.data,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  // Única ação que consulta o TOTVS (leitura da CONTASAPAGAR), além das leituras das 02:00 e 13:00.
  const atualizar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ success: boolean; data: Snapshot }>('/metricas/agenda-pagamentos/atualizar', {}, { timeout: 300_000 })
      ).data.data,
    onSuccess: (snap) => {
      queryClient.setQueryData(QUERY_KEY, snap);
      toast.success(`Agenda atualizada: ${snap.rowCount.toLocaleString('pt-BR')} linha(s) lidas do TOTVS.`);
    },
    onError: (err: { response?: { data?: { message?: string; error?: string } }; message?: string }) => {
      toast.error(
        err?.response?.data?.message || err?.response?.data?.error || err?.message || 'Erro ao consultar o TOTVS.'
      );
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  if (loadingUser) {
    return (
      <ProtectedRoute route={ROUTE}>
        <MainLayout userRole="EMPLOYEE" userName="Usuário" onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  const user = userData?.data || { name: 'Usuário' };
  const atualizandoAgora = atualizar.isPending || !!data?.atualizando;
  const errorMessage =
    (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message ||
    (error instanceof Error ? error.message : 'Erro ao carregar a agenda de pagamentos.');
  return (
    <ProtectedRoute route={ROUTE}>
      <MainLayout userRole="EMPLOYEE" userName={user.name || 'Usuário'} onLogout={handleLogout}>
        <div className="space-y-6">
          <div className="flex flex-col items-center text-center">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">Agenda de Pagamentos</h1>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400 sm:text-base">
              Contas a pagar do TOTVS por dia e por mês — somente consulta
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-800">
            <p className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <Clock className="h-4 w-4 text-gray-400" aria-hidden />
              Última leitura: <span className="font-semibold text-gray-900 dark:text-gray-100">{fmtDataHora(data?.fetchedAt ?? null)}</span>
              {data?.fetchedAt ? (
                <span className="text-gray-500 dark:text-gray-400">
                  ({data.trigger === 'cron' ? 'automática' : `botão Atualizar${data.fetchedByName ? ` · ${data.fetchedByName}` : ''}`})
                </span>
              ) : null}
              <span className="hidden text-xs text-gray-400 sm:inline">· atualiza sozinha às 02:00 e às 13:00</span>
            </p>
            <button
              type="button"
              onClick={() => atualizar.mutate()}
              disabled={atualizandoAgora}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
            >
              <RefreshCw className={`h-4 w-4 ${atualizandoAgora ? 'animate-spin' : ''}`} aria-hidden />
              {atualizandoAgora ? 'Consultando o TOTVS…' : 'Atualizar'}
            </button>
          </div>

          {data?.lastError ? (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                A última tentativa de consulta ao TOTVS falhou ({fmtDataHora(data.lastErrorAt)}): {data.lastError}
                {data.fetchedAt ? ' A agenda mostra a leitura anterior.' : ''}
              </p>
            </div>
          ) : null}
          {isError ? (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{errorMessage}</p>
            </div>
          ) : null}
          <AgendaPagamentosView rows={data?.rows} isLoading={isLoading} canceladosOcultos={data?.canceladosOcultos ?? 0} />
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
