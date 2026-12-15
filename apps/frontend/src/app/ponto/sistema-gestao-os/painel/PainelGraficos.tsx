'use client';

import React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** Gráficos do painel (req 40). Uma escala por gráfico; a tabela abaixo de cada um repete os valores. */

export type Month = { month: string; from: string; to: string; opened: number; concluded: number; budgeted: number; measured: number };
export type Commitment = { id: string; label: string; total: number; balance: number };

const card = 'rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800';
// Duas séries fixas (azul e laranja), validadas para daltonismo nos temas claro e escuro.
const colors = '[--s1:#2a78d6] [--s2:#eb6834] dark:[--s1:#3987e5] dark:[--s2:#d95926]';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const short = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(v));
const monthLabel = (m: string) => `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m.slice(5)) - 1]}/${m.slice(2, 4)}`;

function MonthlyChart({
  title,
  data,
  series,
  money,
  onPick,
}: {
  title: string;
  data: Month[];
  series: Array<{ key: 'opened' | 'concluded' | 'budgeted' | 'measured'; name: string }>;
  money?: boolean;
  onPick: (month: Month) => void;
}) {
  const format = (v: number) => (money ? brl(v) : String(v));
  return (
    <div className={`${card} ${colors}`}>
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
      <p className="mb-2 text-xs text-gray-500">Últimos 6 meses até a data final, com os demais filtros. Clique num mês para filtrar.</p>
      <div className="h-56 w-full text-gray-500">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.15} />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} tickFormatter={short} tick={{ fill: 'currentColor', fontSize: 11 }} tickLine={false} axisLine={false} width={52} />
            <Tooltip
              cursor={{ fill: 'currentColor', fillOpacity: 0.08 }}
              labelFormatter={(m) => monthLabel(String(m))}
              formatter={(v, name) => [format(Number(v)), name]}
              contentStyle={{ borderRadius: 8, fontSize: 12, color: '#111827' }}
            />
            <Legend itemSorter={null} iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span className="text-gray-600 dark:text-gray-300">{v}</span>} />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.name}
                fill={`var(--s${i + 1})`}
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
                cursor="pointer"
                isAnimationActive={false}
                onClick={(_: unknown, index: number) => data[index] && onPick(data[index])}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-1 text-xs text-gray-600 dark:text-gray-300">
        <summary className="cursor-pointer">Ver em tabela</summary>
        <table className="mt-1 min-w-full">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="py-0.5 pr-2">Mês</th>
              {series.map((s) => <th key={s.key} className="py-0.5 pr-2 text-right">{s.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.map((m) => (
              <tr key={m.month}>
                <td className="py-0.5 pr-2">{monthLabel(m.month)}</td>
                {series.map((s) => <td key={s.key} className="py-0.5 pr-2 text-right tabular-nums">{format(m[s.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function CommitmentUse({ list }: { list: Commitment[] }) {
  return (
    <div className={`${card} ${colors}`}>
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Quanto de cada empenho já foi usado</h3>
      <p className="mb-2 text-xs text-gray-500">Posição no fim do período. A barra cheia é o valor empenhado.</p>
      {list.length ? (
        <div className="space-y-3">
          {list.map((c) => {
            const used = c.total - c.balance;
            const percent = c.total > 0 ? Math.min(100, Math.max(0, (used / c.total) * 100)) : 0;
            return (
              <div key={c.id} title={`${c.label}: usado ${brl(used)} de ${brl(c.total)}`}>
                <div className="flex flex-wrap justify-between gap-2 text-xs text-gray-700 dark:text-gray-200">
                  <span>{c.label}</span>
                  <span className="tabular-nums">
                    {percent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · usado {brl(used)} de {brl(c.total)} · saldo {brl(c.balance)}
                  </span>
                </div>
                <div className="mt-1 h-3 w-full overflow-hidden rounded bg-gray-200 dark:bg-gray-700">
                  <div className="h-full rounded-r bg-[var(--s1)]" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-gray-500">Nenhum empenho com esses filtros.</p>
      )}
    </div>
  );
}

export function PainelGraficos({ months, commitments, onPickMonth }: { months: Month[]; commitments: Commitment[]; onPickMonth: (m: Month) => void }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <MonthlyChart
          title="Valor orçado e despesas por mês"
          data={months}
          money
          onPick={onPickMonth}
          series={[{ key: 'budgeted', name: 'Orçado' }, { key: 'measured', name: 'Despesas' }]}
        />
        <MonthlyChart
          title="OS abertas e concluídas por mês"
          data={months}
          onPick={onPickMonth}
          series={[{ key: 'opened', name: 'Abertas' }, { key: 'concluded', name: 'Concluídas' }]}
        />
      </div>
      <CommitmentUse list={commitments} />
    </div>
  );
}
