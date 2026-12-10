'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, Download, Info, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Card } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { Modal } from '@/components/ui/Modal';
import { FORM_FIELD_INPUT_CLS } from '@/lib/formFieldUi';
import api from '@/lib/api';

type Usuario = { id: string; nome: string; setor: string };
type Pagina = {
  grupo: string;
  nome: string;
  href: string;
  observacao: string | null;
  /** [posição em `usuarios`, motivo, dá para remover] */
  acessos: [number, string, Remocao][];
};
type Contrato = {
  id: string;
  nome: string;
  centroCusto: string;
  acessos: { usuario: number; marcas: string[]; admin: boolean; semPagina: boolean }[];
};
type Relatorio = {
  usuarios: Usuario[];
  paginas: Pagina[];
  controle: Pagina[];
  contratos: Contrato[];
  /** Colunas da aba Contratos, na ordem da tela de permissão. */
  colunasContrato: string[];
};

type Aba = 'acesso' | 'contratos' | 'controle';
/** 'sim': tem botão Remover. 'padrao': todo colaborador tem. null: vem de outro lugar. */
type Remocao = 'sim' | 'padrao' | null;
type Efeito = { pessoa: string; pagina: string; continua: string | null; tambemPerde: string[] };

/** Mesmas abas da tela de permissão. */
const ABAS: { id: Aba; nome: string; busca: string }[] = [
  { id: 'acesso', nome: 'Acesso', busca: 'Buscar página' },
  { id: 'contratos', nome: 'Contratos', busca: 'Buscar contrato' },
  { id: 'controle', nome: 'Controle', busca: 'Buscar ação' },
];

type Linha = {
  id: string;
  nome: string;
  setor: string;
  marcas: string[];
  admin: boolean;
  aviso: string;
  remover?: Remocao;
};
type Item = {
  chave: string;
  grupo: string;
  nome: string;
  detalhe: string;
  observacao: string | null;
  linhas: Linha[];
};

const normalizar = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const SEM_PAGINA = 'Sem a página Contratos: não abre a ficha';

function montarItens(data: Relatorio, aba: Aba): Item[] {
  if (aba === 'contratos') {
    return data.contratos.map((c) => ({
      chave: c.id,
      grupo: '',
      nome: c.nome,
      detalhe: c.centroCusto,
      observacao:
        'Liberado: a pessoa atua no contrato. Gestor: aprova requisições e OCs. De Resumo a Empreit. são abas dentro do contrato e só valem com o Liberado. Administrador tem tudo.',
      linhas: c.acessos.map((a) => ({
        ...data.usuarios[a.usuario],
        marcas: a.marcas,
        admin: a.admin,
        aviso: a.semPagina ? SEM_PAGINA : '',
      })),
    }));
  }
  return (aba === 'acesso' ? data.paginas : data.controle).map((p) => ({
    chave: p.href,
    grupo: p.grupo,
    nome: p.nome,
    detalhe: p.grupo,
    observacao: p.observacao,
    linhas: p.acessos.map(([indice, motivo, remover]) => ({
      ...data.usuarios[indice],
      remover,
      marcas: [motivo],
      admin: false,
      aviso: '',
    })),
  }));
}

export default function AcessosPorPaginaPage() {
  const router = useRouter();
  const [aba, setAba] = useState<Aba>('acesso');
  const [buscaItem, setBuscaItem] = useState('');
  const [buscaPessoa, setBuscaPessoa] = useState('');
  const [selecionado, setSelecionado] = useState('');

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const { data, isLoading, isError } = useQuery({
    queryKey: ['acessos-por-pagina'],
    queryFn: async () => (await api.get<{ data: Relatorio }>('/permissions/page-access')).data.data,
    refetchOnMount: 'always',
  });

  const configAba = ABAS.find((a) => a.id === aba)!;
  const itens = useMemo(() => (data ? montarItens(data, aba) : []), [data, aba]);

  const grupos = useMemo(() => {
    const termo = normalizar(buscaItem.trim());
    const mapa = new Map<string, Item[]>();
    for (const item of itens) {
      if (termo && !normalizar(`${item.nome} ${item.grupo} ${item.detalhe}`).includes(termo)) continue;
      mapa.set(item.grupo, [...(mapa.get(item.grupo) ?? []), item]);
    }
    return [...mapa.entries()];
  }, [itens, buscaItem]);

  const item = itens.find((i) => i.chave === selecionado) ?? itens[0];
  const colunas = aba === 'contratos' ? (data?.colunasContrato ?? []) : [];

  const pessoas = useMemo(() => {
    const termo = normalizar(buscaPessoa.trim());
    return (item?.linhas ?? []).filter(
      (l) => !termo || normalizar(`${l.nome} ${l.setor} ${l.marcas.join(' ')}`).includes(termo)
    );
  }, [item, buscaPessoa]);

  const queryClient = useQueryClient();
  /** Remoção aguardando confirmação. */
  const [remocao, setRemocao] = useState<{ userId: string; href: string; efeito: Efeito } | null>(null);
  const [ocupado, setOcupado] = useState('');

  const chamarRemocao = async (userId: string, href: string, simular: boolean) =>
    (await api.post<{ data: Efeito }>('/permissions/page-access/remove', { userId, href, simular })).data.data;

  const mensagemDeErro = (err: unknown) =>
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
    'Não foi possível remover o acesso.';

  const pedirRemocao = async (userId: string, href: string) => {
    setOcupado(userId);
    try {
      setRemocao({ userId, href, efeito: await chamarRemocao(userId, href, true) });
    } catch (err) {
      toast.error(mensagemDeErro(err));
      void queryClient.invalidateQueries({ queryKey: ['acessos-por-pagina'] });
    } finally {
      setOcupado('');
    }
  };

  const confirmarRemocao = async () => {
    if (!remocao || ocupado) return;
    setOcupado(remocao.userId);
    try {
      await chamarRemocao(remocao.userId, remocao.href, false);
      toast.success('Permissão removida.');
      setRemocao(null);
      await queryClient.invalidateQueries({ queryKey: ['acessos-por-pagina'] });
    } catch (err) {
      toast.error(mensagemDeErro(err));
    } finally {
      setOcupado('');
    }
  };

  const trocarAba = (nova: Aba) => {
    setAba(nova);
    setSelecionado('');
    setBuscaItem('');
    setBuscaPessoa('');
  };

  const exportar = (lista: Item[], arquivo: string) => {
    const titulo = aba === 'contratos' ? 'Contrato' : aba === 'controle' ? 'Ação' : 'Página';
    // Na aba Contratos, uma coluna Sim/Não para cada caixinha.
    const linhas = lista.flatMap((i) =>
      i.linhas.map((l) => [
        i.detalhe,
        i.nome,
        l.nome,
        l.setor,
        ...(aba === 'contratos'
          ? [
              ...colunas.map((c) => (l.marcas.includes(c) ? 'Sim' : 'Não')),
              l.admin ? 'Administrador' : l.aviso,
            ]
          : [l.marcas.join(', ')]),
      ])
    );
    const planilha = XLSX.utils.aoa_to_sheet([
      [
        aba === 'contratos' ? 'Centro de custo' : 'Grupo',
        titulo,
        'Nome',
        'Setor',
        ...(aba === 'contratos' ? [...colunas, 'Observação'] : ['Como tem acesso']),
      ],
      ...linhas,
    ]);
    planilha['!cols'] = [
      { wch: 30 },
      { wch: 44 },
      { wch: 40 },
      { wch: 30 },
      ...(aba === 'contratos' ? [...colunas.map(() => ({ wch: 13 })), { wch: 48 }] : [{ wch: 80 }]),
    ];
    const livro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livro, planilha, configAba.nome);
    XLSX.writeFile(livro, `${arquivo}.xlsx`);
  };

  const botaoCls =
    'inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800';

  return (
    <ProtectedRoute route="/ponto/acessos-por-pagina">
      <MainLayout userRole={user.role || 'EMPLOYEE'} userName={user.name} onLogout={handleLogout}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-100 sm:text-3xl">
                Acessos por página
              </h1>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Quem tem acesso ao quê, nas mesmas abas da tela de permissão.
              </p>
            </div>
            <button
              type="button"
              className={botaoCls}
              disabled={itens.length === 0}
              onClick={() => exportar(itens, `acessos-${aba}-completo`)}
            >
              <Download className="h-4 w-4" />
              Exportar aba inteira
            </button>
          </div>

          <div role="tablist" className="flex gap-6 border-b border-gray-200 dark:border-gray-800">
            {ABAS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                aria-selected={aba === a.id}
                onClick={() => trocarAba(a.id)}
                className={`-mb-px border-b-2 px-1 pb-2 text-sm font-semibold ${
                  aba === a.id
                    ? 'border-red-600 text-red-600 dark:text-red-400'
                    : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
                }`}
              >
                {a.nome}
              </button>
            ))}
          </div>

          {isLoading ? (
            <Loading />
          ) : isError || !data ? (
            <p className="text-sm text-red-600">Não foi possível carregar os acessos.</p>
          ) : !item ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Nada cadastrado nesta aba.</p>
          ) : (
            <div
              className={`grid gap-4 ${
                aba === 'contratos' ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : 'lg:grid-cols-[320px_minmax(0,1fr)]'
              }`}
            >
              <Card className="flex max-h-[70vh] flex-col overflow-hidden">
                <div className="border-b border-gray-100 p-3 dark:border-gray-800">
                  <input
                    type="search"
                    value={buscaItem}
                    onChange={(e) => setBuscaItem(e.target.value)}
                    placeholder={configAba.busca}
                    aria-label={configAba.busca}
                    className={FORM_FIELD_INPUT_CLS}
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-2">
                  {grupos.length === 0 ? (
                    <p className="px-2 py-4 text-sm text-gray-500 dark:text-gray-400">Nada encontrado.</p>
                  ) : null}
                  {grupos.map(([grupo, lista]) => (
                    <div key={grupo || 'lista'} className="mb-3">
                      {grupo ? (
                        <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">{grupo}</p>
                      ) : null}
                      {lista.map((i) => (
                        <button
                          key={i.chave}
                          type="button"
                          title={i.nome}
                          onClick={() => {
                            setSelecionado(i.chave);
                            setBuscaPessoa('');
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${
                            i.chave === item.chave
                              ? 'bg-red-50 font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300'
                              : 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800'
                          }`}
                        >
                          <span className="min-w-0 truncate">{i.nome}</span>
                          <span className="shrink-0 text-xs tabular-nums text-gray-400">{i.linhas.length}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="flex max-h-[70vh] flex-col overflow-hidden">
                <div className="space-y-3 border-b border-gray-100 p-4 dark:border-gray-800">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{item.nome}</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {item.detalhe ? `${item.detalhe} · ` : ''}
                      {item.linhas.length} {item.linhas.length === 1 ? 'usuário' : 'usuários'}
                    </p>
                  </div>
                  {item.observacao ? (
                    <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {item.observacao}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        type="search"
                        value={buscaPessoa}
                        onChange={(e) => setBuscaPessoa(e.target.value)}
                        placeholder="Buscar pessoa, setor ou acesso"
                        aria-label="Buscar pessoa"
                        className={`${FORM_FIELD_INPUT_CLS} pl-9`}
                      />
                    </div>
                    <button
                      type="button"
                      className={botaoCls}
                      disabled={item.linhas.length === 0}
                      onClick={() =>
                        exportar([item], `acessos-${normalizar(item.nome).replace(/[^a-z0-9]+/g, '-')}`)
                      }
                    >
                      <Download className="h-4 w-4" />
                      Exportar Excel
                    </button>
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900 dark:text-gray-400">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Nome</th>
                        {aba === 'contratos' ? (
                          colunas.map((c) => (
                            <th key={c} className="whitespace-nowrap px-2 py-2 text-center font-semibold">
                              {c}
                            </th>
                          ))
                        ) : (
                          <>
                            <th className="px-4 py-2 font-semibold">Setor</th>
                            <th className="px-4 py-2 font-semibold">Como tem acesso</th>
                            <th className="px-4 py-2 text-right font-semibold">Ação</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {pessoas.map((l) => (
                        <tr key={l.id} className="text-gray-700 dark:text-gray-200">
                          {aba === 'contratos' ? (
                            <>
                              <td className="min-w-[220px] px-4 py-2">
                                <p className="font-medium">{l.nome}</p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                  {[l.setor, l.admin ? 'Administrador' : ''].filter(Boolean).join(' · ') || '—'}
                                </p>
                                {l.aviso ? (
                                  <p className="text-xs text-amber-700 dark:text-amber-300">{l.aviso}</p>
                                ) : null}
                              </td>
                              {colunas.map((c) => (
                                <td key={c} className="px-2 py-2 text-center">
                                  {l.marcas.includes(c) ? (
                                    <Check
                                      className="mx-auto h-4 w-4 text-green-600 dark:text-green-400"
                                      aria-label="Sim"
                                    />
                                  ) : (
                                    <span className="text-gray-300 dark:text-gray-600" aria-label="Não">
                                      —
                                    </span>
                                  )}
                                </td>
                              ))}
                            </>
                          ) : (
                            <>
                              <td className="px-4 py-2 font-medium">{l.nome}</td>
                              <td className="px-4 py-2">{l.setor || '—'}</td>
                              <td className="px-4 py-2">{l.marcas.join(', ')}</td>
                              <td className="whitespace-nowrap px-4 py-2 text-right">
                                {l.remover === 'sim' ? (
                                  <button
                                    type="button"
                                    disabled={Boolean(ocupado)}
                                    onClick={() => void pedirRemocao(l.id, item.chave)}
                                    className="rounded-md px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                                  >
                                    {ocupado === l.id ? 'Aguarde…' : 'Remover'}
                                  </button>
                                ) : l.remover === 'padrao' ? (
                                  <span
                                    className="text-xs text-gray-400"
                                    title="Todo colaborador recebe esta permissão; se for tirada, ela volta sozinha."
                                  >
                                    Padrão de todos
                                  </span>
                                ) : (
                                  <span
                                    className="text-xs text-gray-300 dark:text-gray-600"
                                    title="Este acesso não vem de uma permissão que possa ser tirada aqui."
                                  >
                                    —
                                  </span>
                                )}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                      {pessoas.length === 0 ? (
                        <tr>
                          <td colSpan={aba === 'contratos' ? colunas.length + 1 : 4} className="px-4 py-6 text-center text-gray-500 dark:text-gray-400">
                            Nenhum usuário encontrado.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}
        </div>
        <Modal
          isOpen={Boolean(remocao)}
          onClose={() => {
            if (!ocupado) setRemocao(null);
          }}
          title="Remover permissão"
          size="md"
        >
          {remocao ? (
            <div className="space-y-4 text-sm text-gray-700 dark:text-gray-200">
              <p>
                Tirar de <strong>{remocao.efeito.pessoa}</strong> a permissão de{' '}
                <strong>{remocao.efeito.pagina}</strong>?
              </p>
              <p className="text-gray-500 dark:text-gray-400">
                Saem também Criar, Editar, Excluir e os contratos ou centros de custo escolhidos nela, quando
                houver.
              </p>
              {remocao.efeito.continua ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Atenção: a pessoa vai continuar com acesso ({remocao.efeito.continua}).
                </p>
              ) : null}
              {remocao.efeito.tambemPerde.length ? (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <p className="font-semibold">Ela também vai perder:</p>
                  <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5">
                    {remocao.efeito.tambemPerde.map((nome) => (
                      <li key={nome}>{nome}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="flex justify-end gap-2">
                <button type="button" className={botaoCls} disabled={Boolean(ocupado)} onClick={() => setRemocao(null)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={Boolean(ocupado)}
                  onClick={() => void confirmarRemocao()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {ocupado ? 'Removendo…' : 'Remover'}
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
