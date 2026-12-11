'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Building2, CalendarDays, ChevronRight, FileSpreadsheet, HardHat, Search } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { CadastroListEmpty, CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import api from '@/lib/api';

/**
 * Controladoria → Previsão de Custo em Obra: respostas de 7 perguntas dos relatórios mensais
 * (aba Reuniões dos contratos), por centro de custo → mês de competência. Somente leitura.
 */
const ROUTE = '/ponto/metricas/previsao-custo-obra';

type Resposta = { pergunta: string; resposta: string; complemento: string; tipo: string };
type Relatorio = {
  costCenterCode: string;
  costCenterName: string;
  contractId: string;
  contractName: string;
  contractNumber: string;
  entryId: string;
  monthKey: string;
  mes: string;
  responsavel: string;
  finalizadoEm: string;
  respostas: Resposta[];
};

type GrupoMes = { key: string; monthKey: string; label: string; relatorios: Relatorio[] };
type GrupoCc = { key: string; label: string; code: string; contratos: number; meses: GrupoMes[] };

/** Centro de custo → meses (mais recente primeiro) → relatórios (um por contrato). */
function agrupar(relatorios: Relatorio[]): GrupoCc[] {
  const ccs = new Map<string, { label: string; code: string; contratos: Set<string>; meses: Map<string, GrupoMes> }>();
  for (const r of relatorios) {
    const label = (r.costCenterName || r.contractName || 'Sem centro de custo').trim().toUpperCase();
    const ccKey = `cc:${r.costCenterCode || label}`;
    let cc = ccs.get(ccKey);
    if (!cc) ccs.set(ccKey, (cc = { label, code: r.costCenterCode, contratos: new Set(), meses: new Map() }));
    cc.contratos.add(r.contractId);
    const mKey = `${ccKey}|${r.monthKey || r.mes}`;
    let mes = cc.meses.get(mKey);
    if (!mes) cc.meses.set(mKey, (mes = { key: mKey, monthKey: r.monthKey, label: r.mes || r.monthKey, relatorios: [] }));
    mes.relatorios.push(r);
  }
  return [...ccs.entries()]
    .map(([key, cc]) => ({
      key,
      label: cc.label,
      code: cc.code,
      contratos: cc.contratos.size,
      meses: [...cc.meses.values()]
        .map((m) => ({ ...m, relatorios: m.relatorios.sort((a, b) => a.contractName.localeCompare(b.contractName, 'pt-BR')) }))
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

function TabelaRespostas({ relatorio, mostrarContrato }: { relatorio: Relatorio; mostrarContrato: boolean }) {
  return (
    <div className="overflow-hidden rounded-l-lg border border-r-0 border-gray-200 dark:border-gray-700">
      {mostrarContrato ? (
        <div className="border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300">
          {relatorio.contractName}
          {relatorio.contractNumber ? <span className="ml-2 font-normal normal-case">nº {relatorio.contractNumber}</span> : null}
        </div>
      ) : null}
      <table className="w-full text-sm">
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {relatorio.respostas.map((r) => (
            <tr key={r.pergunta}>
              <td className="px-4 py-2.5 text-gray-700 dark:text-gray-300">{r.pergunta}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold text-gray-900 dark:text-gray-100">
                {r.resposta || <span className="font-normal text-gray-400">—</span>}
                {r.complemento ? (
                  <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">{r.complemento}</span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
        Preenchido por {relatorio.responsavel || '—'}
      </div>
    </div>
  );
}

export default function PrevisaoCustoObraPage() {
  const router = useRouter();
  const [busca, setBusca] = useState('');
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
    queryKey: ['previsao-custo-obra'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: { perguntas: string[]; relatorios: Relatorio[] } }>(
        '/metricas/previsao-custo-obra',
        { timeout: 180_000 }
      );
      return res.data.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const grupos = useMemo(() => {
    const todos = agrupar(data?.relatorios ?? []);
    const termo = busca.trim();
    if (!termo) return todos;
    return todos.filter(
      (cc) =>
        textMatchesSearch(cc.label, termo) ||
        textMatchesSearch(cc.code, termo) ||
        cc.meses.some((m) => m.relatorios.some((r) => textMatchesSearch(r.contractName, termo)))
    );
  }, [data, busca]);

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
  const totalRelatorios = data?.relatorios.length ?? 0;
  const totalMeses = new Set((data?.relatorios ?? []).map((r) => r.monthKey)).size;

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
              count={totalRelatorios.toLocaleString('pt-BR')}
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
                      Clique no centro de custo para ver os meses e no mês para ver as respostas
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  <div className="relative w-full sm:w-72">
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
                <div className="space-y-2">
                  {grupos.map((cc) => (
                    <div key={cc.key} className="rounded-lg border border-gray-200 dark:border-gray-700">
                      <button
                        type="button"
                        onClick={() => alternar(cc.key)}
                        aria-expanded={abertos.has(cc.key)}
                        className="flex w-full items-center gap-2 rounded-lg px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                      >
                        <ChevronRight
                          className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${abertos.has(cc.key) ? 'rotate-90' : ''}`}
                        />
                        <span className="truncate text-base font-semibold uppercase text-gray-900 dark:text-gray-100">
                          {cc.label}
                        </span>
                        <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                          {cc.meses.length} {cc.meses.length === 1 ? 'mês' : 'meses'}
                          {cc.contratos > 1 ? ` · ${cc.contratos} contratos` : ''}
                        </span>
                      </button>
                      {abertos.has(cc.key) && (
                        <div className="space-y-2 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                          {cc.meses.map((mes) => (
                            <div key={mes.key} className="rounded-l-lg border border-r-0 border-gray-200 dark:border-gray-700">
                              <button
                                type="button"
                                onClick={() => alternar(mes.key)}
                                aria-expanded={abertos.has(mes.key)}
                                className="flex w-full items-center gap-2 rounded-lg px-4 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                              >
                                <ChevronRight
                                  className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${abertos.has(mes.key) ? 'rotate-90' : ''}`}
                                />
                                <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                                  Competência
                                </span>
                                <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                                  {mes.label}
                                </span>
                              </button>
                              {abertos.has(mes.key) && (
                                <div className="space-y-3 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                                  {mes.relatorios.map((r) => (
                                    <TabelaRespostas
                                      key={`${r.contractId}-${r.entryId}`}
                                      relatorio={r}
                                      mostrarContrato={cc.contratos > 1}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
