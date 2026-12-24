'use client';

import React, { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * Peças da Previsão de Custo em Boletos (grupos por mês de vencimento, subtotais e lista).
 * Usadas no módulo Previsão de Custo em Boletos e no Controladoria Gennesis.
 */
export type Situacao = 'VENCIDO' | 'A_VENCER';
export type Boleto = {
  id: string;
  numero: number;
  polo: string;
  fornecedor: string;
  centroCusto: string;
  gestor: string;
  oc: string;
  idMov: string;
  valor: number;
  nf: string;
  condicaoPagamento: string;
  vencimento: string | null;
  observacao: string;
  status: Situacao;
};

export type Grupo = { key: string; titulo: string; tipo: 'vencidos' | 'mes' | 'sem'; boletos: Boleto[]; total: number };

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function dataBr(ymd: string | null): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

/** Dias entre duas datas AAAA-MM-DD (b − a). */
export function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

export function somar(boletos: Boleto[]): number {
  return Math.round(boletos.reduce((acc, b) => acc + b.valor, 0) * 100) / 100;
}

/** Vencidos primeiro; depois os meses de vencimento (mais antigo primeiro); por último sem vencimento. */
export function agrupar(boletos: Boleto[]): Grupo[] {
  const vencidos: Boleto[] = [];
  const semVenc: Boleto[] = [];
  const porMes = new Map<string, Boleto[]>();
  for (const b of boletos) {
    if (b.status === 'VENCIDO') vencidos.push(b);
    else if (!b.vencimento) semVenc.push(b);
    else {
      const k = b.vencimento.slice(0, 7);
      const arr = porMes.get(k) ?? [];
      arr.push(b);
      porMes.set(k, arr);
    }
  }
  const out: Grupo[] = [];
  if (vencidos.length) out.push({ key: 'vencidos', titulo: 'Vencidos', tipo: 'vencidos', boletos: vencidos, total: somar(vencidos) });
  for (const [k, arr] of [...porMes.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [y, m] = k.split('-').map(Number);
    out.push({ key: `mes:${k}`, titulo: `${MESES[m - 1]}/${y}`, tipo: 'mes', boletos: arr, total: somar(arr) });
  }
  if (semVenc.length) out.push({ key: 'sem', titulo: 'Sem vencimento', tipo: 'sem', boletos: semVenc, total: somar(semVenc) });
  return out;
}

export function SubtotaisCentroCusto({ boletos }: { boletos: Boleto[] }) {
  const linhas = useMemo(() => {
    const m = new Map<string, Boleto[]>();
    for (const b of boletos) {
      const k = b.centroCusto || 'Sem centro de custo';
      const arr = m.get(k) ?? [];
      arr.push(b);
      m.set(k, arr);
    }
    return [...m.entries()]
      .map(([cc, arr]) => ({ cc, qtd: arr.length, total: somar(arr) }))
      .sort((a, b) => b.total - a.total);
  }, [boletos]);
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {linhas.map((l) => (
        <div
          key={l.cc}
          className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5 dark:border-gray-700 dark:bg-gray-900/60"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium uppercase text-gray-700 dark:text-gray-200" title={l.cc}>
              {l.cc}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {l.qtd} {l.qtd === 1 ? 'boleto' : 'boletos'}
            </p>
          </div>
          <span className="shrink-0 text-base font-bold tabular-nums text-gray-900 dark:text-gray-50">{brl(l.total)}</span>
        </div>
      ))}
    </div>
  );
}

export function TabelaBoletos({ boletos, hoje }: { boletos: Boleto[]; hoje: string }) {
  const th = 'px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';
  const td = 'px-4 py-3 text-sm text-gray-700 dark:text-gray-200';
  return (
    <div className="overflow-x-auto rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
      <table className="w-full min-w-[960px]">
        <thead className="bg-gray-50 dark:bg-gray-800/60">
          <tr>
            <th className={th}>Vencimento</th>
            <th className={th}>Fornecedor</th>
            <th className={th}>Centro de custo</th>
            <th className={th}>OC</th>
            <th className={th}>NF</th>
            <th className={th}>Condição</th>
            <th className={`${th} text-right`}>Valor</th>
          </tr>
        </thead>
        <tbody>
          {boletos.map((b, i) => {
            const dias = b.vencimento ? diasEntre(hoje, b.vencimento) : null;
            const prazo =
              dias === null
                ? null
                : dias < 0
                  ? { txt: `venceu há ${-dias} ${dias === -1 ? 'dia' : 'dias'}`, cls: 'text-red-600 dark:text-red-400' }
                  : dias === 0
                    ? { txt: 'vence hoje', cls: 'text-amber-600 dark:text-amber-400' }
                    : {
                        txt: `em ${dias} ${dias === 1 ? 'dia' : 'dias'}`,
                        cls: dias <= 7 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400',
                      };
            return (
              <tr key={b.id} className={i % 2 === 1 ? 'bg-gray-50/70 dark:bg-gray-800/30' : ''}>
                <td className={`${td} whitespace-nowrap`}>
                  <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-50">{dataBr(b.vencimento)}</span>
                  {prazo ? <span className={`block text-xs ${prazo.cls}`}>{prazo.txt}</span> : null}
                </td>
                <td className={td}>
                  <span className="font-medium text-gray-900 dark:text-gray-100">{b.fornecedor || '—'}</span>
                  {b.polo ? <span className="block text-xs text-gray-500 dark:text-gray-400">{b.polo}</span> : null}
                </td>
                <td className={td}>
                  <span className="uppercase">{b.centroCusto || '—'}</span>
                  {b.gestor ? <span className="block text-xs text-gray-500 dark:text-gray-400">Gestor: {b.gestor}</span> : null}
                </td>
                <td className={`${td} whitespace-nowrap tabular-nums`}>{b.oc || '—'}</td>
                <td className={`${td} whitespace-nowrap tabular-nums`}>{b.nf || '—'}</td>
                <td className={td}>{b.condicaoPagamento || '—'}</td>
                <td className={`${td} whitespace-nowrap text-right text-base font-bold tabular-nums text-gray-900 dark:text-gray-50`}>
                  {brl(b.valor)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const qtdBoletos = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'boleto' : 'boletos'}`;

/** Grupos Vencidos → mês a mês → sem vencimento; ao abrir, subtotais por centro de custo e a lista. */
export function BoletosPorMes({
  grupos,
  hoje,
  abertos,
  alternar,
}: {
  grupos: Grupo[];
  hoje: string;
  abertos: Set<string>;
  alternar: (key: string) => void;
}) {
  return (
    <div className="space-y-2">
      {grupos.map((g) => {
        const aberto = abertos.has(g.key);
        const vencido = g.tipo === 'vencidos';
        return (
          <div
            key={g.key}
            className={`rounded-xl border ${
              vencido ? 'border-red-200 dark:border-red-900/50' : 'border-gray-200 dark:border-gray-700'
            }`}
          >
            <button
              type="button"
              onClick={() => alternar(g.key)}
              aria-expanded={aberto}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left ${
                vencido
                  ? 'bg-red-50/60 hover:bg-red-50 dark:bg-red-950/20 dark:hover:bg-red-950/30'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'
              }`}
            >
              <ChevronRight
                className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${aberto ? 'rotate-90' : ''}`}
              />
              {g.tipo === 'mes' ? (
                <span className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Vencimento
                </span>
              ) : null}
              <span
                className={`truncate text-lg font-semibold ${
                  vencido ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-100'
                }`}
              >
                {g.titulo}
              </span>
              <span className="shrink-0 text-sm text-gray-500 dark:text-gray-400">{qtdBoletos(g.boletos.length)}</span>
              <span
                className={`ml-auto shrink-0 text-lg font-bold tabular-nums ${
                  vencido ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-gray-50'
                }`}
              >
                {brl(g.total)}
              </span>
            </button>
            {aberto && (
              <div className="space-y-4 border-t border-gray-200 py-4 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                <div className="pr-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Por centro de custo
                  </p>
                  <SubtotaisCentroCusto boletos={g.boletos} />
                </div>
                <TabelaBoletos boletos={g.boletos} hoje={hoje} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
