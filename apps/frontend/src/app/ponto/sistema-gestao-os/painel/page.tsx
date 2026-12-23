'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { ClipboardList, Download, Filter, Wallet } from 'lucide-react';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { PainelGraficos, type Commitment, type Month } from './PainelGraficos';
import { RelatoriosTabs } from './RelatoriosTabs';
import { PainelDespesas } from './PainelDespesas';

/** Painel operacional e financeiro (req 40): filtros, comparação com o período anterior e os registros por trás de cada número. */

type Format = 'int' | 'money' | 'hours' | 'percent';
type Rec = { key: string; osId: string | null; os: number | null; title: string; detail: string; date: string | null; value: number | null };
type Indicator = {
  id: string;
  group: 'OPERACIONAL' | 'FINANCEIRO';
  label: string;
  hint: string;
  format: Format;
  value: number | null;
  previous: number | null;
  records: Rec[];
};
type Option = { id: string; name: string };
type Breakdown = { id: string; name: string; os: number; late: number; budgeted: number; measured: number };
type Data = {
  period: { from: string; to: string; previousFrom: string; previousTo: string; days: number };
  options: Record<'units' | 'costCenters' | 'contracts' | 'buildings' | 'providers' | 'statuses', Option[]>;
  indicators: Indicator[];
  byStatus: Array<Option & { count: number }>;
  byProvider: Breakdown[];
  byBuilding: Breakdown[];
  months: Month[];
  commitmentUse: Commitment[];
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '-');
const show = (format: Format, v: number | null) =>
  v === null ? '-' : format === 'money' ? brl(v) : format === 'percent' ? `${num(v)}%` : format === 'hours' ? `${num(v)} h` : num(v);
const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const daysAgo = (n: number) => ymd(new Date(Date.now() - n * 86400000));

const card = 'rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800';
const inputClass =
  'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const btnSecondary =
  'inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
const btnSoft =
  'inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
const RANGE_ACTIVE = '!border-red-300 !bg-red-50 !text-red-700 dark:!border-red-800/60 dark:!bg-red-950/30 dark:!text-red-300';

const FILTERS = [
  ['unitId', 'Unidade', 'units'],
  ['costCenterId', 'Centro de custo', 'costCenters'],
  ['contractId', 'Contrato', 'contracts'],
  ['buildingId', 'Imóvel', 'buildings'],
  ['providerId', 'Empresa executora', 'providers'],
  ['status', 'Situação da OS', 'statuses'],
] as const;

type Filters = Record<string, string>;

/** Variação contra o período anterior; em percentuais, a diferença em pontos. */
function variation(i: Indicator) {
  if (i.value === null || i.previous === null) return 'Sem base de comparação';
  const diff = i.value - i.previous;
  if (diff === 0) return `Igual ao anterior (${show(i.format, i.previous)})`;
  const arrow = diff > 0 ? '▲' : '▼';
  if (i.format === 'percent') return `${arrow} ${num(Math.abs(diff))} pontos (antes ${show(i.format, i.previous)})`;
  if (i.previous === 0) return `${arrow} antes ${show(i.format, 0)}`;
  return `${arrow} ${num(Math.abs((diff / i.previous) * 100))}% (antes ${show(i.format, i.previous)})`;
}

/** Para onde a variação é boa; os demais (valores e volume) só são destacados, sem julgar. */
const UP_IS_GOOD = ['concluidas', 'no_prazo'];
const UP_IS_BAD = ['em_aberto', 'atrasadas', 'tempo_medio', 'inconformidades', 'inconformidades_abertas', 'medicoes_pendentes'];

/** Variação relevante: 20% ou mais (ou 20 pontos, nos percentuais) sobre um período anterior com dados. */
function highlight(i: Indicator) {
  if (i.value === null || i.previous === null || i.previous === 0) return null;
  const diff = i.value - i.previous;
  const size = i.format === 'percent' ? Math.abs(diff) : Math.abs((diff / i.previous) * 100);
  if (size < 20) return null;
  const good = UP_IS_GOOD.includes(i.id) ? diff > 0 : UP_IS_BAD.includes(i.id) ? diff < 0 : null;
  if (good === null) return { label: 'Variação relevante', className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' };
  return good
    ? { label: '✓ Melhorou', className: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' }
    : { label: '! Piorou', className: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300' };
}

function totalLabel(i: Indicator) {
  const n = `${i.records.length} registro(s)`;
  if (i.format === 'money') return `${n} · soma ${brl(i.records.reduce((s, r) => s + (r.value ?? 0), 0))}`;
  if (i.format === 'hours') return `${n} · média ${show(i.format, i.value)}`;
  if (i.id === 'no_prazo') return `${n} · ${i.records.filter((r) => r.value === 100).length} no prazo (${show(i.format, i.value)})`;
  if (i.id === 'utilizacao') return `${n} · ${show(i.format, i.value)} do empenhado já usado`;
  return n;
}

/** Valor mostrado em cada linha da lista (indicadores de quantidade não têm). */
function rowValue(i: Indicator, r: Rec) {
  if (r.value === null || i.id === 'no_prazo') return null;
  return i.format === 'hours' ? `${num(r.value)} h` : brl(r.value);
}

function exportExcel(data: Data, selected: Indicator | null, description: string) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.indicators.map((i) => ({
        Grupo: i.group === 'OPERACIONAL' ? 'Operacional' : 'Financeiro',
        Indicador: i.label,
        'Período atual': i.value ?? '',
        'Período anterior': i.previous ?? '',
        Critério: i.hint,
      }))
    ),
    'Indicadores'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['Filtros', description],
      ['Período', `${day(data.period.from)} a ${day(data.period.to)}`],
      ['Comparado com', `${day(data.period.previousFrom)} a ${day(data.period.previousTo)}`],
    ]),
    'Filtros'
  );
  for (const i of selected ? [selected] : data.indicators) {
    if (!i.records.length) continue;
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        i.records.map((r) => ({ OS: r.os ?? '', Registro: r.title, Detalhe: r.detail, Data: day(r.date), Valor: r.value ?? '' }))
      ),
      i.label.replace(/[\\/?*[\]:()]/g, '').slice(0, 31)
    );
  }
  XLSX.writeFile(wb, `painel-indicadores-${ymd(new Date())}.xlsx`);
}

function BreakdownTable({ title, rows, onPick }: { title: string; rows: Breakdown[]; onPick: (id: string) => void }) {
  return (
    <div className={`${card} overflow-x-auto p-3`}>
      <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
      {rows.length ? (
        <table className="min-w-full text-xs text-gray-800 dark:text-gray-200">
          <thead>
            <tr className="border-b border-gray-200 text-left uppercase text-gray-500 dark:border-gray-700">
              <th className="py-1 pr-2">Nome</th>
              <th className="py-1 pr-2 text-right">OS</th>
              <th className="py-1 pr-2 text-right">Atrasadas</th>
              <th className="py-1 pr-2 text-right">Orçado</th>
              <th className="py-1 text-right">Medido</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-1 pr-2">
                  <button type="button" className="text-left underline decoration-dotted hover:text-red-600" onClick={() => onPick(r.id)}>
                    {r.name}
                  </button>
                </td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.os}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.late}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{brl(r.budgeted)}</td>
                <td className="py-1 text-right tabular-nums">{brl(r.measured)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-xs text-gray-500">Nada no período com esses filtros.</p>
      )}
    </div>
  );
}

function Painel() {
  const [filters, setFilters] = useState<Filters>({ from: daysAgo(29), to: daysAgo(0) });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isError, isFetching, error } = useQuery({
    queryKey: ['gestao-os-painel', filters],
    queryFn: async () => (await api.get('/gestao-os/painel', { params: filters })).data?.data as Data,
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
  });

  const set = (key: string, value: string) =>
    setFilters((f) => {
      const next = { ...f, [key]: value };
      if (!value) delete next[key];
      return next;
    });
  const open = (id: string) => {
    setSelectedId(id === selectedId ? null : id);
    setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  if (isLoading) return <Loading message="Calculando os indicadores..." />;
  if (isError || !data) {
    const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
    return <p className="text-sm text-red-600">{message || 'Não foi possível carregar o painel.'}</p>;
  }

  const selected = data.indicators.find((i) => i.id === selectedId) ?? null;
  const maxStatus = Math.max(1, ...data.byStatus.map((s) => s.count));
  const description =
    FILTERS.map(([key, label, options]) => {
      const name = data.options[options].find((o) => o.id === filters[key])?.name;
      return name ? `${label}: ${name}` : null;
    })
      .filter(Boolean)
      .join(' · ') || 'Sem filtros além do período';

  return (
    <>
      <div className={`${card} p-5`}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-red-100 p-2.5 dark:bg-red-900/30">
              <Filter className="h-5 w-5 text-red-600 dark:text-red-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Filtros</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Período e recortes dos indicadores</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btnSecondary} onClick={() => setFilters((f) => ({ from: f.from, to: f.to }))}>
              Limpar filtros
            </button>
            <button type="button" className={btnSoft} onClick={() => exportExcel(data, selected, description)}>
              <Download className="h-4 w-4" />
              Exportar Excel
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <label className={labelClass}>De</label>
            <input type="date" className={inputClass} value={filters.from} max={filters.to} onChange={(e) => e.target.value && set('from', e.target.value)} />
          </div>
          <div className="w-44">
            <label className={labelClass}>Até</label>
            <input type="date" className={inputClass} value={filters.to} min={filters.from} onChange={(e) => e.target.value && set('to', e.target.value)} />
          </div>
          {([
            ['7 dias', daysAgo(6)],
            ['30 dias', daysAgo(29)],
            ['90 dias', daysAgo(89)],
            ['Este ano', `${new Date().getFullYear()}-01-01`],
          ] as const).map(([label, from]) => (
            <button
              key={label}
              type="button"
              className={`${btnSecondary} ${filters.from === from && filters.to === daysAgo(0) ? RANGE_ACTIVE : ''}`}
              onClick={() => setFilters((f) => ({ ...f, from, to: daysAgo(0) }))}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {FILTERS.map(([key, label, options]) => (
            <div key={key}>
              <label className={labelClass}>{label}</label>
              <StringSingleSelectDropdown
                value={filters[key] ?? ''}
                onChange={(v) => set(key, v)}
                options={labeledToSelectOptions([
                  { value: '', label: 'Todos' },
                  ...data.options[options].map((o) => ({ value: o.id, label: o.name })),
                ])}
                allowEmpty={false}
              />
            </div>
          ))}
        </div>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-300">
        {day(data.period.from)} a {day(data.period.to)}, comparado com {day(data.period.previousFrom)} a {day(data.period.previousTo)}
        {isFetching ? ' · atualizando...' : ''}. Clique em um número para ver os registros. Variações de 20% ou mais aparecem marcadas.
      </p>

      {([['OPERACIONAL', 'Operacional'], ['FINANCEIRO', 'Financeiro']] as const).map(([group, title]) => (
        <section key={group} className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
            <span className="rounded-lg bg-red-100 p-1.5 dark:bg-red-900/30">
              {group === 'OPERACIONAL' ? (
                <ClipboardList className="h-4 w-4 text-red-600 dark:text-red-400" />
              ) : (
                <Wallet className="h-4 w-4 text-red-600 dark:text-red-400" />
              )}
            </span>
            {title}
          </h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {data.indicators.filter((i) => i.group === group).map((i) => (
              <button
                key={i.id}
                type="button"
                title={i.hint}
                onClick={() => open(i.id)}
                className={`${card} p-4 text-left transition-colors hover:border-red-300 ${selectedId === i.id ? 'ring-2 ring-red-500' : ''}`}
              >
                <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{i.label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{i.value === null ? '-' : <AnimatedNumber value={i.value} format={(n) => show(i.format, n)} />}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300">{variation(i)}</p>
                {highlight(i) ? (
                  <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${highlight(i)!.className}`}>
                    {highlight(i)!.label}
                  </span>
                ) : null}
                <p className="mt-1 text-xs text-gray-400">{i.hint}</p>
              </button>
            ))}
          </div>
        </section>
      ))}

      <div ref={listRef}>
        {selected ? (
          <div className={`${card} overflow-x-auto p-3`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{selected.label}: registros</h3>
                <p className="text-xs text-gray-500">{totalLabel(selected)} · {selected.hint}</p>
              </div>
              <button type="button" className={btnSecondary} onClick={() => setSelectedId(null)}>Fechar</button>
            </div>
            {selected.records.length ? (
              <table className="min-w-full text-sm text-gray-800 dark:text-gray-200">
                <thead className="text-left text-xs font-semibold uppercase text-gray-500">
                  <tr className="border-b border-gray-200 dark:border-gray-700">
                    <th className="py-1 pr-3">OS</th>
                    <th className="py-1 pr-3">Registro</th>
                    <th className="py-1 pr-3">Detalhe</th>
                    <th className="py-1 pr-3">Data</th>
                    <th className="py-1 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.records.map((r) => (
                    <tr key={`${selected.id}-${r.key}`} className="border-b border-gray-100 align-top dark:border-gray-800">
                      <td className="py-1 pr-3 font-semibold">
                        {r.osId ? (
                          <Link className="underline hover:text-red-600" href={`/ponto/sistema-gestao-os?id=${r.osId}`}>#{r.os}</Link>
                        ) : '-'}
                      </td>
                      <td className="max-w-[22rem] py-1 pr-3"><span className="line-clamp-2">{r.title}</span></td>
                      <td className="max-w-[22rem] py-1 pr-3 text-xs">{r.detail}</td>
                      <td className="py-1 pr-3 tabular-nums">{day(r.date)}</td>
                      <td className="py-1 text-right tabular-nums">{rowValue(selected, r) ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-gray-500">Nenhum registro neste período com esses filtros.</p>
            )}
          </div>
        ) : null}
      </div>

      <PainelGraficos
        months={data.months}
        commitments={data.commitmentUse}
        onPickMonth={(m) => setFilters((f) => ({ ...f, from: m.from, to: m.to }))}
      />

      <PainelDespesas filters={filters} />

      <div className={`${card} p-3`}>
        <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">OS abertas no período por situação</h3>
        {data.byStatus.length ? (
          <div className="space-y-1">
            {data.byStatus.map((s) => (
              <button key={s.id} type="button" className="flex w-full items-center gap-2 text-left text-xs text-gray-700 dark:text-gray-200" onClick={() => set('status', filters.status === s.id ? '' : s.id)}>
                <span className="w-44 shrink-0">{s.name}</span>
                <span className="h-3 rounded bg-red-500" style={{ width: `${(s.count / maxStatus) * 60}%` }} />
                <span className="tabular-nums">{s.count}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-500">Nenhuma OS aberta no período com esses filtros.</p>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <BreakdownTable title="Por empresa executora" rows={data.byProvider} onPick={(id) => set('providerId', id)} />
        <BreakdownTable title="Por imóvel" rows={data.byBuilding} onPick={(id) => set('buildingId', id)} />
      </div>
    </>
  );
}

export default function PainelPage() {
  const router = useRouter();
  const { data: userData, isLoading } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  if (isLoading) return <Loading message="Carregando..." fullScreen size="lg" />;

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/painel">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Relatórios e Análises"
            description="Consulte indicadores, relatórios, previsões e documentos das ordens de serviço."
          />
          <RelatoriosTabs current="painel" />
          <Painel />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
