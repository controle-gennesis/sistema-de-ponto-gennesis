'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Banknote, CalendarClock, CalendarDays, ChevronRight, Clock, Search } from 'lucide-react';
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
 * Controladoria → Previsão de Custo Boletos: boletos vencidos e a vencer do Controle de Boletos
 * (Suprimentos), agrupados por mês de vencimento. Somente leitura.
 */
const ROUTE = '/ponto/metricas/previsao-custo-boletos';

type Situacao = 'VENCIDO' | 'A_VENCER';
type Boleto = {
  id: string;
  numero: number;
  polo: string;
  fornecedor: string;
  centroCusto: string;
  gestor: string;
  oc: string;
  idMov: string;
  valor: number;
  nf: string;
  condicaoPagamento: string;
  vencimento: string | null;
  observacao: string;
  status: Situacao;
};

type Grupo = { key: string; titulo: string; tipo: 'vencidos' | 'mes' | 'sem'; boletos: Boleto[]; total: number };

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function dataBr(ymd: string | null): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

/** Dias entre duas datas AAAA-MM-DD (b − a). */
function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

function somar(boletos: Boleto[]): number {
  return Math.round(boletos.reduce((acc, b) => acc + b.valor, 0) * 100) / 100;
}

/** Vencidos primeiro; depois os meses de vencimento (mais antigo primeiro); por último sem vencimento. */
function agrupar(boletos: Boleto[]): Grupo[] {
  const vencidos: Boleto[] = [];
  const semVenc: Boleto[] = [];
  const porMes = new Map<string, Boleto[]>();
  for (const b of boletos) {
    if (b.status === 'VENCIDO') vencidos.push(b);
    else if (!b.vencimento) semVenc.push(b);
    else {
      const k = b.vencimento.slice(0, 7);
      const arr = porMes.get(k) ?? [];
      arr.push(b);
      porMes.set(k, arr);
    }
  }
  const out: Grupo[] = [];
  if (vencidos.length) out.push({ key: 'vencidos', titulo: 'Vencidos', tipo: 'vencidos', boletos: vencidos, total: somar(vencidos) });
  for (const [k, arr] of [...porMes.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [y, m] = k.split('-').map(Number);
    out.push({ key: `mes:${k}`, titulo: `${MESES[m - 1]}/${y}`, tipo: 'mes', boletos: arr, total: somar(arr) });
  }
  if (semVenc.length) out.push({ key: 'sem', titulo: 'Sem vencimento', tipo: 'sem', boletos: semVenc, total: somar(semVenc) });
  return out;
}

function SubtotaisCentroCusto({ boletos }: { boletos: Boleto[] }) {
  const linhas = useMemo(() => {
    const m = new Map<string, Boleto[]>();
    for (const b of boletos) {
      const k = b.centroCusto || 'Sem centro de custo';
      const arr = m.get(k) ?? [];
      arr.push(b);
      m.set(k, arr);
    }
    return [...m.entries()]
      .map(([cc, arr]) => ({ cc, qtd: arr.length, total: somar(arr) }))
      .sort((a, b) => b.total - a.total);
  }, [boletos]);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {linhas.map((l) => (
        <div
          key={l.cc}
          className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 dark:border-gray-700 dark:bg-gray-900/60"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium uppercase text-gray-700 dark:text-gray-200" title={l.cc}>
              {l.cc}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {l.qtd} {l.qtd === 1 ? 'boleto' : 'boletos'}
            </p>
          </div>
          <span className="shrink-0 text-base font-bold tabular-nums text-gray-900 dark:text-gray-50">{brl(l.total)}</span>
        </div>
      ))}
    </div>
  );
}

function TabelaBoletos({ boletos, hoje }: { boletos: Boleto[]; hoje: string }) {
  const th = 'px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';
  const td = 'px-4 py-3 text-sm text-gray-700 dark:text-gray-200';
  return (
    <div className="overflow-x-auto rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
      <table className="w-full min-w-[960px]">
        <thead className="bg-gray-50 dark:bg-gray-800/60">
          <tr>
            <th className={th}>Vencimento</th>
            <th className={th}>Fornecedor</th>
            <th className={th}>Centro de custo</th>
            <th className={th}>OC</th>
            <th className={th}>NF</th>
            <th className={th}>Condição</th>
            <th className={`${th} text-right`}>Valor</th>
          </tr>
        </thead>
        <tbody>
          {boletos.map((b, i) => {
            const dias = b.vencimento ? diasEntre(hoje, b.vencimento) : null;
            const prazo =
              dias === null
                ? null
                : dias < 0
                  ? { txt: `venceu há ${-dias} ${dias === -1 ? 'dia' : 'dias'}`, cls: 'text-red-600 dark:text-red-400' }
                  : dias === 0
                    ? { txt: 'vence hoje', cls: 'text-amber-600 dark:text-amber-400' }
                    : {
                        txt: `em ${dias} ${dias === 1 ? 'dia' : 'dias'}`,
                        cls: dias <= 7 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400',
                      };
            return (
              <tr key={b.id} className={i % 2 === 1 ? 'bg-gray-50/70 dark:bg-gray-800/30' : ''}>
                <td className={`${td} whitespace-nowrap`}>
                  <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-50">{dataBr(b.vencimento)}</span>
                  {prazo ? <span className={`block text-xs ${prazo.cls}`}>{prazo.txt}</span> : null}
                </td>
                <td className={td}>
                  <span className="font-medium text-gray-900 dark:text-gray-100">{b.fornecedor || '—'}</span>
                  {b.polo ? <span className="block text-xs text-gray-500 dark:text-gray-400">{b.polo}</span> : null}
                </td>
                <td className={td}>
                  <span className="uppercase">{b.centroCusto || '—'}</span>
                  {b.gestor ? <span className="block text-xs text-gray-500 dark:text-gray-400">Gestor: {b.gestor}</span> : null}
                </td>
                <td className={`${td} whitespace-nowrap tabular-nums`}>{b.oc || '—'}</td>
                <td className={`${td} whitespace-nowrap tabular-nums`}>{b.nf || '—'}</td>
                <td className={td}>{b.condicaoPagamento || '—'}</td>
                <td className={`${td} whitespace-nowrap text-right text-base font-bold tabular-nums text-gray-900 dark:text-gray-50`}>
                  {brl(b.valor)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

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
              Previsão de Custo Boletos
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
                <div className="space-y-2">
                  {grupos.map((g) => {
                    const aberto = abertos.has(g.key);
                    const vencido = g.tipo === 'vencidos';
                    return (
                      <div
                        key={g.key}
                        className={`rounded-xl border ${
                          vencido ? 'border-red-200 dark:border-red-900/50' : 'border-gray-200 dark:border-gray-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => alternar(g.key)}
                          aria-expanded={aberto}
                          className={`flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left ${
                            vencido
                              ? 'bg-red-50/60 hover:bg-red-50 dark:bg-red-950/20 dark:hover:bg-red-950/30'
                              : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'
                          }`}
                        >
                          <ChevronRight
                            className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${aberto ? 'rotate-90' : ''}`}
                          />
                          {g.tipo === 'mes' ? (
                            <span className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Vencimento
                            </span>
                          ) : null}
                          <span
                            className={`truncate text-lg font-semibold ${
                              vencido ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-100'
                            }`}
                          >
                            {g.titulo}
                          </span>
                          <span className="shrink-0 text-sm text-gray-500 dark:text-gray-400">{qtd(g.boletos.length)}</span>
                          <span
                            className={`ml-auto shrink-0 text-lg font-bold tabular-nums ${
                              vencido ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-50'
                            }`}
                          >
                            {brl(g.total)}
                          </span>
                        </button>
                        {aberto && (
                          <div className="space-y-4 border-t border-gray-200 py-4 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                            <div className="pr-4">
                              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                                Por centro de custo
                              </p>
                              <SubtotaisCentroCusto boletos={g.boletos} />
                            </div>
                            <TabelaBoletos boletos={g.boletos} hoje={hoje} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
