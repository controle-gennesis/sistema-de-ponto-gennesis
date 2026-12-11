'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  ChevronRight,
  FileSpreadsheet,
  HardHat,
  Search,
  Sigma,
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

/**
 * Controladoria → Previsão de Custo em Obra: respostas dos relatórios mensais (aba Reuniões dos
 * contratos), por centro de custo → mês de competência, com totais por contrato e de todos os
 * contratos, para as 7 perguntas de faturamento e previsão de custo. Somente leitura.
 */
const ROUTE = '/ponto/metricas/previsao-custo-obra';

type Pergunta = { key: string; titulo: string; tipo: string; numerica: boolean };
type Resposta = { resposta: string; complemento: string; valor: number | null };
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
  respostas: Record<string, Resposta>;
};

type GrupoMes = { key: string; monthKey: string; label: string; relatorios: Relatorio[] };
type GrupoContrato = { contractId: string; contractName: string; contractNumber: string; relatorios: Relatorio[] };
type GrupoCc = { key: string; label: string; code: string; contratos: GrupoContrato[]; meses: GrupoMes[] };

function rotuloCc(r: Relatorio): string {
  return (r.costCenterName || r.contractName || 'Sem centro de custo').trim().toUpperCase();
}

/** Centro de custo → contratos e meses (mais recente primeiro) → relatórios (um por contrato). */
function agrupar(relatorios: Relatorio[]): GrupoCc[] {
  const ccs = new Map<
    string,
    { label: string; code: string; contratos: Map<string, GrupoContrato>; meses: Map<string, GrupoMes> }
  >();
  for (const r of relatorios) {
    const label = rotuloCc(r);
    const ccKey = `cc:${r.costCenterCode || label}`;
    let cc = ccs.get(ccKey);
    if (!cc) ccs.set(ccKey, (cc = { label, code: r.costCenterCode, contratos: new Map(), meses: new Map() }));
    let ct = cc.contratos.get(r.contractId);
    if (!ct) {
      cc.contratos.set(
        r.contractId,
        (ct = { contractId: r.contractId, contractName: r.contractName, contractNumber: r.contractNumber, relatorios: [] })
      );
    }
    ct.relatorios.push(r);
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
      contratos: [...cc.contratos.values()].sort((a, b) => a.contractName.localeCompare(b.contractName, 'pt-BR')),
      meses: [...cc.meses.values()]
        .map((m) => ({ ...m, relatorios: m.relatorios.sort((a, b) => a.contractName.localeCompare(b.contractName, 'pt-BR')) }))
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

/** Valor → "R$ 1.500,00"; percentual → "12,5%"; número → "1.234,5". */
function formatarValor(valor: number, tipo: string): string {
  if (tipo === 'percent') return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  if (tipo === 'number') return valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const txt = valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return tipo === 'valor' ? `R$ ${txt}` : txt;
}

/** Soma da pergunta nos relatórios (percentual: média). null quando ninguém respondeu com número. */
function totalDaPergunta(p: Pergunta, relatorios: Relatorio[]): { valor: number; respostas: number } | null {
  let soma = 0;
  let n = 0;
  for (const r of relatorios) {
    const v = r.respostas[p.key]?.valor;
    if (typeof v === 'number') {
      soma += v;
      n += 1;
    }
  }
  if (n === 0) return null;
  return { valor: p.tipo === 'percent' ? soma / n : soma, respostas: n };
}

const Vazio = () => <span className="font-normal text-gray-400 dark:text-gray-500">—</span>;

function PainelTotais({
  titulo,
  competencia,
  subtitulo,
  perguntas,
  relatorios,
  destaque = false,
}: {
  titulo: string;
  /** Mês de competência dos totais (ex.: Novembro/2026). */
  competencia: string;
  subtitulo?: string;
  perguntas: Pergunta[];
  relatorios: Relatorio[];
  destaque?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        destaque
          ? 'border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/20'
          : 'border-gray-200 bg-gray-50/70 dark:border-gray-700 dark:bg-gray-800/40'
      }`}
    >
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Sigma className="h-5 w-5 shrink-0 self-center text-red-600 dark:text-red-400" aria-hidden />
        <h4 className="text-base font-semibold text-gray-900 dark:text-gray-100">{titulo}</h4>
        <span className="inline-flex items-center gap-1.5 self-center rounded-full border border-red-200 bg-white px-2.5 py-0.5 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
          Competência {competencia}
        </span>
        {subtitulo ? <span className="text-sm text-gray-500 dark:text-gray-400">{subtitulo}</span> : null}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {perguntas.map((p) => {
          const total = p.numerica ? totalDaPergunta(p, relatorios) : null;
          return (
            <div
              key={p.key}
              className="flex min-h-[92px] flex-col justify-between rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-900/60"
            >
              <p className="text-sm leading-snug text-gray-600 dark:text-gray-300">{p.titulo}</p>
              <p className="mt-2 text-xl font-bold tabular-nums text-gray-900 dark:text-gray-50">
                {total ? formatarValor(total.valor, p.tipo) : <Vazio />}
                {total && p.tipo === 'percent' ? (
                  <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">média</span>
                ) : null}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TabelaRespostas({
  relatorio,
  perguntas,
  mostrarContrato,
}: {
  relatorio: Relatorio;
  perguntas: Pergunta[];
  mostrarContrato: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
      {mostrarContrato ? (
        <div className="border-b border-gray-200 bg-gray-50 px-5 py-2.5 text-sm font-semibold uppercase tracking-wide text-gray-700 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-200">
          {relatorio.contractName}
          {relatorio.contractNumber ? (
            <span className="ml-2 font-normal normal-case text-gray-500 dark:text-gray-400">nº {relatorio.contractNumber}</span>
          ) : null}
        </div>
      ) : null}
      <table className="w-full text-base">
        <tbody>
          {perguntas.map((p, i) => {
            const r = relatorio.respostas[p.key];
            return (
              <tr
                key={p.key}
                className={i % 2 === 1 ? 'bg-gray-50/70 dark:bg-gray-800/30' : 'bg-transparent'}
              >
                <td className="px-5 py-3 text-gray-700 dark:text-gray-200">{p.titulo}</td>
                <td className="px-5 py-3 text-right align-top">
                  <span
                    className={`font-semibold text-gray-900 dark:text-gray-50 ${
                      typeof r?.valor === 'number' ? 'whitespace-nowrap text-lg tabular-nums' : ''
                    }`}
                  >
                    {typeof r?.valor === 'number' ? formatarValor(r.valor, p.tipo) : r?.resposta || <Vazio />}
                  </span>
                  {r?.complemento ? (
                    <span className="mt-0.5 block text-sm font-normal text-gray-500 dark:text-gray-400">{r.complemento}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="border-t border-gray-200 px-5 py-2.5 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
        Preenchido por <span className="font-medium text-gray-700 dark:text-gray-300">{relatorio.responsavel || '—'}</span>
      </div>
    </div>
  );
}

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
  const qtdRelatorios = (n: number) =>
    n === 0 ? 'sem relatório nesta competência' : `${n} ${n === 1 ? 'relatório' : 'relatórios'}`;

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
                    perguntas={perguntas}
                    relatorios={relatoriosDoMes}
                    destaque
                  />

                  <div className="space-y-2">
                    {grupos.map((cc) => (
                      <div key={cc.key} className="rounded-xl border border-gray-200 dark:border-gray-700">
                        <button
                          type="button"
                          onClick={() => alternar(cc.key)}
                          aria-expanded={abertos.has(cc.key)}
                          className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                        >
                          <ChevronRight
                            className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${abertos.has(cc.key) ? 'rotate-90' : ''}`}
                          />
                          <span className="truncate text-lg font-semibold uppercase text-gray-900 dark:text-gray-100">
                            {cc.label}
                          </span>
                          <span className="shrink-0 text-sm text-gray-500 dark:text-gray-400">
                            {cc.meses.length} {cc.meses.length === 1 ? 'mês' : 'meses'}
                            {cc.contratos.length > 1 ? ` · ${cc.contratos.length} contratos` : ''}
                          </span>
                        </button>
                        {abertos.has(cc.key) && (
                          <div className="space-y-3 border-t border-gray-200 py-4 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                            <div className="space-y-3 pr-4">
                              {cc.contratos.map((ct) => {
                                const doMes = ct.relatorios.filter((r) => r.monthKey === mesSelecionado);
                                return (
                                <PainelTotais
                                  key={ct.contractId}
                                  titulo={
                                    cc.contratos.length > 1
                                      ? `Total do contrato ${ct.contractName}${ct.contractNumber ? ` nº ${ct.contractNumber}` : ''}`
                                      : 'Total do contrato'
                                  }
                                  competencia={mesLabel}
                                  subtitulo={qtdRelatorios(doMes.length)}
                                  perguntas={perguntas}
                                  relatorios={doMes}
                                />
                                );
                              })}
                            </div>
                            {cc.meses.map((mes) => (
                              <div key={mes.key} className="rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
                                <button
                                  type="button"
                                  onClick={() => alternar(mes.key)}
                                  aria-expanded={abertos.has(mes.key)}
                                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                                >
                                  <ChevronRight
                                    className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${abertos.has(mes.key) ? 'rotate-90' : ''}`}
                                  />
                                  <span className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                                    Competência
                                  </span>
                                  <span className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">
                                    {mes.label}
                                  </span>
                                </button>
                                {abertos.has(mes.key) && (
                                  <div className="space-y-3 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                                    {mes.relatorios.map((r) => (
                                      <TabelaRespostas
                                        key={`${r.contractId}-${r.entryId}`}
                                        relatorio={r}
                                        perguntas={perguntas}
                                        mostrarContrato={cc.contratos.length > 1}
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
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
