'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';

export type ItemCaixaEntrada = {
  id: string;
  nome: string;
  fileName: string;
  tamanho: number;
  origem: string | null;
  createdAt: string;
  situacao: 'PENDENTE' | 'IMPORTADO';
  tratadoEm: string | null;
  tratadoPorNome: string | null;
  temArquivo: boolean;
};

export const CAIXA_ENTRADA_QUERY_KEY = ['orcamento-caixa-entrada'];

const formatarData = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const formatarTamanho = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Orçamentos enviados por outro sistema: escolha um para completar os dados e importar. */
export function CaixaEntradaOrcamentosModal({
  isOpen,
  onClose,
  onEscolher,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** Recebe a planilha baixada e o id da caixa (para dar baixa depois de importar). */
  onEscolher: (arquivo: File, id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [carregandoId, setCarregandoId] = useState<string | null>(null);
  const [aba, setAba] = useState<'aguardando' | 'importados'>('aguardando');

  const { data, isFetching, error } = useQuery<ItemCaixaEntrada[]>({
    queryKey: CAIXA_ENTRADA_QUERY_KEY,
    enabled: isOpen,
    staleTime: 0,
    queryFn: async () => (await api.get('/orcamento-caixa')).data.data as ItemCaixaEntrada[],
  });

  const escolher = async (item: ItemCaixaEntrada) => {
    setCarregandoId(item.id);
    try {
      const res = await api.get(`/orcamento-caixa/${encodeURIComponent(item.id)}/arquivo`, { responseType: 'blob', timeout: 60000 });
      const arquivo = new File([res.data as Blob], item.fileName, {
        type: (res.data as Blob).type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      onEscolher(arquivo, item.id);
    } catch (e: any) {
      toast.error(e?.response?.status === 404 ? 'Este orçamento já foi tratado por outra pessoa.' : 'Não foi possível abrir o orçamento.');
      void queryClient.invalidateQueries({ queryKey: CAIXA_ENTRADA_QUERY_KEY });
    } finally {
      setCarregandoId(null);
    }
  };

  const descartar = async (item: ItemCaixaEntrada) => {
    if (!window.confirm(`Descartar "${item.nome}" da caixa de entrada? Ele some da lista e não pode ser recuperado.`)) return;
    try {
      await api.delete(`/orcamento-caixa/${encodeURIComponent(item.id)}`);
      void queryClient.invalidateQueries({ queryKey: CAIXA_ENTRADA_QUERY_KEY });
    } catch {
      toast.error('Não foi possível descartar.');
    }
  };

  const aguardando = (data ?? []).filter((i) => i.situacao === 'PENDENTE');
  const importados = (data ?? []).filter((i) => i.situacao === 'IMPORTADO');
  const lista = aba === 'aguardando' ? aguardando : importados;

  const abaBotao = (id: 'aguardando' | 'importados', titulo: string, total: number) => (
    <button
      type="button"
      onClick={() => setAba(id)}
      className={`flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${
        aba === id
          ? 'border-red-600 text-red-600 dark:border-red-500 dark:text-red-400'
          : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'
      }`}
    >
      {titulo}
      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600 dark:bg-gray-800 dark:text-gray-300">{total}</span>
    </button>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Caixa de entrada" size="xl">
      <div className="mb-3 flex gap-1 border-b border-gray-200 dark:border-gray-700">
        {abaBotao('aguardando', 'Aguardando', aguardando.length)}
        {abaBotao('importados', 'Já importados', importados.length)}
      </div>
      {isFetching && !data ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600 dark:text-gray-300">
          <Loader2 className="h-5 w-5 animate-spin" /> Carregando...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          Não consegui carregar a caixa de entrada.
        </div>
      ) : lista.length === 0 ? (
        <div className="rounded-lg border border-gray-200 p-8 text-center text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">
          {aba === 'aguardando' ? 'Nenhum orçamento esperando.' : 'Nenhum orçamento importado ainda.'}
        </div>
      ) : (
        <ul className="max-h-[60vh] space-y-2 overflow-auto">
          {lista.map((item) => (
            <li key={item.id} className="flex items-center gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <FileSpreadsheet className="h-6 w-6 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{item.nome}</div>
                <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                  {formatarData(item.createdAt)} · {formatarTamanho(item.tamanho)}
                  {item.origem ? ` · ${item.origem}` : ''}
                </div>
                {item.situacao === 'IMPORTADO' ? (
                  <div className="truncate text-xs font-medium text-green-700 dark:text-green-400">
                    Importado{item.tratadoEm ? ` em ${formatarData(item.tratadoEm)}` : ''}
                    {item.tratadoPorNome ? ` por ${item.tratadoPorNome}` : ''}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void descartar(item)}
                disabled={carregandoId !== null}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-red-600 disabled:opacity-50 dark:hover:bg-gray-800"
                aria-label="Descartar"
                title="Descartar"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              {item.temArquivo ? (
              <button
                type="button"
                onClick={() => void escolher(item)}
                disabled={carregandoId !== null}
                className="flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {carregandoId === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {item.situacao === 'IMPORTADO' ? 'Importar de novo' : 'Importar'}
              </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
