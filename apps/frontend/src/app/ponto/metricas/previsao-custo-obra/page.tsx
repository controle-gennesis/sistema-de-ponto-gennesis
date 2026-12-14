'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  FileSpreadsheet,
  HardHat,
  Search,
} from 'lucide-react';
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
  contarPreenchidos,
  PainelTotais,
  PrevisaoObraPorCc,
  qtdRelatorios,
  rotuloCc,
  type Pergunta,
  type Relatorio,
} from '@/components/controladoria/PrevisaoObraViews';

/**
 * Controladoria → Previsão de Custo em Obra: respostas dos relatórios mensais (aba Reuniões dos
 * contratos), por centro de custo → mês de competência, com totais por contrato e de todos os
 * contratos, para as perguntas de faturamento e previsão de custo. Somente leitura.
 */
const ROUTE = '/ponto/metricas/previsao-custo-obra';

export default function PrevisaoCustoObraPage() {
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const [mesFiltro, setMesFiltro] = useState('');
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
    queryKey: ['previsao-custo-obra', 'v3'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: { perguntas: Pergunta[]; relatorios: Relatorio[] } }>(
        '/metricas/previsao-custo-obra',
        { timeout: 180_000 }
      );
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const perguntas = useMemo(() => data?.perguntas ?? [], [data]);

  const opcoesMes = useMemo(() => {
    const meses = new Map<string, string>();
    for (const r of data?.relatorios ?? []) if (r.monthKey) meses.set(r.monthKey, r.mes || r.monthKey);
    return [...meses.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([value, label]) => ({ value, label }));
  }, [data]);

  const relatoriosFiltrados = useMemo(() => {
    const termo = busca.trim();
    return (data?.relatorios ?? []).filter((r) => {
      if (!termo) return true;
      return (
        textMatchesSearch(rotuloCc(r), termo) ||
        textMatchesSearch(r.costCenterCode, termo) ||
        textMatchesSearch(r.contractName, termo)
      );
    });
  }, [data, busca]);

  /** Os totais são sempre de um mês: o escolhido, ou o mais recente. As respostas mostram todos os meses. */
  const mesSelecionado = opcoesMes.some((o) => o.value === mesFiltro) ? mesFiltro : opcoesMes[0]?.value ?? '';
  const relatoriosDoMes = useMemo(
    () => relatoriosFiltrados.filter((r) => r.monthKey === mesSelecionado),
    [relatoriosFiltrados, mesSelecionado]
  );

  const grupos = useMemo(() => agrupar(relatoriosFiltrados), [relatoriosFiltrados]);
  const preenchidos = useMemo(
    () => contarPreenchidos(grupos, (r) => r.monthKey === mesSelecionado),
    [grupos, mesSelecionado]
  );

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
    (error instanceof Error ? error.message : 'Erro ao carregar a previsão de custo.');
  const totalMeses = new Set(relatoriosFiltrados.map((r) => r.monthKey)).size;
  const mesLabel = opcoesMes.find((o) => o.value === mesSelecionado)?.label || '—';

  return (
    <ProtectedRoute route={ROUTE}>
      <MainLayout userRole="EMPLOYEE" userName={user.name || 'Usuário'} onLogout={handleLogout}>
        <div className="space-y-6">
          <div className="flex w-full flex-col items-center text-center">
            <h1 className="w-full text-center text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">
              Previsão de Custo em Obra
            </h1>
            <p className="mt-2 w-full text-center text-sm text-gray-600 dark:text-gray-400 sm:text-base">
              Faturamento e previsão de custo informados pela engenharia nos relatórios mensais
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
            <FilterStatCard
              label="Centros de custo"
              count={grupos.length.toLocaleString('pt-BR')}
              icon={Building2}
              iconBg="bg-sky-50 dark:bg-sky-950/40"
              iconColor="text-sky-600 dark:text-sky-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Meses de competência"
              count={totalMeses.toLocaleString('pt-BR')}
              icon={CalendarDays}
              iconBg="bg-amber-50 dark:bg-amber-950/40"
              iconColor="text-amber-600 dark:text-amber-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Relatórios preenchidos"
              count={relatoriosFiltrados.length.toLocaleString('pt-BR')}
              icon={FileSpreadsheet}
              iconBg="bg-red-50 dark:bg-red-950/40"
              iconColor="text-red-600 dark:text-red-400"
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
                    <HardHat className="h-5 w-5 text-red-600 sm:h-6 sm:w-6 dark:text-red-400" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 sm:text-lg">
                      Por centro de custo
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Clique no centro de custo para ver os totais e os meses, e no mês para ver as respostas
                    </p>
                  </div>
                </div>
                <div className={`${cadastroListClasses.cardToolbar} flex-wrap`}>
                  <StringSingleSelectDropdown
                    value={mesSelecionado}
                    onChange={setMesFiltro}
                    options={opcoesMes}
                    allowEmpty={false}
                    placeholder="Competência"
                    searchPlaceholder="Pesquisar mês..."
                    emptyOptionsMessage="Nenhum mês."
                    className="w-full sm:w-48"
                    menuAlign="end"
                  />
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      placeholder="Buscar centro de custo ou contrato..."
                      className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isLoading ? (
                <CadastroListLoading message="Carregando relatórios mensais..." />
              ) : grupos.length === 0 ? (
                <CadastroListEmpty icon={FileSpreadsheet} title="Nenhum relatório mensal preenchido encontrado." />
              ) : (
                <div className="space-y-4">
                  <PainelTotais
                    titulo="Total de todos os contratos"
                    competencia={mesLabel}
                    subtitulo={qtdRelatorios(relatoriosDoMes.length)}
                    preenchidos={preenchidos}
                    perguntas={perguntas}
                    relatorios={relatoriosDoMes}
                    destaque
                  />

                  <PrevisaoObraPorCc
                    grupos={grupos}
                    perguntas={perguntas}
                    noPeriodo={(r) => r.monthKey === mesSelecionado}
                    competencia={mesLabel}
                    abertos={abertos}
                    alternar={alternar}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
