'use client';

import React, { useMemo, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '@/components/ui/Modal';
import api from '@/lib/api';

export type ApagarImportacaoPleito = {
  id: string;
  divSe?: string | null;
  serviceDescription?: string | null;
  reportsBilling?: string | null;
  createdAt?: string;
};

export type ApagarImportacaoBilling = {
  id: string;
  pleitoId?: string | null;
  invoiceNumber?: string | null;
  serviceOrder?: string | null;
  grossValue?: number | null;
  createdAt?: string;
};

type Props = {
  isOpen: boolean;
  onClose: () => void;
  contractId: string;
  pleitos: ApagarImportacaoPleito[];
  billings: ApagarImportacaoBilling[];
  onDone: () => void;
};

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Data local (AAAA-MM-DD) de um instante. */
function diaLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function ontem(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return diaLocal(d.toISOString());
}

function hora(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** Executa as tarefas poucas por vez, para não sobrecarregar o servidor. */
async function emLotes<T>(itens: T[], tamanho: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < itens.length; i += tamanho) {
    await Promise.all(itens.slice(i, i + tamanho).map(fn));
  }
}

export function ApagarImportacaoModal({ isOpen, onClose, contractId, pleitos, billings, onDone }: Props) {
  const [dia, setDia] = useState(ontem);
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set());
  const [confirmacao, setConfirmacao] = useState('');
  const [apagando, setApagando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);

  const doDia = useMemo(() => pleitos.filter((p) => diaLocal(p.createdAt) === dia), [pleitos, dia]);
  const faturamentosDoDia = useMemo(() => billings.filter((b) => diaLocal(b.createdAt) === dia), [billings, dia]);

  const selecionados = useMemo(() => doDia.filter((p) => !desmarcados.has(p.id)), [doDia, desmarcados]);
  const idsSelecionados = useMemo(() => new Set(selecionados.map((p) => p.id)), [selecionados]);

  // Faturamentos do dia que sobram (a OS deles não vai ser apagada) precisam ser apagados à parte.
  const faturamentosSoltos = useMemo(
    () => faturamentosDoDia.filter((b) => !b.pleitoId || !idsSelecionados.has(b.pleitoId)),
    [faturamentosDoDia, idsSelecionados]
  );
  // Faturamentos de qualquer dia presos às OS que vão sumir (apagados junto com a OS).
  const faturamentosJuntoComAOs = useMemo(
    () => billings.filter((b) => b.pleitoId && idsSelecionados.has(b.pleitoId)),
    [billings, idsSelecionados]
  );

  const totalFaturado = [...faturamentosSoltos, ...faturamentosJuntoComAOs].reduce(
    (s, b) => s + (Number(b.grossValue) || 0),
    0
  );
  const nOs = selecionados.filter((p) => !(p.reportsBilling || '').includes('__PLEITO_HISTORICO__')).length;
  const nPleitos = selecionados.length - nOs;
  const nFat = faturamentosSoltos.length + faturamentosJuntoComAOs.length;
  const podeApagar = confirmacao.trim().toUpperCase() === 'APAGAR' && selecionados.length + faturamentosSoltos.length > 0;

  const fechar = () => {
    if (apagando) return;
    setConfirmacao('');
    setDesmarcados(new Set());
    setProgresso(null);
    onClose();
  };

  const alternar = (id: string) =>
    setDesmarcados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const apagar = async () => {
    if (!podeApagar) return;
    setApagando(true);
    const falhas: string[] = [];
    try {
      let feitos = 0;
      const totalPassos = faturamentosSoltos.length + selecionados.length;
      const andar = () => setProgresso(`Apagando… ${++feitos} de ${totalPassos}`);

      // 1) Faturamentos que ficariam órfãos (a OS continua existindo).
      await emLotes(faturamentosSoltos, 5, async (b) => {
        try {
          await api.delete(`/contracts/${contractId}/billings/${b.id}`);
        } catch {
          falhas.push(`Faturamento NF ${b.invoiceNumber || b.id}`);
        }
        andar();
      });
      // 2) OS e pleitos (junto com os faturamentos ligados a eles).
      await emLotes(selecionados, 5, async (p) => {
        try {
          await api.delete(`/pleitos/${p.id}`, { params: { excluirOrdemServico: true } });
        } catch {
          falhas.push(`OS ${p.divSe || p.id}`);
        }
        andar();
      });
    } finally {
      setApagando(false);
      setProgresso(null);
    }
    onDone();
    if (falhas.length === 0) {
      toast.success('Importação apagada.');
      fechar();
    } else {
      toast.error(`${falhas.length} item(ns) não foram apagados: ${falhas.slice(0, 5).join(', ')}`);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={fechar} title="Apagar o que foi importado" size="lg">
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Escolha o <strong>dia em que a importação foi feita</strong>. Aparecem as OS, pleitos e faturamentos{' '}
          <strong>criados naquele dia neste contrato</strong>. O que você desmarcar não é apagado. Não dá para
          desfazer.
        </p>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Dia da importação</label>
            <input
              type="date"
              value={dia}
              onChange={(e) => {
                setDia(e.target.value);
                setDesmarcados(new Set());
                setConfirmacao('');
              }}
              className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            />
          </div>
          <div className="grid flex-1 grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
              <p className="text-xs text-gray-500">OS</p>
              <p className="font-semibold text-gray-900 dark:text-gray-100">{nOs}</p>
            </div>
            <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
              <p className="text-xs text-gray-500">Pleitos</p>
              <p className="font-semibold text-gray-900 dark:text-gray-100">{nPleitos}</p>
            </div>
            <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
              <p className="text-xs text-gray-500">Faturamentos</p>
              <p className="font-semibold text-gray-900 dark:text-gray-100">{nFat}</p>
              <p className="text-[11px] text-gray-500">{brl(totalFaturado)}</p>
            </div>
          </div>
        </div>

        {doDia.length === 0 && faturamentosDoDia.length === 0 ? (
          <p className="rounded-lg border border-gray-200 p-3 text-sm text-gray-500 dark:border-gray-700">
            Nada foi criado neste contrato nesse dia.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-gray-500 dark:bg-gray-800">
                <tr>
                  <th className="w-8 px-2 py-1.5" />
                  <th className="px-2 py-1.5">OS</th>
                  <th className="px-2 py-1.5">Descrição</th>
                  <th className="px-2 py-1.5">Tipo</th>
                  <th className="px-2 py-1.5">Hora</th>
                </tr>
              </thead>
              <tbody>
                {doDia.map((p) => {
                  const historico = (p.reportsBilling || '').includes('__PLEITO_HISTORICO__');
                  return (
                    <tr key={p.id} className="border-t border-gray-100 dark:border-gray-800">
                      <td className="px-2 py-1">
                        <input
                          type="checkbox"
                          checked={!desmarcados.has(p.id)}
                          onChange={() => alternar(p.id)}
                          disabled={apagando}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 font-medium text-gray-900 dark:text-gray-100">
                        {p.divSe || '—'}
                      </td>
                      <td className="max-w-[260px] truncate px-2 py-1 text-gray-600 dark:text-gray-300">
                        {p.serviceDescription || '—'}
                      </td>
                      <td className="px-2 py-1 text-gray-600 dark:text-gray-300">{historico ? 'Pleito' : 'OS'}</td>
                      <td className="px-2 py-1 text-gray-500">{hora(p.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {faturamentosSoltos.length > 0 ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {faturamentosSoltos.length} faturamento(s) criado(s) nesse dia são de OS que continuam no sistema; eles
            também serão apagados.
          </p>
        ) : null}
        {faturamentosJuntoComAOs.length > 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Os faturamentos ligados às OS selecionadas ({faturamentosJuntoComAOs.length}) saem junto com elas.
          </p>
        ) : null}

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
            Para confirmar, digite <strong>APAGAR</strong>
          </label>
          <input
            type="text"
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
            disabled={apagando}
            className="h-9 w-40 rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
        </div>

        {progresso ? (
          <p className="flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            {progresso}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
          <button
            type="button"
            onClick={fechar}
            disabled={apagando}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void apagar()}
            disabled={apagando || !podeApagar}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {apagando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Apagar
          </button>
        </div>
      </div>
    </Modal>
  );
}
