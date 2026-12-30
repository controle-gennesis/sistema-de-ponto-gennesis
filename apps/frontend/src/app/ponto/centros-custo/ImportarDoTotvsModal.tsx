'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { POLOS_LIST } from '@/constants/payrollFilters';
import { CheckboxIndicator } from '@/components/ui/Checkbox';

type Item = { code: string; name: string; active: boolean; coligada: string; polo: string };
type Resposta = {
  novos: Item[];
  totalNoTotvs: number;
  jaCadastrados: number;
  ignorados: number;
  colunas: string[];
  polos: string[];
  consultadoEm: string;
};

/** Mostra os centros de custo do TOTVS que ainda não existem aqui; só entra o que o usuário marcar. */
export function ImportarDoTotvsModal({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  /** Polo escolhido na mão (vale mais que o sugerido pelo código). */
  const [poloEscolhido, setPoloEscolhido] = useState<Record<string, string>>({});

  const { data, isFetching, error, refetch } = useQuery<Resposta>({
    queryKey: ['cost-centers-totvs-novos'],
    enabled: isOpen,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const res = await api.get('/cost-centers/totvs/novos', { timeout: 180000 });
      return res.data.data as Resposta;
    },
  });

  const visiveis = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const lista = data?.novos ?? [];
    return t ? lista.filter((i) => i.code.toLowerCase().includes(t) || i.name.toLowerCase().includes(t)) : lista;
  }, [data, busca]);

  const adicionar = useMutation({
    mutationFn: async () => {
      const itens = (data?.novos ?? [])
        .filter((i) => marcados.has(i.code))
        .map((i) => ({ ...i, polo: poloEscolhido[i.code] ?? i.polo }));
      const res = await api.post('/cost-centers/totvs/adicionar', { itens });
      return res.data.data as { criados: number; jaExistiam: number };
    },
    onSuccess: (r) => {
      toast.success(`${r.criados} centro(s) de custo adicionado(s)${r.jaExistiam ? ` (${r.jaExistiam} já existiam)` : ''}`);
      setMarcados(new Set());
      onSuccess();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Não foi possível adicionar'),
  });

  const atualizarPolos = useMutation({
    mutationFn: async () => {
      const res = await api.post('/cost-centers/totvs/atualizar-polos', undefined, { timeout: 180000 });
      return res.data.data as { atualizados: number; jaIguais: number; semPoloNoTotvs: number; naoCadastrados: number; colunaPoloNaConsulta: boolean };
    },
    onSuccess: (r) => {
      if (!r.colunaPoloNaConsulta) {
        toast.error('A consulta do TOTVS não tem a coluna POLO. Salve a consulta nova no RM e tente de novo.');
        return;
      }
      toast.success(`${r.atualizados} polo(s) atualizado(s) · ${r.jaIguais} já estavam certos${r.semPoloNoTotvs ? ` · ${r.semPoloNoTotvs} sem polo no TOTVS (não mudaram)` : ''}`);
      onSuccess();
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Não foi possível atualizar os polos'),
  });

  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every((i) => marcados.has(i.code));
  const alternarTodos = () =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      for (const i of visiveis) {
        if (todosVisiveisMarcados) novo.delete(i.code);
        else novo.add(i.code);
      }
      return novo;
    });
  const alternar = (code: string) =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(code)) novo.delete(code);
      else novo.add(code);
      return novo;
    });

  const msgErro = (error as any)?.response?.data?.message || (error as Error | null)?.message;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Centros de custo do TOTVS" size="xl">
      <div className="space-y-4">
        {isFetching ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600 dark:text-gray-300">
            <Loader2 className="h-5 w-5 animate-spin" /> Buscando no TOTVS...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            Não consegui buscar no TOTVS{msgErro ? `: ${msgErro}` : '.'}
            <button type="button" onClick={() => refetch()} className="ml-2 font-semibold underline">
              Tentar de novo
            </button>
          </div>
        ) : data ? (
          <>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {data.totalNoTotvs} no TOTVS · {data.jaCadastrados} já cadastrados · {data.novos.length} novos
              {data.ignorados ? ` · ${data.ignorados} sem código ou nome (ignorados)` : ''}
            </div>
            {data.novos.length === 0 ? (
              <div className="rounded-lg border border-gray-200 p-6 text-center text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">
                Nenhum centro de custo novo no TOTVS.
                {data.totalNoTotvs > 0 && data.jaCadastrados === 0 && data.colunas.length > 0 ? (
                  <div className="mt-2 text-xs text-gray-500">Colunas da consulta: {data.colunas.join(', ')}</div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar por código ou nome"
                    className="h-10 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                  />
                </div>
                <div className="max-h-[50vh] overflow-auto rounded-lg border border-gray-200 dark:border-gray-700">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                      <tr>
                        <th className="w-10 px-3 py-2">
                          <CheckboxIndicator asButton checked={todosVisiveisMarcados} onChange={alternarTodos} />
                        </th>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Nome</th>
                        <th className="px-3 py-2">Polo</th>
                        <th className="px-3 py-2">Situação no TOTVS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {visiveis.map((i) => (
                        <tr key={i.code} className="group cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60" onClick={() => alternar(i.code)}>
                          <td className="px-3 py-2">
                            <span onClick={(e) => e.stopPropagation()}>
                              <CheckboxIndicator asButton checked={marcados.has(i.code)} onChange={() => alternar(i.code)} />
                            </span>
                          </td>
                          <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100">{i.code}</td>
                          <td className="px-3 py-2 text-gray-800 dark:text-gray-200">{i.name}</td>
                          <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                            <StringSingleSelectDropdown
                              value={poloEscolhido[i.code] ?? i.polo}
                              onChange={(polo) => setPoloEscolhido((a) => ({ ...a, [i.code]: polo }))}
                              options={Array.from(new Set([...POLOS_LIST, ...(data?.polos ?? []), ...(i.polo ? [i.polo] : [])]))}
                              placeholder="Selecione"
                              emptyOptionLabel="Sem polo"
                              className="w-36"
                              matchTriggerWidth
                            />
                          </td>
                          <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{i.active ? 'Ativo' : 'Inativo'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        ) : null}

        <div className="flex items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-600 dark:text-gray-400">{marcados.size} marcado(s)</span>
            <button
              type="button"
              disabled={atualizarPolos.isPending}
              onClick={() => atualizarPolos.mutate()}
              title="Atualiza o polo dos centros já cadastrados conforme a coluna POLO da consulta do TOTVS"
              className="flex h-10 items-center gap-2 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700"
            >
              {atualizarPolos.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Atualizar polos dos cadastrados
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-700"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={marcados.size === 0 || adicionar.isPending}
              onClick={() => adicionar.mutate()}
              className="flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {adicionar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Adicionar marcados
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
