'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import api from '@/lib/api';

/**
 * Consolidação das despesas (req 11): orçamentos aprovados, medições e empenhos agrupados por contrato,
 * empenho, centro de custo ou imóvel, com os registros de cada linha e a conferência contra o painel.
 */

type Kind = 'ORCAMENTO' | 'MEDICAO' | 'MEDICAO_PENDENTE' | 'CONSUMO' | 'EMPENHO';
type Rec = { key: string; kind: Kind; osId: string | null; os: number | null; title: string; detail: string; date: string | null; value: number | null };
type Row = {
  key: string;
  label: string;
  detail: string;
  aprovado: number;
  medido: number;
  pendente: number;
  empenhado: number | null;
  consumido: number | null;
  saldo: number | null;
  utilizacao: number | null;
  records: Rec[];
};
type Totals = { aprovado: number; medido: number; pendente: number; empenhado: number | null; consumido: number | null; saldo: number | null };
type Data = {
  groupBy: string;
  rows: Row[];
  totals: Totals;
  conferencia: Array<{ label: string; linhas: number; painel: number; ok: boolean }>;
};

const GROUPS = [
  ['CONTRATO', 'Contrato'],
  ['EMPENHO', 'Empenho'],
  ['CENTRO_CUSTO', 'Centro de custo'],
  ['IMOVEL', 'Imóvel'],
] as const;

const KIND_LABEL: Record<Kind, string> = {
  ORCAMENTO: 'Orçamento aprovado',
  MEDICAO: 'Medição aprovada',
  MEDICAO_PENDENTE: 'Medição a aprovar',
  CONSUMO: 'Consumo do empenho',
  EMPENHO: 'Empenho',
};

const card = 'rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800';
const brl = (v: number | null) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');

export function PainelDespesas({ filters }: { filters: Record<string, string> }) {
  const [groupBy, setGroupBy] = useState<(typeof GROUPS)[number][0]>('CONTRATO');
  const [open, setOpen] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['gestao-os-painel-despesas', filters, groupBy],
    queryFn: async () =>
      (await api.get('/gestao-os/painel/despesas', { params: { ...filters, groupBy } })).data?.data as Data,
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
  });

  const withCommitments = groupBy === 'CONTRATO' || groupBy === 'EMPENHO';
  const groupLabel = GROUPS.find((g) => g[0] === groupBy)![1];
  const selected = data?.rows.find((r) => r.key === open) ?? null;

  const exportXlsx = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        ...data.rows.map((r) => ({
          [groupLabel]: r.label,
          'Orçamento aprovado': r.aprovado,
          'Despesa (medições aprovadas)': r.medido,
          'Medições a aprovar': r.pendente,
          ...(withCommitments ? { Empenhado: r.empenhado ?? '', 'Consumido': r.consumido ?? '', Saldo: r.saldo ?? '' } : {}),
        })),
        {
          [groupLabel]: 'TOTAL',
          'Orçamento aprovado': data.totals.aprovado,
          'Despesa (medições aprovadas)': data.totals.medido,
          'Medições a aprovar': data.totals.pendente,
          ...(withCommitments ? { Empenhado: data.totals.empenhado ?? '', 'Consumido': data.totals.consumido ?? '', Saldo: data.totals.saldo ?? '' } : {}),
        },
      ]),
      'Consolidado'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.rows.flatMap((r) =>
          r.records.map((x) => ({
            [groupLabel]: r.label,
            Tipo: KIND_LABEL[x.kind],
            OS: x.os ?? '',
            Registro: x.title,
            Detalhe: x.detail,
            Data: day(x.date),
            Valor: x.value ?? '',
          }))
        )
      ),
      'Registros'
    );
    XLSX.writeFile(wb, `despesas-por-${groupBy.toLowerCase()}.xlsx`);
  };

  return (
    <div className={`${card} p-3`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Despesas consolidadas</h3>
          <p className="text-xs text-gray-500">
            Valores do período e dos filtros acima. Clique numa linha para ver os registros que formam cada total.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-gray-200 text-xs dark:border-gray-700" role="tablist" aria-label="Agrupar despesas por">
            {GROUPS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={groupBy === id}
                onClick={() => {
                  setGroupBy(id);
                  setOpen(null);
                }}
                className={`px-3 py-1.5 font-medium ${
                  groupBy === id ? 'bg-red-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" onClick={exportXlsx} disabled={!data} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-700">
            Exportar planilha
          </button>
        </div>
      </div>

      {isLoading ? <p className="text-xs text-gray-500">Carregando…</p> : null}
      {isError ? <p className="text-xs text-red-600">Não foi possível carregar as despesas.</p> : null}

      {data ? (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-gray-800 dark:text-gray-200">
              <thead>
                <tr className="border-b border-gray-200 text-left uppercase text-gray-500 dark:border-gray-700">
                  <th className="py-1 pr-2">{groupLabel}</th>
                  <th className="py-1 pr-2 text-right">Orçamento aprovado</th>
                  <th className="py-1 pr-2 text-right">Despesa (medições)</th>
                  <th className="py-1 pr-2 text-right">A aprovar</th>
                  {withCommitments ? (
                    <>
                      <th className="py-1 pr-2 text-right">Empenhado</th>
                      <th className="py-1 pr-2 text-right">Consumido</th>
                      <th className="py-1 pr-2 text-right">Saldo</th>
                      <th className="py-1 text-right">Uso</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.key} className={`border-b border-gray-100 dark:border-gray-800 ${open === r.key ? 'bg-red-50 dark:bg-red-900/10' : ''}`}>
                    <td className="max-w-[24rem] py-1 pr-2">
                      <button type="button" className="text-left underline decoration-dotted hover:text-red-600" onClick={() => setOpen(open === r.key ? null : r.key)}>
                        {r.label}
                      </button>
                      {r.detail ? <div className="text-[11px] text-gray-500">{r.detail}</div> : null}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{brl(r.aprovado)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{brl(r.medido)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{brl(r.pendente)}</td>
                    {withCommitments ? (
                      <>
                        <td className="py-1 pr-2 text-right tabular-nums">{brl(r.empenhado)}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{brl(r.consumido)}</td>
                        <td className="py-1 pr-2 text-right font-medium tabular-nums">{brl(r.saldo)}</td>
                        <td className="py-1 text-right tabular-nums">{r.utilizacao == null ? '—' : `${r.utilizacao.toLocaleString('pt-BR')}%`}</td>
                      </>
                    ) : null}
                  </tr>
                ))}
                {data.rows.length ? (
                  <tr className="border-t-2 border-gray-300 font-semibold dark:border-gray-600">
                    <td className="py-1.5 pr-2">Total</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.aprovado)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.medido)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.pendente)}</td>
                    {withCommitments ? (
                      <>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.empenhado)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.consumido)}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{brl(data.totals.saldo)}</td>
                        <td />
                      </>
                    ) : null}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          {!data.rows.length ? <p className="py-2 text-xs text-gray-500">Nenhuma despesa no período com esses filtros.</p> : null}

          {data.rows.length ? (
            <div className="mt-3 rounded-lg bg-gray-50 p-2 text-xs dark:bg-gray-700/30" aria-label="Conferência com o painel">
              <p className="mb-1 font-semibold text-gray-700 dark:text-gray-200">Conferência: soma das linhas × cartões do painel</p>
              <ul className="max-w-xl space-y-0.5">
                {data.conferencia.map((c) => (
                  <li key={c.label} className="flex items-center justify-between gap-6 border-b border-gray-200/60 py-0.5 last:border-0 dark:border-gray-600/40">
                    <span>{c.label}</span>
                    <span className={`tabular-nums ${c.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>
                      {brl(c.linhas)} {c.ok ? '= painel ✓' : `≠ painel ${brl(c.painel)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {selected ? (
            <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Registros — {selected.label} ({selected.records.length})
                </h4>
                <button type="button" className="text-xs text-gray-500 hover:text-gray-800" onClick={() => setOpen(null)}>
                  Fechar
                </button>
              </div>
              <div className="max-h-80 overflow-auto">
                <table className="min-w-full text-xs text-gray-800 dark:text-gray-200">
                  <thead>
                    <tr className="border-b border-gray-200 text-left uppercase text-gray-500 dark:border-gray-700">
                      <th className="py-1 pr-3">Tipo</th>
                      <th className="py-1 pr-3">OS</th>
                      <th className="py-1 pr-3">Registro</th>
                      <th className="py-1 pr-3">Detalhe</th>
                      <th className="py-1 pr-3">Data</th>
                      <th className="py-1 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.records.map((x) => (
                      <tr key={`${x.kind}-${x.key}`} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1 pr-3 whitespace-nowrap">{KIND_LABEL[x.kind]}</td>
                        <td className="py-1 pr-3">
                          {x.osId && x.os != null ? (
                            <Link href={`/ponto/sistema-gestao-os?id=${x.osId}`} className="text-red-600 hover:underline">
                              {x.os}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="max-w-[20rem] py-1 pr-3"><span className="line-clamp-2">{x.title}</span></td>
                        <td className="max-w-[18rem] py-1 pr-3">{x.detail}</td>
                        <td className="py-1 pr-3 tabular-nums">{day(x.date)}</td>
                        <td className="py-1 text-right tabular-nums">{brl(x.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-right text-xs text-gray-600 dark:text-gray-300">
                Soma conferida da linha: orçamento {brl(selected.records.filter((x) => x.kind === 'ORCAMENTO').reduce((s, x) => s + (x.value ?? 0), 0))}
                {' · '}despesa {brl(selected.records.filter((x) => x.kind === 'MEDICAO').reduce((s, x) => s + (x.value ?? 0), 0))}
              </p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
