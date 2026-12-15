'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';

/** Demonstrativo de acompanhamento das demandas (req 39): do orçamento até a autorização. */

type Row = {
  id: string;
  number: number;
  category: string;
  description: string;
  location: string | null;
  openedAt: string;
  provider: string | null;
  stage: string;
  stageLabel: string;
  responsible: string | null;
  mine: boolean;
  dueAt: string | null;
  dueLabel: string;
  overdue: boolean;
  pending: string[];
  budgetNumber: number | null;
  total: number | null;
  materials: number;
  services: number;
  measured: number;
  percent: number | null;
  items: Array<{ kind: string; description: string; unit: string; quantity: number; unitPrice: number; total: number }>;
  trail: Array<{ step: string; done: boolean; at: string | null; by: string | null; detail: string | null }>;
};
type Data = {
  rows: Row[];
  summary: Array<{ id: string; label: string; count: number; total: number; pending: number }>;
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const card = 'rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800';
const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700';

type Quick = '' | 'pendentes' | 'atrasadas' | 'minhas';

function exportExcel(rows: Row[]) {
  const wb = XLSX.utils.book_new();
  const stages = [...new Set(rows.map((r) => r.stageLabel))].map((label) => {
    const list = rows.filter((r) => r.stageLabel === label);
    return {
      Etapa: label,
      Demandas: list.length,
      'Valor orçado (R$)': list.reduce((s, r) => s + (r.total ?? 0), 0),
      'Com pendência': list.filter((r) => r.pending.length).length,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stages), 'Resumo');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      rows.map((r) => ({
        OS: r.number,
        Categoria: r.category,
        Descrição: r.description,
        Local: r.location ?? '',
        Etapa: r.stageLabel,
        Responsável: r.responsible ?? '',
        Prazo: r.dueAt ? day(r.dueAt) : '',
        Atrasada: r.overdue ? 'Sim' : 'Não',
        Pendência: r.pending.join('; '),
        Executora: r.provider ?? '',
        'Orçamento nº': r.budgetNumber ?? '',
        'Materiais (R$)': r.materials,
        'Serviços (R$)': r.services,
        'Total orçado (R$)': r.total ?? '',
        'Medido e aprovado (R$)': r.measured,
        '% executado': r.percent ?? '',
      }))
    ),
    'Demandas'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      rows.flatMap((r) =>
        r.items.map((i) => ({
          OS: r.number,
          Tipo: i.kind === 'MATERIAL' ? 'Material' : 'Serviço',
          Descrição: i.description,
          Unidade: i.unit,
          Quantidade: i.quantity,
          'Preço unitário (R$)': i.unitPrice,
          'Total (R$)': i.total,
        }))
      )
    ),
    'Itens'
  );
  XLSX.writeFile(wb, `acompanhamento-demandas-${new Date().toLocaleDateString('en-CA')}.xlsx`);
}

function Demonstrativo() {
  const searchParams = useSearchParams();
  const [stage, setStage] = useState('');
  const [quick, setQuick] = useState<Quick>(searchParams?.get('filtro') === 'minhas' ? 'minhas' : '');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['gestao-os-demonstrativo'],
    queryFn: async () => (await api.get('/gestao-os/demonstrativo')).data?.data as Data,
    refetchOnMount: 'always',
  });

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) =>
        (!stage || r.stage === stage) &&
        (quick !== 'pendentes' || r.pending.length > 0) &&
        (quick !== 'atrasadas' || r.overdue) &&
        (quick !== 'minhas' || (r.mine && r.pending.length > 0)) &&
        (!term ||
          `${r.number} ${r.category} ${r.description} ${r.location ?? ''} ${r.responsible ?? ''} ${r.provider ?? ''}`
            .toLowerCase()
            .includes(term))
    );
  }, [data, stage, quick, search]);

  if (isLoading) return <Loading message="Montando o demonstrativo..." />;
  if (isError || !data) return <p className="text-sm text-red-600">Não foi possível carregar o demonstrativo.</p>;

  const total = rows.reduce((s, r) => s + (r.total ?? 0), 0);
  const materials = rows.reduce((s, r) => s + r.materials, 0);
  const services = rows.reduce((s, r) => s + r.services, 0);
  const measured = rows.reduce((s, r) => s + r.measured, 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {data.summary.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStage(stage === s.id ? '' : s.id)}
            className={`${card} p-3 text-left ${stage === s.id ? 'ring-2 ring-red-500' : ''}`}
          >
            <p className="text-xs text-gray-500 dark:text-gray-400">{s.label}</p>
            <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.count}</p>
            <p className="text-xs tabular-nums text-gray-600 dark:text-gray-300">{brl(s.total)}</p>
            <p className={`text-xs ${s.pending ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>
              {s.pending} com pendência
            </p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputClass} min-w-[16rem] flex-1`}
          placeholder="Buscar por OS, serviço, local, responsável ou empresa"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className={`${inputClass} w-auto`} aria-label="Etapa" value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">Todas as etapas</option>
          {data.summary.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select className={`${inputClass} w-auto`} aria-label="Situação" value={quick} onChange={(e) => setQuick(e.target.value as Quick)}>
          <option value="">Todas as situações</option>
          <option value="pendentes">Com pendência</option>
          <option value="atrasadas">Atrasadas</option>
          <option value="minhas">Aguardando minha providência</option>
        </select>
        <button type="button" className={btnSecondary} disabled={!rows.length} onClick={() => exportExcel(rows)}>
          Exportar Excel
        </button>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-300">
        {rows.length} demanda(s) · orçado <strong>{brl(total)}</strong> (materiais {brl(materials)}, serviços {brl(services)}) · medido e
        aprovado <strong>{brl(measured)}</strong>
      </p>

      <div className={`${card} overflow-x-auto`}>
        <table className="min-w-full text-sm text-gray-800 dark:text-gray-200">
          <thead className="text-left text-xs font-semibold uppercase text-gray-500">
            <tr className="border-b border-gray-200 dark:border-gray-700">
              <th className="px-3 py-2">OS</th>
              <th className="px-3 py-2">Serviço</th>
              <th className="px-3 py-2">Etapa atual</th>
              <th className="px-3 py-2">Responsável</th>
              <th className="px-3 py-2">Prazo</th>
              <th className="px-3 py-2 text-right">Valor</th>
              <th className="px-3 py-2">Pendência</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-500">Nenhuma demanda com esses filtros.</td></tr>
            ) : null}
            {rows.map((r) => {
              const open = openId === r.id;
              return (
                <React.Fragment key={r.id}>
                  <tr className="border-b border-gray-100 align-top dark:border-gray-700">
                    <td className="px-3 py-2 font-semibold tabular-nums">#{r.number}</td>
                    <td className="max-w-[18rem] px-3 py-2">
                      <p className="font-medium">{r.category}</p>
                      <p className="line-clamp-2 text-xs text-gray-500">{r.description}</p>
                    </td>
                    <td className="px-3 py-2">{r.stageLabel}</td>
                    <td className="max-w-[14rem] px-3 py-2 text-xs">{r.responsible ?? '—'}</td>
                    <td className={`px-3 py-2 text-xs ${r.overdue ? 'font-semibold text-red-600 dark:text-red-400' : ''}`}>
                      {day(r.dueAt)}
                      <span className="block font-normal text-gray-500">{r.overdue ? 'Atrasada' : r.dueLabel}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.total === null ? '—' : brl(r.total)}</td>
                    <td className="max-w-[18rem] px-3 py-2 text-xs">
                      {r.pending.length ? (
                        <ul className="space-y-0.5 text-amber-700 dark:text-amber-400">
                          {r.pending.map((p) => <li key={p}>{p}</li>)}
                        </ul>
                      ) : (
                        <span className="text-gray-400">Sem pendência</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" className={btnSecondary} onClick={() => setOpenId(open ? null : r.id)}>
                        {open ? 'Fechar' : 'Ver'}
                      </button>
                    </td>
                  </tr>
                  {open ? <Detail row={r} /> : null}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Detail({ row }: { row: Row }) {
  return (
    <tr className="border-b border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/40">
      <td colSpan={8} className="space-y-3 px-3 py-3">
        <p className="text-xs text-gray-600 dark:text-gray-300">
          {row.location ?? 'Sem local'} · aberta em {day(row.openedAt)} · executora: {row.provider ?? 'não definida'}
          {row.percent !== null ? ` · ${row.percent}% executado` : ''} · medido e aprovado {brl(row.measured)}
        </p>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {row.trail.map((t) => (
            <div
              key={t.step}
              className={`rounded-lg border p-2 text-xs ${
                t.done
                  ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/30'
                  : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'
              }`}
            >
              <p className="font-semibold">{t.done ? '✓ ' : ''}{t.step}</p>
              {t.detail ? <p>{t.detail}</p> : null}
              {t.at ? <p className="text-gray-500">{when(t.at)}</p> : null}
              {t.by ? <p className="text-gray-500">{t.by}</p> : null}
            </div>
          ))}
        </div>
        {row.items.length ? (
          <table className="min-w-full text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-left uppercase text-gray-500 dark:border-gray-700">
                <th className="py-1 pr-3">Tipo</th>
                <th className="py-1 pr-3">Material ou serviço</th>
                <th className="py-1 pr-3">Qtd.</th>
                <th className="py-1 pr-3 text-right">Unitário</th>
                <th className="py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {row.items.map((i, index) => (
                <tr key={index} className="border-b border-gray-100 dark:border-gray-800">
                  <td className="py-1 pr-3">{i.kind === 'MATERIAL' ? 'Material' : 'Serviço'}</td>
                  <td className="py-1 pr-3">{i.description}</td>
                  <td className="py-1 pr-3 tabular-nums">{i.quantity} {i.unit}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{brl(i.unitPrice)}</td>
                  <td className="py-1 text-right tabular-nums">{brl(i.total)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td colSpan={4} className="py-1">Orçamento nº {row.budgetNumber}</td>
                <td className="py-1 text-right tabular-nums">{row.total === null ? '—' : brl(row.total)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="text-xs text-gray-500">Ainda sem itens de orçamento.</p>
        )}
        <Link className={`${btnSecondary} inline-block`} href={`/ponto/sistema-gestao-os?id=${row.id}`}>
          Abrir a OS
        </Link>
      </td>
    </tr>
  );
}

export default function DemonstrativoPage() {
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
    <ProtectedRoute route="/ponto/sistema-gestao-os/demonstrativo">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Acompanhamento de Demandas"
            description="Do orçamento à autorização: etapa atual, responsável, prazo, pendências e valores de cada OS."
          />
          <Suspense fallback={<Loading message="Carregando..." />}>
            <Demonstrativo />
          </Suspense>
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
