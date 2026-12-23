'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import dynamic from 'next/dynamic';
import api from '@/lib/api';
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
  // A tela do orçamento demora a carregar: mostra um esqueleto até a tabela aparecer.
  const [pronto, setPronto] = useState(false);
  const conteudoRef = useRef<HTMLDivElement | null>(null);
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
      setPronto(false);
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

  useEffect(() => {
    const el = conteudoRef.current;
    if (!montado || !el || pronto) return;
    if (el.querySelector('table')) {
      setPronto(true);
      return;
    }
    const obs = new MutationObserver(() => {
      if (el.querySelector('table')) {
        setPronto(true);
        obs.disconnect();
      }
    });
    obs.observe(el, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [montado, pronto, ultimoId]);

  if (!montado || !ultimoId) return null;

  return (
    <AppModalOverlay
      className={`app-modal-overlay fixed inset-0 z-[2000] items-center justify-center p-3 sm:p-6 ${aberta ? 'flex' : 'hidden'}`}
    >
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div className="relative flex w-full max-w-[1600px] flex-col overflow-hidden rounded-lg bg-white shadow-xl dark:bg-gray-800" style={{ height: 'calc(100dvh - 8rem)', maxHeight: 'calc(100dvh - 8rem)' }}>
        <div className="flex shrink-0 items-center justify-between border-b border-gray-200 p-4 dark:border-gray-700 sm:p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Medição do orçamento</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
            aria-label="Fechar"
          >
            <X className="h-6 w-6" />
          </button>
        </div>
        <div ref={conteudoRef} className="relative min-h-0 w-full flex-1">
          <MedicaoConteudo contractId={contractId} orcamentoId={ultimoId} />
          {!pronto && <MedicaoEsqueleto />}
        </div>
      </div>
    </AppModalOverlay>
  );
}

function MedicaoEsqueleto() {
  const bloco = 'animate-pulse rounded bg-gray-200 dark:bg-gray-700';
  return (
    <div className="absolute inset-0 z-10 flex flex-col gap-3 overflow-hidden bg-white p-3 dark:bg-gray-800" aria-busy aria-label="Carregando medição">
      <div className="flex items-center gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${bloco} h-10 w-20 rounded-lg`} />
        ))}
        <div className={`${bloco} h-10 w-10 rounded-lg`} />
        <div className="ml-auto flex gap-2">
          <div className={`${bloco} h-10 w-10 rounded-lg`} />
          <div className={`${bloco} h-10 w-10 rounded-lg`} />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
        <div className="flex gap-3 border-b border-gray-200 p-3 dark:border-gray-700">
          <div className={`${bloco} h-8 w-16`} />
          <div className={`${bloco} h-8 flex-1`} />
          <div className={`${bloco} h-8 w-24`} />
          <div className={`${bloco} h-8 w-28`} />
          <div className={`${bloco} h-8 w-48`} />
        </div>
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-gray-100 px-3 py-3 dark:border-gray-700/60">
            <div className={`${bloco} h-5 w-16`} />
            <div className={`${bloco} h-5 flex-1`} style={{ maxWidth: `${70 - (i % 4) * 12}%` }} />
            <div className={`${bloco} ml-auto h-5 w-24`} />
            <div className={`${bloco} h-5 w-28`} />
            <div className={`${bloco} h-5 w-48`} />
          </div>
        ))}
      </div>
    </div>
  );
}

const OrcamentoPageView = dynamic(() => import('@/app/ponto/orcamento/OrcamentoPageView').then((m) => m.OrcamentoPageView), {
  ssr: false,
  loading: () => null,
});

/** Só a aba Medições do orçamento (sem menu nem barras do sistema), direto na janela, sem iframe. */
function MedicaoConteudo({ contractId, orcamentoId }: { contractId: string; orcamentoId: string }) {
  const { data } = useQuery({
    queryKey: ['contract', contractId],
    enabled: !!contractId,
    queryFn: async () => (await api.get(`/contracts/${contractId}`)).data,
  });
  const contract = data?.data as { costCenterId?: string | null; name?: string; orcafascioClientId?: string | null } | undefined;
  if (!contract?.costCenterId) return null;
  return (
    <div className="absolute inset-0">
      <OrcamentoPageView
        lockedCostCenterId={contract.costCenterId}
        embeddedContractId={contractId}
        embeddedContractName={typeof contract.name === 'string' ? contract.name.trim() : ''}
        embeddedOrcafascioClientId={contract.orcafascioClientId?.trim() || null}
        embeddedOrcamentoIdFromRoute={orcamentoId}
        medicaoEmbutida
      />
    </div>
  );
}
