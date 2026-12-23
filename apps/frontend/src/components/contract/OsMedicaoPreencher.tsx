'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, X } from 'lucide-react';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';

/**
 * Janela grande com a aba Medições do orçamento (onde se preenche a medição), aberta sem o menu do sistema.
 * `orcamentoId` preenchido = aberta; `null` = fechada.
 */
export function MedicaoOrcamentoModal({
  contractId,
  orcamentoId,
  onClose,
}: {
  contractId: string;
  orcamentoId: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [ultimoId, setUltimoId] = useState<string | null>(null);
  const [montado, setMontado] = useState(false);
  const timer = useRef<number | null>(null);
  const aberta = !!orcamentoId;

  const atualizarLista = () => void queryClient.invalidateQueries({ queryKey: ['contract-measurements', contractId] });

  useEffect(() => {
    if (orcamentoId) {
      if (timer.current) window.clearTimeout(timer.current);
      setUltimoId(orcamentoId);
      setMontado(true);
      return;
    }
    // A tela do orçamento envia as medições ao contrato ~1,5 s depois de cada alteração:
    // mantém ela montada (escondida) um pouco depois de fechar, para não perder o último envio.
    atualizarLista();
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setMontado(false);
      atualizarLista();
    }, 3500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orcamentoId]);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );

  if (!montado || !ultimoId) return null;

  return (
    <AppModalOverlay
      className={`app-modal-overlay fixed inset-0 z-[2150] items-center justify-center p-3 sm:p-6 ${aberta ? 'flex' : 'hidden'}`}
    >
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div className="relative flex h-full w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900">
        <div className="flex shrink-0 items-center justify-between border-b border-gray-200 px-5 py-3 dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Medição do orçamento</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <iframe
          title="Medição do orçamento"
          src={`/ponto/contratos/${contractId}/orcamento/${ultimoId}?embed=medicao`}
          className="min-h-0 w-full flex-1 border-0"
        />
      </div>
    </AppModalOverlay>
  );
}

/** Botões da aba Medição da OS: um por orçamento ligado à OS. */
export function OsMedicaoPreencher({
  contractId,
  orcamentoIds,
}: {
  contractId: string;
  orcamentoIds: string[];
}) {
  const [aberto, setAberto] = useState<string | null>(null);

  if (orcamentoIds.length === 0) {
    return (
      <p className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
        Esta OS ainda não está ligada a um orçamento. Ligue um orçamento a ela para poder preencher a medição.
      </p>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {orcamentoIds.map((id, i) => (
          <button
            key={id}
            type="button"
            onClick={() => setAberto(id)}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
            {orcamentoIds.length === 1 ? 'Preencher medição' : `Preencher medição do orçamento ${i + 1}`}
          </button>
        ))}
      </div>
      <MedicaoOrcamentoModal contractId={contractId} orcamentoId={aberto} onClose={() => setAberto(null)} />
    </>
  );
}
