'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ChevronDown, ExternalLink, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { Card, CardContent } from '@/components/ui/Card';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { LicitacaoDocumentosPanel, type DocumentoLicitacao } from './LicitacaoDocumentosPanel';

type Processo = {
  id: string;
  titulo: string;
  tituloExibicao?: string | null;
  orgao: string | null;
  objeto: string | null;
  estado?: string | null;
  arquivada?: boolean;
  analiseEtapa?: string | null;
  documentos?: DocumentoLicitacao[];
  analiseJson?: {
    emArquivo?: boolean;
    linkPastaDrive?: string | null;
    analiseClaude?: {
      nome?: string | null;
      url?: string | null;
      enviadoEm?: string | null;
      enviadoPorNome?: string | null;
      recomendacao?: string | null;
      linkClaude?: string | null;
      analise?: string | null;
    } | null;
  } | null;
};

function apiMessage(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

/** Fase entre a Análise Claude e a Análise Preliminar. */
export function LicitacaoRevisaoTecnicaPanel() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [abertoId, setAbertoId] = useState<string | null>(null);

  const { data: processos = [], isLoading, isError } = useQuery({
    queryKey: ['licitacoes', 'revisao-tecnica'],
    queryFn: async () => {
      const res = await api.get('/licitacoes', { params: { arquivada: 'false', analiseEtapa: 'revisao_tecnica' } });
      return (res.data?.data ?? []) as Processo[];
    },
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    return processos
      .filter((p) => p.analiseEtapa === 'revisao_tecnica' && !p.arquivada && p.analiseJson?.emArquivo !== true)
      .filter(
        (p) => !term || [p.orgao, p.objeto, p.tituloExibicao, p.titulo].some((v) => v?.toLowerCase().includes(term)),
      );
  }, [processos, search]);

  const mover = useMutation({
    mutationFn: async ({ id, etapa }: { id: string; etapa: 'preliminar' | 'claude' }) => {
      await api.patch(`/licitacoes/${id}/analise-etapa`, { etapa });
      return etapa;
    },
    onSuccess: (etapa) => {
      toast.success(etapa === 'preliminar' ? 'Enviada para a aba Análise Preliminar.' : 'Voltou para a Análise Claude.');
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err) => toast.error(apiMessage(err, 'Não foi possível mover o processo.')),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">{list.length} processo(s) em revisão técnica</p>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar órgão ou objeto"
            className="h-10 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
          />
        </div>
      </div>

      {isLoading ? (
        <p className="py-14 text-center text-sm text-gray-500">Carregando...</p>
      ) : isError ? (
        <p className="py-14 text-center text-sm text-red-600">Não foi possível carregar os processos.</p>
      ) : list.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-14 text-center text-sm text-gray-500">
            {search.trim() ? 'Nenhum resultado.' : 'Nenhum processo em revisão técnica. Eles chegam aqui vindos da Análise Claude.'}
          </CardContent>
        </Card>
      ) : (
        list.map((p) => {
          const analise = p.analiseJson?.analiseClaude;
          const pdfUrl = resolveApiMediaUrl(analise?.url ?? null);
          const aberto = abertoId === p.id;
          const movendo = mover.isPending && mover.variables?.id === p.id;
          return (
            <section key={p.id} className="space-y-3">
              <Card padding="none" className="shadow-sm">
                <CardContent className="px-5 py-4">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={aberto}
                    onClick={() => setAbertoId(aberto ? null : p.id)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      setAbertoId(aberto ? null : p.id);
                    }}
                    className="cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <ChevronDown
                        className={clsx('h-4 w-4 shrink-0 text-gray-400 transition-transform', !aberto && '-rotate-90')}
                        aria-hidden
                      />
                      <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                        {p.tituloExibicao || p.orgao || p.titulo}
                      </h3>
                      {analise?.recomendacao ? (
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                          Claude: {analise.recomendacao}
                        </span>
                      ) : null}
                    </div>
                    {p.objeto ? <p className="mt-1 line-clamp-2 text-sm text-gray-500">{p.objeto}</p> : null}
                  </div>
                </CardContent>
              </Card>

              {aberto ? (
                <>
                  <LicitacaoDocumentosPanel
                    licitacaoId={p.id}
                    documentos={p.documentos ?? []}
                    pdfClaude={analise}
                  />

                  {analise?.linkClaude || analise?.analise ? (
                    <Card padding="none" className="shadow-sm">
                      <CardContent className="space-y-2 px-5 py-4 text-sm">
                        {analise?.linkClaude ? (
                          <a
                            href={analise.linkClaude}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-medium text-red-600 hover:underline"
                          >
                            Abrir conversa na Claude <ExternalLink className="h-4 w-4" />
                          </a>
                        ) : null}
                        {analise?.analise ? (
                          <p className="whitespace-pre-wrap leading-relaxed text-gray-700 dark:text-gray-200">
                            {analise.analise}
                          </p>
                        ) : null}
                        {pdfUrl ? (
                          <a
                            href={pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-sm font-medium text-gray-600 hover:text-red-600 dark:text-gray-300"
                          >
                            Ver PDF da análise
                          </a>
                        ) : null}
                      </CardContent>
                    </Card>
                  ) : null}

                  <Card padding="none" className="shadow-sm">
                    <CardContent className="flex flex-wrap items-center gap-2 px-5 py-4">
                      <button
                        type="button"
                        disabled={movendo}
                        onClick={() => {
                          if (window.confirm('Passar para a Análise Preliminar?')) {
                            mover.mutate({ id: p.id, etapa: 'preliminar' });
                          }
                        }}
                        className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                      >
                        Passar para Preliminar <ArrowRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={movendo}
                        onClick={() => {
                          if (window.confirm('Voltar para a Análise Claude?')) {
                            mover.mutate({ id: p.id, etapa: 'claude' });
                          }
                        }}
                        className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                      >
                        <ArrowLeft className="h-4 w-4" /> Voltar para Análise Claude
                      </button>
                    </CardContent>
                  </Card>
                </>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}
