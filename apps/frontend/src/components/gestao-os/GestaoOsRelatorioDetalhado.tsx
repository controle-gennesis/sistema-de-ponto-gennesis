'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '@/lib/api';

/**
 * Relatório detalhado e consolidado (req 38): o servidor monta colunas, linhas, consolidado e critérios;
 * a tela mostra e o Excel grava exatamente esses mesmos dados.
 */

type ColType = 'text' | 'number' | 'money' | 'date';
type Column = { key: string; label: string; type: ColType };
type Cell = string | number | null;
type Table = { columns: Column[]; rows: Array<Record<string, Cell>> };
type Report = {
  tipo: Tipo;
  title: string;
  generatedAt: string;
  criteria: Array<{ label: string; value: string }>;
  note: string;
  detail: Table;
  summary: Table;
  truncated: boolean;
  facets: Record<'situacoes' | 'credenciadas' | 'unidades' | 'centrosCusto', Array<{ value: string; label: string }>>;
};
type Tipo = 'chamados' | 'medicoes' | 'credenciadas';

const TIPOS: Array<{ id: Tipo; label: string }> = [
  { id: 'chamados', label: 'Chamados e OS' },
  { id: 'medicoes', label: 'Medições' },
  { id: 'credenciadas', label: 'Empresas credenciadas' },
];

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
function show(value: Cell, type: ColType): string {
  if (value === null || value === undefined || value === '') return '—';
  if (type === 'money') return brl(Number(value));
  if (type === 'date') return String(value).split('-').reverse().join('/');
  if (type === 'number') return Number(value).toLocaleString('pt-BR');
  return String(value);
}

/** Planilha editável: valores e datas em células de verdade (dá para somar e filtrar), com o mesmo formato da tela. */
function toSheet(table: Table) {
  const header = table.columns.map((c) => c.label);
  const shown = table.rows.map((r) => table.columns.map((c) => show(r[c.key] ?? null, c.type)));
  const ws = XLSX.utils.aoa_to_sheet([header, ...shown]);
  table.rows.forEach((r, ri) => {
    table.columns.forEach((c, ci) => {
      const v = r[c.key];
      if (v === null || v === undefined || v === '') return;
      const ref = XLSX.utils.encode_cell({ r: ri + 1, c: ci });
      if (c.type === 'money') ws[ref] = { t: 'n', v: Number(v), z: '"R$" #,##0.00' };
      else if (c.type === 'number') ws[ref] = { t: 'n', v: Number(v), z: '#,##0' };
      else if (c.type === 'date') {
        const [y, m, d] = String(v).split('-').map(Number);
        ws[ref] = { t: 'n', v: Math.round(Date.UTC(y, m - 1, d) / 86400000) + 25569, z: 'dd/mm/yyyy' };
      }
    });
  });
  ws['!cols'] = table.columns.map((c, i) => ({
    wch: Math.min(60, Math.max(c.label.length, ...shown.map((row) => String(row[i]).length), 8) + 2),
  }));
  return ws;
}

function exportExcel(report: Report) {
  const wb = XLSX.utils.book_new();
  const meta = [
    [report.title],
    ['Gerado em', new Date(report.generatedAt).toLocaleString('pt-BR')],
    [],
    ['Critérios utilizados'],
    ...report.criteria.map((c) => [c.label, c.value]),
    [],
    [report.note],
    ['Registros no detalhado', report.detail.rows.length],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(meta), 'Critérios');
  XLSX.utils.book_append_sheet(wb, toSheet(report.detail), 'Detalhado');
  XLSX.utils.book_append_sheet(wb, toSheet(report.summary), 'Consolidado');
  XLSX.writeFile(wb, `relatorio-${report.tipo}-${new Date().toLocaleDateString('en-CA')}.xlsx`);
}

function DataTable({ table, label }: { table: Table; label: string }) {
  if (!table.rows.length) {
    return <p className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-600">Nenhum registro com esses critérios.</p>;
  }
  return (
    <div className="max-h-[28rem] overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
      <table className="min-w-full text-sm text-gray-800 dark:text-gray-200" aria-label={label}>
        <thead className="sticky top-0 bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500 dark:bg-gray-800">
          <tr>
            {table.columns.map((c) => (
              <th key={c.key} className={`px-3 py-2 whitespace-nowrap ${c.type === 'money' || c.type === 'number' ? 'text-right' : ''}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className="border-t border-gray-100 dark:border-gray-700">
              {table.columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-2 ${c.type === 'money' || c.type === 'number' ? 'text-right tabular-nums' : ''} ${
                    c.key === 'descricao' ? 'min-w-[16rem]' : 'whitespace-nowrap'
                  }`}
                >
                  {show(r[c.key] ?? null, c.type)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GestaoOsRelatorioDetalhado({ params }: { params: Record<string, string | undefined> }) {
  const [tipo, setTipo] = useState<Tipo>('chamados');
  const [extra, setExtra] = useState({ status: '', providerId: '', unitId: '', costCenterId: '' });
  const extraParams = Object.fromEntries(Object.entries(extra).filter(([, v]) => v));
  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ['gestao-os-relatorio-detalhado', tipo, params, extra],
    queryFn: async () =>
      (await api.get('/gestao-os/reports/detalhado', { params: { ...params, ...extraParams, tipo } })).data?.data as Report,
    placeholderData: (prev) => prev,
  });
  const selectClass =
    'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
  const filterSelect = (key: keyof typeof extra, label: string, all: string, options: Array<{ value: string; label: string }> = []) => (
    <select
      className={selectClass}
      aria-label={label}
      value={extra[key]}
      onChange={(e) => setExtra((x) => ({ ...x, [key]: e.target.value }))}
    >
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800" aria-label="Relatório detalhado">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Relatório detalhado e consolidado</h3>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Usa os filtros acima. O Excel exportado traz exatamente o que aparece aqui.
          </p>
        </div>
        <button
          type="button"
          disabled={!data}
          onClick={() => data && exportExcel(data)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Exportar Excel
        </button>
      </div>

      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Tipo de relatório">
        {TIPOS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tipo === t.id}
            onClick={() => setTipo(t.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              tipo === t.id
                ? 'bg-red-50 text-red-700 ring-1 ring-red-300 dark:bg-red-950/30 dark:text-red-300'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {data ? (
        <div className="flex flex-wrap items-center gap-2">
          {filterSelect('status', 'Situação da OS', 'Todas as situações', data.facets.situacoes)}
          {filterSelect('providerId', 'Credenciada', 'Todas as credenciadas', data.facets.credenciadas)}
          {filterSelect('unitId', 'Unidade', 'Todas as unidades', data.facets.unidades)}
          {filterSelect('costCenterId', 'Centro de custo', 'Todos os centros de custo', data.facets.centrosCusto)}
          {Object.values(extra).some(Boolean) ? (
            <button
              type="button"
              className="text-sm font-semibold text-red-600 hover:underline"
              onClick={() => setExtra({ status: '', providerId: '', unitId: '', costCenterId: '' })}
            >
              Limpar
            </button>
          ) : null}
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-gray-500">Montando o relatório...</p>
      ) : isError || !data ? (
        <p className="text-sm text-red-600">Não foi possível montar o relatório.</p>
      ) : (
        <>
          <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700 dark:bg-gray-900/40 dark:text-gray-300" data-relatorio-criterios>
            <p className="font-semibold">
              {data.title}
              {isFetching ? ' · atualizando…' : ''}
            </p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
              {data.criteria.map((c) => (
                <span key={c.label}>
                  <span className="text-gray-500">{c.label}:</span> <strong>{c.value}</strong>
                </span>
              ))}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              {data.note} Gerado em {new Date(data.generatedAt).toLocaleString('pt-BR')}.
              {data.truncated ? ' Mostrando os 5.000 registros mais recentes.' : ''}
            </p>
          </div>
          <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
            Detalhado <span className="font-normal text-gray-500" data-relatorio-linhas={data.detail.rows.length}>({data.detail.rows.length} registro(s))</span>
          </h4>
          <DataTable table={data.detail} label="Detalhado" />
          <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Consolidado</h4>
          <DataTable table={data.summary} label="Consolidado" />
        </>
      )}
    </section>
  );
}
