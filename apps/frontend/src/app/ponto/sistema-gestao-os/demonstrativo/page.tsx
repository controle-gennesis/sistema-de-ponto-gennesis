'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Download, Eye, ExternalLink, Search, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { CadastroListEmpty, CadastroListSummary } from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses, listTableRowClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { CARD_SURFACE_DEFAULT } from '@/lib/cardSurface';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';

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
const btnOutline =
  'flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
const td = 'px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6';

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
  const router = useRouter();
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

  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } = useRowActionMenu(rows);

  if (isLoading) return <Loading message="Montando o acompanhamento..." />;
  if (isError || !data) return <p className="text-sm text-red-600">Não foi possível carregar o acompanhamento.</p>;

  const total = rows.reduce((s, r) => s + (r.total ?? 0), 0);
  const materials = rows.reduce((s, r) => s + r.materials, 0);
  const services = rows.reduce((s, r) => s + r.services, 0);
  const measured = rows.reduce((s, r) => s + r.measured, 0);

  const stageOptions = labeledToSelectOptions(data.summary.map((s) => ({ value: s.id, label: s.label })));
  const situationOptions = labeledToSelectOptions([
    { value: 'pendentes', label: 'Com pendência' },
    { value: 'atrasadas', label: 'Atrasadas' },
    { value: 'minhas', label: 'Aguardando minha providência' },
  ]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {data.summary.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStage(stage === s.id ? '' : s.id)}
            className={`${CARD_SURFACE_DEFAULT} p-4 text-left transition-shadow hover:shadow-md ${stage === s.id ? 'ring-2 ring-red-500' : ''}`}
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

      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <ClipboardList className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Demandas</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {rows.length} {rows.length === 1 ? 'demanda' : 'demandas'}
                </p>
              </div>
            </div>
            <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <div className="w-full sm:w-52">
                <StringSingleSelectDropdown
                  value={stage}
                  onChange={setStage}
                  options={stageOptions}
                  placeholder="Todas as etapas"
                  emptyOptionLabel="Todas as etapas"
                />
              </div>
              <div className="w-full sm:w-60">
                <StringSingleSelectDropdown
                  value={quick}
                  onChange={(v) => setQuick(v as Quick)}
                  options={situationOptions}
                  placeholder="Todas as situações"
                  emptyOptionLabel="Todas as situações"
                />
              </div>
              <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Pesquisar demanda..."
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <button type="button" className={btnOutline} disabled={!rows.length} onClick={() => exportExcel(rows)}>
                <Download className="h-4 w-4 shrink-0" />
                <span>Exportar Excel</span>
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={cadastroListClasses.cardContent}>
          {!rows.length ? (
            <CadastroListEmpty icon={ClipboardList} title="Nenhuma demanda encontrada" hint="Ajuste os filtros para ver outras demandas" />
          ) : (
            <>
              <CadastroListSummary
                startItem={1}
                endItem={rows.length}
                total={rows.length}
                itemLabel="demanda"
                itemLabelPlural="demandas"
                currentPage={1}
                totalPages={1}
              />
              <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
                Orçado <strong>{brl(total)}</strong> (materiais {brl(materials)}, serviços {brl(services)}) · medido e aprovado{' '}
                <strong>{brl(measured)}</strong>
              </p>
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th scope="col" className={`${cadastroListClasses.thCenter} w-[1%]`}>OS</th>
                      <th scope="col" className={cadastroListClasses.th}>Serviço</th>
                      <th scope="col" className={cadastroListClasses.th}>Etapa Atual</th>
                      <th scope="col" className={cadastroListClasses.th}>Responsável</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Prazo</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Valor</th>
                      <th scope="col" className={cadastroListClasses.th}>Pendência</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {rows.map((r) => {
                      const open = openId === r.id;
                      return (
                        <React.Fragment key={r.id}>
                          <tr className={`${listTableRowClasses.tr} align-top`}>
                            <td className={`${cadastroListClasses.tdMono} text-center`}>#{r.number}</td>
                            <td className="max-w-[18rem] px-3 py-4 sm:px-6">
                              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{r.category}</p>
                              <p className="line-clamp-2 text-xs text-gray-500">{r.description}</p>
                            </td>
                            <td className={`${td} text-gray-900 dark:text-gray-100`}>{r.stageLabel}</td>
                            <td className={`${td} max-w-[14rem]`}>{r.responsible ?? '-'}</td>
                            <td className={`${td} whitespace-nowrap text-center ${r.overdue ? 'font-semibold !text-red-600 dark:!text-red-400' : ''}`}>
                              {day(r.dueAt)}
                              <span className="block text-xs font-normal text-gray-500">{r.overdue ? 'Atrasada' : r.dueLabel}</span>
                            </td>
                            <td className={`${td} whitespace-nowrap text-center tabular-nums`}>{r.total === null ? '-' : brl(r.total)}</td>
                            <td className="max-w-[18rem] px-3 py-4 text-xs sm:px-6">
                              {r.pending.length ? (
                                <ul className="space-y-0.5 text-amber-700 dark:text-amber-400">
                                  {r.pending.map((p) => <li key={p}>{p}</li>)}
                                </ul>
                              ) : (
                                <span className="text-gray-400">Sem pendência</span>
                              )}
                            </td>
                            <RowActionMenuCell
                              isOpen={isRowMenuOpen(r.id)}
                              onToggle={(e) => toggleRowActionMenu(r.id, e.currentTarget as HTMLButtonElement)}
                            />
                          </tr>
                          {open ? <Detail row={r} /> : null}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {rowActionMenu && rowForActionMenu && (
                <RowActionMenuPortal
                  menu={rowActionMenu}
                  onClose={closeRowActionMenu}
                  hideDefaultActions
                  extraItems={[
                    {
                      label: openId === rowForActionMenu.id ? 'Fechar Detalhes' : 'Ver Detalhes',
                      icon: <Eye className="h-4 w-4" />,
                      onClick: () => setOpenId(openId === rowForActionMenu.id ? null : rowForActionMenu.id),
                    },
                    {
                      label: 'Abrir a OS',
                      icon: <ExternalLink className="h-4 w-4" />,
                      onClick: () => router.push(`/ponto/sistema-gestao-os?id=${rowForActionMenu.id}`),
                    },
                  ]}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Detail({ row }: { row: Row }) {
  return (
    <tr className="bg-gray-50 dark:bg-gray-900/40">
      <td colSpan={8} className="space-y-4 px-3 py-4 sm:px-6">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {row.location ?? 'Sem local'} · aberta em {day(row.openedAt)} · executora: {row.provider ?? 'não definida'}
          {row.percent !== null ? ` · ${row.percent}% executado` : ''} · medido e aprovado {brl(row.measured)}
        </p>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {row.trail.map((t) => (
            <div
              key={t.step}
              className={`rounded-lg border p-3 text-xs ${
                t.done
                  ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/30'
                  : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800'
              }`}
            >
              <p className="font-semibold text-gray-900 dark:text-gray-100">{t.done ? '✓ ' : ''}{t.step}</p>
              {t.detail ? <p className="text-gray-700 dark:text-gray-300">{t.detail}</p> : null}
              {t.at ? <p className="text-gray-500">{when(t.at)}</p> : null}
              {t.by ? <p className="text-gray-500">{t.by}</p> : null}
            </div>
          ))}
        </div>
        {row.items.length ? (
          <div className="table-scroll">
            <table className={cadastroListClasses.table}>
              <thead className="border-b border-gray-200 dark:border-gray-700">
                <tr>
                  <th scope="col" className={cadastroListClasses.th}>Tipo</th>
                  <th scope="col" className={cadastroListClasses.th}>Material ou Serviço</th>
                  <th scope="col" className={cadastroListClasses.thCenter}>Qtd.</th>
                  <th scope="col" className={cadastroListClasses.thCenter}>Unitário</th>
                  <th scope="col" className={cadastroListClasses.thCenter}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {row.items.map((i, index) => (
                  <tr key={index}>
                    <td className={td}>{i.kind === 'MATERIAL' ? 'Material' : 'Serviço'}</td>
                    <td className={td}>{i.description}</td>
                    <td className={`${td} text-center tabular-nums`}>{i.quantity} {i.unit}</td>
                    <td className={`${td} text-center tabular-nums`}>{brl(i.unitPrice)}</td>
                    <td className={`${td} text-center tabular-nums`}>{brl(i.total)}</td>
                  </tr>
                ))}
                <tr className="font-semibold text-gray-900 dark:text-gray-100">
                  <td colSpan={4} className={td}>Orçamento nº {row.budgetNumber}</td>
                  <td className={`${td} text-center tabular-nums`}>{row.total === null ? '-' : brl(row.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Ainda sem itens de orçamento.</p>
        )}
        <Link className={`${btnOutline} inline-flex`} href={`/ponto/sistema-gestao-os?id=${row.id}`}>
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
            description="Acompanhe as demandas do orçamento à autorização, com etapa, responsável, prazo e pendências"
          />
          <Suspense fallback={<Loading message="Carregando..." />}>
            <Demonstrativo />
          </Suspense>
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
