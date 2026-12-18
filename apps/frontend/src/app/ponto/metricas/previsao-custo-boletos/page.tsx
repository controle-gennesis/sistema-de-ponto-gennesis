'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Banknote, CalendarClock, CalendarDays, Clock, Search } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { CadastroListEmpty, CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import api from '@/lib/api';
import {
  agrupar,
  brl,
  BoletosPorMes,
  diasEntre,
  somar,
  type Boleto,
} from '@/components/controladoria/BoletosViews';

/**
 * Controladoria → Previsão de Custo em Boletos: boletos vencidos e a vencer do Controle de Boletos
 * (Suprimentos), agrupados por mês de vencimento. Somente leitura.
 */
const ROUTE = '/ponto/metricas/previsao-custo-boletos';

export default function PrevisaoCustoBoletosPage() {
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('');
  const [polo, setPolo] = useState('');
  const [centroCusto, setCentroCusto] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['previsao-custo-boletos'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: { hoje: string; boletos: Boleto[] } }>(
        '/metricas/previsao-custo-boletos'
      );
      return res.data.data;
    },
    staleTime: 60 * 1000,
  });

  const hoje = data?.hoje ?? new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const todos = useMemo(() => data?.boletos ?? [], [data]);

  const opcoesPolo = useMemo(() => [...new Set(todos.map((b) => b.polo).filter(Boolean))].sort(), [todos]);
  const opcoesCc = useMemo(
    () =>
      [...new Set(todos.filter((b) => !polo || b.polo === polo).map((b) => b.centroCusto).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR')
      ),
    [todos, polo]
  );

  /** Filtros de polo, centro de custo e busca (sem a situação), para os cartões. */
  const baseFiltrada = useMemo(() => {
    const termo = busca.trim();
    return todos.filter((b) => {
      if (polo && b.polo !== polo) return false;
      if (centroCusto && b.centroCusto !== centroCusto) return false;
      if (!termo) return true;
      return (
        textMatchesSearch(b.fornecedor, termo) ||
        textMatchesSearch(b.oc, termo) ||
        textMatchesSearch(b.nf, termo) ||
        textMatchesSearch(b.centroCusto, termo)
      );
    });
  }, [todos, polo, centroCusto, busca]);

  const filtrados = useMemo(
    () => (situacao ? baseFiltrada.filter((b) => b.status === situacao) : baseFiltrada),
    [baseFiltrada, situacao]
  );
  const grupos = useMemo(() => agrupar(filtrados), [filtrados]);

  const cartoes = useMemo(() => {
    const vencidos = baseFiltrada.filter((b) => b.status === 'VENCIDO');
    const aVencer = baseFiltrada.filter((b) => b.status === 'A_VENCER');
    const ate = (dias: number) =>
      aVencer.filter((b) => b.vencimento && diasEntre(hoje, b.vencimento) <= dias);
    return { vencidos, aVencer, em7: ate(7), em30: ate(30) };
  }, [baseFiltrada, hoje]);

  const alternar = (key: string) =>
    setAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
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
  const errorMessage =
    (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message ||
    (error instanceof Error ? error.message : 'Erro ao carregar os boletos.');
  const qtd = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'boleto' : 'boletos'}`;
  const totalFiltrado = somar(filtrados);

  return (
    <ProtectedRoute route={ROUTE}>
      <MainLayout userRole="EMPLOYEE" userName={user.name || 'Usuário'} onLogout={handleLogout}>
        <div className="space-y-6">
          <div className="flex w-full flex-col items-center text-center">
            <h1 className="w-full text-center text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">
              Previsão de Custo em Boletos
            </h1>
            <p className="mt-2 w-full text-center text-sm text-gray-600 dark:text-gray-400 sm:text-base">
              Boletos vencidos e a vencer do Controle de Boletos, por mês de vencimento
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
            <FilterStatCard
              label="Vencidos"
              count={brl(somar(cartoes.vencidos))}
              subtitle={qtd(cartoes.vencidos.length)}
              icon={AlertTriangle}
              iconBg="bg-red-50 dark:bg-red-950/40"
              iconColor="text-red-600 dark:text-red-400"
              loading={isLoading}
              isActive={situacao === 'VENCIDO'}
              onClick={() => setSituacao((s) => (s === 'VENCIDO' ? '' : 'VENCIDO'))}
            />
            <FilterStatCard
              label="A vencer"
              count={brl(somar(cartoes.aVencer))}
              subtitle={qtd(cartoes.aVencer.length)}
              icon={CalendarDays}
              iconBg="bg-sky-50 dark:bg-sky-950/40"
              iconColor="text-sky-600 dark:text-sky-400"
              loading={isLoading}
              isActive={situacao === 'A_VENCER'}
              onClick={() => setSituacao((s) => (s === 'A_VENCER' ? '' : 'A_VENCER'))}
            />
            <FilterStatCard
              label="Vencem em 7 dias"
              count={brl(somar(cartoes.em7))}
              subtitle={qtd(cartoes.em7.length)}
              icon={Clock}
              iconBg="bg-amber-50 dark:bg-amber-950/40"
              iconColor="text-amber-600 dark:text-amber-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Vencem em 30 dias"
              count={brl(somar(cartoes.em30))}
              subtitle={qtd(cartoes.em30.length)}
              icon={CalendarClock}
              iconBg="bg-emerald-50 dark:bg-emerald-950/40"
              iconColor="text-emerald-600 dark:text-emerald-400"
              loading={isLoading}
            />
          </div>

          {isError ? (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{errorMessage}</p>
            </div>
          ) : null}

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-50 p-2 sm:p-3 dark:bg-red-950/40">
                    <Banknote className="h-5 w-5 text-red-600 sm:h-6 sm:w-6 dark:text-red-400" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 sm:text-lg">
                      Por mês de vencimento
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {qtd(filtrados.length)} · {brl(totalFiltrado)} · clique no mês para ver os boletos
                    </p>
                  </div>
                </div>
                <div className={`${cadastroListClasses.cardToolbar} flex-wrap`}>
                  <StringSingleSelectDropdown
                    value={situacao}
                    onChange={setSituacao}
                    options={[
                      { value: 'VENCIDO', label: 'Vencidos' },
                      { value: 'A_VENCER', label: 'A vencer' },
                    ]}
                    allowEmpty
                    emptyOptionLabel="Todas as situações"
                    placeholder="Todas as situações"
                    disableSearch
                    className="w-full sm:w-44"
                    menuAlign="end"
                  />
                  <StringSingleSelectDropdown
                    value={polo}
                    onChange={(v) => {
                      setPolo(v);
                      setCentroCusto('');
                    }}
                    options={opcoesPolo}
                    allowEmpty
                    emptyOptionLabel="Todos os polos"
                    placeholder="Todos os polos"
                    searchPlaceholder="Pesquisar polo..."
                    emptyOptionsMessage="Nenhum polo."
                    className="w-full sm:w-40"
                    menuAlign="end"
                  />
                  <StringSingleSelectDropdown
                    value={centroCusto}
                    onChange={setCentroCusto}
                    options={opcoesCc}
                    allowEmpty
                    emptyOptionLabel="Todos os centros de custo"
                    placeholder="Todos os centros de custo"
                    searchPlaceholder="Pesquisar centro de custo..."
                    emptyOptionsMessage="Nenhum centro de custo."
                    className="w-full sm:w-60"
                    menuAlign="end"
                  />
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Buscar fornecedor, OC ou NF..."
                      className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isLoading ? (
                <CadastroListLoading message="Carregando boletos..." />
              ) : grupos.length === 0 ? (
                <CadastroListEmpty icon={Banknote} title="Nenhum boleto vencido ou a vencer encontrado." />
              ) : (
                <BoletosPorMes grupos={grupos} hoje={hoje} abertos={abertos} alternar={alternar} />
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
