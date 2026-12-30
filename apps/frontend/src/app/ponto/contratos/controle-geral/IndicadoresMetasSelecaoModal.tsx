'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import {
  carregarRetiradosIndicadores,
  chaveContratoIndicadores,
  salvarRetiradosIndicadores
} from './indicadoresMetasRetirados';

export type GrupoSelecaoIndicadores = { polo: string; contratos: string[] };

/**
 * Antes do PDF de indicadores e metas: o usuário escolhe os contratos. Os desmarcados ficam
 * gravados como "retirados" e voltam desmarcados nas próximas vezes.
 */
export function IndicadoresMetasSelecaoModal({
  isOpen,
  onClose,
  grupos,
  onGerar
}: {
  isOpen: boolean;
  onClose: () => void;
  grupos: GrupoSelecaoIndicadores[];
  /** Recebe as chaves dos contratos retirados (já gravadas). */
  onGerar: (retirados: Set<string>) => void;
}) {
  const [retirados, setRetirados] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setRetirados(carregarRetiradosIndicadores());
    setBusca('');
  }, [isOpen]);

  const chavesVisiveis = useMemo(
    () => grupos.flatMap((g) => g.contratos.map(chaveContratoIndicadores)),
    [grupos]
  );
  const total = chavesVisiveis.length;
  const incluidos = chavesVisiveis.filter((k) => !retirados.has(k)).length;

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const gruposFiltrados = useMemo(
    () =>
      grupos
        .map((g) => ({
          ...g,
          contratos: termo
            ? g.contratos.filter((c) => c.toLocaleLowerCase('pt-BR').includes(termo))
            : g.contratos
        }))
        .filter((g) => g.contratos.length > 0),
    [grupos, termo]
  );

  const alternar = (chaves: string[], incluir: boolean) => {
    setRetirados((prev) => {
      const next = new Set(prev);
      for (const k of chaves) {
        if (incluir) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const gerar = () => {
    // Retirados fora da tabela atual (outro filtro/polo) continuam gravados.
    const visiveis = new Set(chavesVisiveis);
    const gravados = carregarRetiradosIndicadores();
    const final = new Set(Array.from(gravados).filter((k) => !visiveis.has(k)));
    for (const k of chavesVisiveis) if (retirados.has(k)) final.add(k);
    salvarRetiradosIndicadores(final);
    onGerar(final);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Contratos do relatório"
      size="lg"
      closeOnOverlayClick
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-gray-600 dark:text-gray-400">
            <strong className="text-gray-900 dark:text-gray-100">{incluidos}</strong> de {total} contrato
            {total === 1 ? '' : 's'} no PDF
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={gerar}
              disabled={incluidos === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden />
              Gerar PDF
            </button>
          </div>
        </div>
      }
    >
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
        Desmarque os contratos que não precisam sair no PDF de indicadores e metas. A escolha fica gravada:
        os retirados só voltam se você marcá-los de novo.
      </p>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
        <input
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar contrato"
          className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-red-500 focus:outline-none dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
        />
      </div>
      <div className="space-y-4">
        {gruposFiltrados.map((g) => {
          const chaves = g.contratos.map(chaveContratoIndicadores);
          const todosMarcados = chaves.every((k) => !retirados.has(k));
          const marcadosNoGrupo = chaves.filter((k) => !retirados.has(k)).length;
          return (
            <section key={g.polo} className="rounded-lg border border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Polo {g.polo}{' '}
                  <span className="font-normal text-gray-500 dark:text-gray-400">
                    · {marcadosNoGrupo} de {chaves.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => alternar(chaves, !todosMarcados)}
                  className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  {todosMarcados ? 'Desmarcar todos' : 'Marcar todos'}
                </button>
              </div>
              <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                {g.contratos.map((contrato) => {
                  const chave = chaveContratoIndicadores(contrato);
                  const marcado = !retirados.has(chave);
                  return (
                    <li key={contrato}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700/40">
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={() => alternar([chave], !marcado)}
                          className="h-4 w-4 shrink-0 rounded border-gray-300 text-red-600 focus:ring-red-500"
                        />
                        <span
                          className={
                            marcado
                              ? 'text-gray-900 dark:text-gray-100'
                              : 'text-gray-400 line-through dark:text-gray-500'
                          }
                        >
                          {contrato}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {gruposFiltrados.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Nenhum contrato encontrado.</p>
        ) : null}
      </div>
    </Modal>
  );
}
