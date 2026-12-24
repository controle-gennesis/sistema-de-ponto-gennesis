'use client';

import React, { useState } from 'react';
import { Lock, Pencil, Plus, Trash2, Unlock } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { DatePickerField } from '@/components/ui/DatePickerField';
import {
  rotuloBoletim,
  textoPeriodo,
  type BoletimMedicao,
  type MedicoesOrcamento,
} from './OrcamentoMedicoesBoletimPainel';

const campo =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50';

type Props = {
  medicoes: MedicoesOrcamento;
  onChange: (next: MedicoesOrcamento) => void;
  /** Boletim em destaque (o que o lápis, o cadeado e a lixeira atendem). */
  ativoId: string | null;
  onAtivar: (id: string | null) => void;
  somenteLeitura?: boolean;
  usuarioNome?: string;
};

/**
 * Barra de boletins da Memória de Medições: um botão por BM (o ativo em vermelho, com o lápis), «+» para criar o
 * próximo, período e observação do ativo, e os botões de fechar/reabrir e excluir. É aqui que os boletins nascem.
 */
export function OrcamentoBarraBoletins({ medicoes, onChange, ativoId, onAtivar, somenteLeitura, usuarioNome }: Props) {
  const boletins = medicoes.boletins;
  const ativo = boletins.find((b) => b.id === ativoId) ?? boletins[boletins.length - 1] ?? null;
  const bloqueado = !!somenteLeitura || !!ativo?.fechado;
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState({ nome: '', inicio: '', fim: '', obs: '', periodoTexto: '' });

  const novoBoletim = () => {
    const numero = boletins.reduce((m, b) => Math.max(m, b.numero), 0) + 1;
    const id = `bm-${Date.now().toString(36)}`;
    onChange({ ...medicoes, boletins: [...boletins, { id, numero, periodo: '' }] });
    onAtivar(id);
    // Já abre a janela para dar nome, período e observação.
    setRascunho({ nome: '', inicio: '', fim: '', obs: '', periodoTexto: '' });
    setEditandoId(id);
  };

  const mudarBoletim = (id: string, patch: Partial<BoletimMedicao>) =>
    onChange({ ...medicoes, boletins: boletins.map((b) => (b.id === id ? { ...b, ...patch } : b)) });

  const abrirEdicao = (b: BoletimMedicao) => {
    if (somenteLeitura || b.fechado) return;
    onAtivar(b.id);
    setRascunho({
      nome: b.nome?.trim() || '',
      inicio: b.periodoInicio ?? '',
      fim: b.periodoFim ?? '',
      obs: b.obs ?? '',
      // Período escrito à mão em boletins antigos.
      periodoTexto: b.periodoInicio || b.periodoFim ? '' : b.periodo,
    });
    setEditandoId(b.id);
  };

  const salvarEdicao = () => {
    const b = boletins.find((x) => x.id === editandoId);
    if (!b) return;
    const texto = rascunho.nome.trim().slice(0, 40);
    const nome = !texto || texto === `BM ${b.numero}` ? undefined : texto;
    const inicio = rascunho.inicio || undefined;
    const fim = rascunho.fim || undefined;
    mudarBoletim(b.id, {
      nome,
      periodoInicio: inicio,
      periodoFim: fim,
      obs: rascunho.obs.trim() || undefined,
      periodo: inicio || fim ? textoPeriodo(inicio, fim) : rascunho.periodoTexto.trim(),
    });
    setEditandoId(null);
  };

  const excluirBoletim = (id: string) => {
    const b = boletins.find((x) => x.id === id);
    if (!b) return;
    if (!window.confirm(`Excluir ${rotuloBoletim(b)} e tudo o que foi lançado nele?`)) return;
    const qtd: MedicoesOrcamento['qtd'] = {};
    for (const [k, porBm] of Object.entries(medicoes.qtd)) {
      const { [id]: _removido, ...resto } = porBm;
      void _removido;
      if (Object.keys(resto).length) qtd[k] = resto;
    }
    const obs: MedicoesOrcamento['obs'] = {};
    for (const [k, porBm] of Object.entries(medicoes.obs)) {
      const { [id]: _removido, ...resto } = porBm;
      void _removido;
      if (Object.keys(resto).length) obs[k] = resto;
    }
    onChange({ ...medicoes, boletins: boletins.filter((x) => x.id !== id), qtd, obs });
    onAtivar(null);
  };

  return (
    <>
      <Modal
        isOpen={editandoId !== null}
        onClose={() => setEditandoId(null)}
        title="Editar boletim"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => setEditandoId(null)}>
              Cancelar
            </Button>
            <Button variant="error" onClick={salvarEdicao}>
              Salvar
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Nome</label>
            <input
              type="text"
              value={rascunho.nome}
              maxLength={40}
              placeholder={(() => {
                const b = boletins.find((x) => x.id === editandoId);
                return b ? `BM ${b.numero}` : 'BM';
              })()}
              onChange={(e) => setRascunho((r) => ({ ...r, nome: e.target.value }))}
              className={`${campo} w-full`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Data inicial</label>
              <DatePickerField
                value={rascunho.inicio}
                onChange={(v) => setRascunho((r) => ({ ...r, inicio: v }))}
                placeholder="dd/mm/aaaa"
                max={rascunho.fim || undefined}
                aria-label="Data inicial"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Data final</label>
              <DatePickerField
                value={rascunho.fim}
                onChange={(v) => setRascunho((r) => ({ ...r, fim: v }))}
                placeholder="dd/mm/aaaa"
                min={rascunho.inicio || undefined}
                aria-label="Data final"
              />
            </div>
          </div>
          {rascunho.periodoTexto ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Período atual escrito à mão: {rascunho.periodoTexto}. Escolher as datas acima substitui esse texto.
            </p>
          ) : null}
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Observação</label>
            <textarea
              value={rascunho.obs}
              maxLength={300}
              rows={3}
              onChange={(e) => setRascunho((r) => ({ ...r, obs: e.target.value }))}
              placeholder="Opcional"
              className={`${campo} w-full`}
            />
          </div>
        </div>
      </Modal>

      <div className="flex flex-wrap items-center gap-2">
        {boletins.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onAtivar(b.id)}
            onDoubleClick={() => abrirEdicao(b)}
            title={somenteLeitura || b.fechado ? undefined : 'Duplo clique para editar o boletim'}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-sm font-semibold ${
              ativo?.id === b.id && !somenteLeitura && !b.fechado ? '!pr-[5px]' : ''
            } ${
              ativo?.id === b.id
                ? 'border-red-600 bg-red-600 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200'
            }`}
          >
            {b.fechado && <Lock className="h-3.5 w-3.5" />} {rotuloBoletim(b)}
            {ativo?.id === b.id && !somenteLeitura && !b.fechado ? (
              <span
                role="button"
                tabIndex={0}
                aria-label="Editar boletim"
                title="Editar nome, período e observação"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirEdicao(b);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    abrirEdicao(b);
                  }
                }}
                className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/20 text-white transition-colors hover:bg-white/30"
              >
                <Pencil className="h-3.5 w-3.5" />
              </span>
            ) : null}
          </button>
        ))}
        {!somenteLeitura && (
          <button
            type="button"
            onClick={novoBoletim}
            title="Novo boletim"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            <Plus className="h-4 w-4" />
          </button>
        )}
        {ativo && (
          <>
            <div className="ml-auto flex items-center gap-1.5">
              {!somenteLeitura && (
                <button
                  type="button"
                  title={ativo.fechado ? 'Reabrir boletim' : 'Fechar boletim'}
                  onClick={() =>
                    mudarBoletim(
                      ativo.id,
                      ativo.fechado
                        ? { fechado: false, fechadoPor: undefined, fechadoEm: undefined }
                        : { fechado: true, fechadoPor: usuarioNome, fechadoEm: new Date().toISOString() }
                    )
                  }
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  {ativo.fechado ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                </button>
              )}
              {!somenteLeitura && !ativo.fechado && (
                <button
                  type="button"
                  title="Excluir boletim"
                  onClick={() => excluirBoletim(ativo.id)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-300 bg-white text-red-600 hover:bg-red-50 dark:border-red-800 dark:bg-gray-800 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
