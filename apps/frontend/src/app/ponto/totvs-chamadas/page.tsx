'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import api from '@/lib/api';

const ROTULO_ORIGEM: Record<string, string> = {
  fornecedores: 'Cópia de fornecedores',
  materiais: 'Cópia de materiais e serviços',
  condicoes_pagamento: 'Cópia de condições de pagamento',
  locais_estoque: 'Cópia de locais de estoque',
  previa_folha: 'Folha de Pagamento',
  agenda_pagamentos: 'Agenda de Pagamentos (contas a pagar)',
  total_pago_contrato: 'Contrato: total pago',
  gastos_operacionais: 'Gastos operacionais',
  extrato_caixa: 'Extrato de caixa',
  ocs_boleto_pix: 'OCs com boleto/PIX',
  produtos_ativos: 'Produtos ativos (consulta direta)',
  envio_oc: 'Envio de OC ao TOTVS',
  outra: 'Outras',
};

const ROTULO_DETALHE: Record<string, string> = {
  cron: 'automática',
  boot: 'ao ligar o servidor',
  manual: 'botão Atualizar',
};

/** "Hoje" é o dia do calendário (00:00 até agora); "Últimas 24 h" volta 24 horas a partir de agora. */
const PERIODOS = [
  { id: 'hoje', rotulo: 'Hoje' },
  { id: '24h', rotulo: 'Últimas 24 h' },
  { id: '7', rotulo: '7 dias' },
  { id: '30', rotulo: '30 dias' },
  { id: '90', rotulo: '90 dias' },
];

function paramsDoPeriodo(id: string): { days?: number; hoje?: number } {
  if (id === 'hoje') return { hoje: 1 };
  if (id === '24h') return { days: 1 };
  return { days: Number(id) };
}

type Resumo = {
  dias: number;
  total: number;
  comErro: number;
  segundosTotais: number;
  porOrigem: Array<{ origem: string; total: number; mediaMs: number; maxMs: number }>;
  porDia: Array<{ dia: string; origem: string; total: number }>;
};

type Registro = {
  id: string;
  createdAt: string;
  origem: string;
  detalhe?: string | null;
  userId?: string | null;
  userName?: string | null;
  metodo: string;
  path: string;
  status?: number | null;
  ok: boolean;
  durationMs: number;
  linhas?: number | null;
  erro?: string | null;
};

const fmtInt = (n: number) => n.toLocaleString('pt-BR');
const fmtSeg = (ms: number) =>
  `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;

export default function TotvsChamadasPage() {
  const router = useRouter();
  const [periodo, setPeriodo] = useState('30');

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const resumoQuery = useQuery({
    queryKey: ['totvs-request-logs', 'summary', periodo],
    queryFn: async () => {
      const res = await api.get('/totvs-chamadas/summary', { params: paramsDoPeriodo(periodo) });
      return res.data?.data as Resumo;
    },
    retry: false,
  });

  const registrosQuery = useQuery({
    queryKey: ['totvs-request-logs', 'list'],
    queryFn: async () => {
      const res = await api.get('/totvs-chamadas', { params: { limit: 100 } });
      return (res.data?.data ?? []) as Registro[];
    },
    retry: false,
  });

  const resumo = resumoQuery.data;
  const semPermissao = (resumoQuery.error as { response?: { status?: number } } | null)?.response?.status === 403;

  const porDia = useMemo(() => {
    const mapa = new Map<string, { total: number; porOrigem: Record<string, number> }>();
    for (const l of resumo?.porDia ?? []) {
      const atual = mapa.get(l.dia) ?? { total: 0, porOrigem: {} };
      atual.total += l.total;
      atual.porOrigem[l.origem] = (atual.porOrigem[l.origem] ?? 0) + l.total;
      mapa.set(l.dia, atual);
    }
    return Array.from(mapa.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [resumo]);

  const hoje = porDia[0]?.[0] === new Date().toLocaleDateString('sv-SE') ? porDia[0]![1].total : 0;

  const cartao = (rotulo: string, valor: string, classe = 'text-gray-900 dark:text-gray-100') => (
    <Card>
      <CardContent className="p-5 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{rotulo}</p>
        <p className={`mt-1 text-3xl font-bold tabular-nums ${classe}`}>{valor}</p>
      </CardContent>
    </Card>
  );

  return (
    <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
      <PageStack>
        <ListPageHeader
          title="Chamadas ao TOTVS"
          description="Registro das requisições do Conecta ao TOTVS RM."
        />

        {semPermissao ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-gray-700 dark:text-gray-300">
              Somente administradores podem ver este registro.
            </CardContent>
          </Card>
        ) : resumoQuery.isLoading ? (
          <Loading message="Carregando registro de chamadas..." />
        ) : resumoQuery.error ? (
          <Card>
            <CardContent className="p-6 text-center text-sm text-red-600">
              Não foi possível carregar o registro de chamadas.
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {PERIODOS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodo(p.id)}
                  className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                    periodo === p.id
                      ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                  }`}
                >
                  {p.rotulo}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 sm:gap-6">
              {cartao('Chamadas no período', fmtInt(resumo?.total ?? 0))}
              {cartao('Hoje', fmtInt(hoje))}
              {cartao('Com erro', fmtInt(resumo?.comErro ?? 0), 'text-red-600')}
              {cartao(
                'Tempo no RM',
                `${((resumo?.segundosTotais ?? 0) / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min`,
              )}
            </div>

            <Card className="w-full">
              <CardHeader className="border-b-0 pb-1">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Por origem</h2>
              </CardHeader>
              <CardContent>
                {(resumo?.porOrigem ?? []).length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Nenhuma chamada registrada no período. O registro começa a valer a partir desta versão.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                          <th className="py-2 pr-4">Origem</th>
                          <th className="py-2 pr-4 text-right">Chamadas</th>
                          <th className="py-2 pr-4 text-right">Tempo médio</th>
                          <th className="py-2 text-right">Mais demorada</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(resumo?.porOrigem ?? []).map((o) => (
                          <tr key={o.origem} className="border-b border-gray-100 last:border-0 dark:border-gray-700">
                            <td className="py-2 pr-4 text-gray-800 dark:text-gray-200">
                              {ROTULO_ORIGEM[o.origem] ?? o.origem}
                            </td>
                            <td className="py-2 pr-4 text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                              {fmtInt(o.total)}
                            </td>
                            <td className="py-2 pr-4 text-right tabular-nums text-gray-600 dark:text-gray-400">
                              {fmtSeg(o.mediaMs)}
                            </td>
                            <td className="py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">
                              {fmtSeg(o.maxMs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="w-full">
              <CardHeader className="border-b-0 pb-1">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Por dia</h2>
              </CardHeader>
              <CardContent>
                {porDia.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma chamada registrada no período.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                          <th className="py-2 pr-4">Dia</th>
                          <th className="py-2 pr-4 text-right">Total</th>
                          <th className="py-2">Detalhe por origem</th>
                        </tr>
                      </thead>
                      <tbody>
                        {porDia.map(([dia, info]) => (
                          <tr key={dia} className="border-b border-gray-100 last:border-0 dark:border-gray-700">
                            <td className="py-2 pr-4 tabular-nums text-gray-800 dark:text-gray-200">
                              {dia.split('-').reverse().join('/')}
                            </td>
                            <td className="py-2 pr-4 text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                              {fmtInt(info.total)}
                            </td>
                            <td className="py-2 text-gray-600 dark:text-gray-400">
                              {Object.entries(info.porOrigem)
                                .sort((a, b) => b[1] - a[1])
                                .map(([o, n]) => `${ROTULO_ORIGEM[o] ?? o}: ${fmtInt(n)}`)
                                .join(' · ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="w-full">
              <CardHeader className="border-b-0 pb-1">
                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Últimas 100 chamadas</h2>
              </CardHeader>
              <CardContent>
                {registrosQuery.isLoading ? (
                  <Loading message="Carregando..." />
                ) : (registrosQuery.data ?? []).length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma chamada registrada ainda.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                          <th className="py-2 pr-4">Data e hora</th>
                          <th className="py-2 pr-4">Origem</th>
                          <th className="py-2 pr-4">Usuário</th>
                          <th className="py-2 pr-4">Caminho</th>
                          <th className="py-2 pr-4 text-right">Linhas</th>
                          <th className="py-2 pr-4 text-right">Status</th>
                          <th className="py-2 text-right">Tempo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(registrosQuery.data ?? []).map((r) => (
                          <tr key={r.id} className="border-b border-gray-100 last:border-0 dark:border-gray-700">
                            <td className="whitespace-nowrap py-2 pr-4 tabular-nums text-gray-800 dark:text-gray-200">
                              {new Date(r.createdAt).toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2 pr-4 text-gray-800 dark:text-gray-200">
                              {ROTULO_ORIGEM[r.origem] ?? r.origem}
                              {r.detalhe ? (
                                <span className="block text-xs text-gray-500 dark:text-gray-400">
                                  {ROTULO_DETALHE[r.detalhe] ?? r.detalhe}
                                </span>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap py-2 pr-4 text-gray-800 dark:text-gray-200">
                              {r.userName ? (
                                r.userName
                              ) : r.userId ? (
                                <span className="text-gray-500 dark:text-gray-400">Usuário removido</span>
                              ) : (
                                <span className="text-gray-500 dark:text-gray-400">Sistema (automático)</span>
                              )}
                            </td>
                            <td
                              className="max-w-[22rem] truncate py-2 pr-4 text-gray-600 dark:text-gray-400"
                              title={r.path}
                            >
                              {r.metodo} {r.path}
                            </td>
                            <td className="py-2 pr-4 text-right tabular-nums text-gray-600 dark:text-gray-400">
                              {r.linhas != null ? fmtInt(r.linhas) : '—'}
                            </td>
                            <td
                              className={`py-2 pr-4 text-right font-semibold tabular-nums ${
                                r.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'
                              }`}
                              title={r.erro ?? undefined}
                            >
                              {r.status ?? (r.ok ? 'OK' : 'Erro')}
                            </td>
                            <td className="whitespace-nowrap py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">
                              {fmtSeg(r.durationMs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </PageStack>
    </MainLayout>
  );
}
