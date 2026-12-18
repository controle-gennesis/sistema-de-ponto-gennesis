'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileSearch, FileText, Lock } from 'lucide-react';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { RelatoriosTabs } from '../painel/RelatoriosTabs';
import { GestaoOsAssinaturasButton, signatureKey, useSignatureCounts } from '@/components/gestao-os/GestaoOsAssinaturas';
import { GestaoOsQuantitativosButton, canExtractQuantities } from '@/components/gestao-os/GestaoOsQuantitativos';
import { GestaoOsFileViewerModal, canViewFile } from '@/components/gestao-os/GestaoOsFileViewer';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

/** Acervo digital das OS (POC 2.9, req 31 e 33): todos os documentos num só lugar, com filtros combinados. */

type Item = {
  id: string;
  source: 'OS' | 'EXECUCAO' | 'ORCAMENTO' | 'PROPOSTA' | 'IMOVEL';
  tipo: string;
  tipoLabel: string;
  name: string;
  url: string;
  mimeType: string | null;
  osId: string | null;
  osNumber: number | null;
  processo: string | null;
  buildingId: string | null;
  buildingName: string | null;
  unitId: string | null;
  unitName: string | null;
  providerId: string | null;
  providerName: string | null;
  responsavel: string | null;
  at: string | null;
  restricted: boolean;
  canOpen: boolean;
};
type Option = { value: string; label: string };
type Data = {
  items: Item[];
  total: number;
  page: number;
  pages: number;
  pageSize: number;
  totalAll: number;
  truncated: boolean;
  facets: { tipos: Option[]; imoveis: Option[]; unidades: Option[]; credenciadas: Option[] };
};
type Filters = {
  q: string;
  os: string;
  buildingId: string;
  unitId: string;
  providerId: string;
  tipo: string;
  responsavel: string;
  from: string;
  to: string;
};
type GroupBy = '' | 'os' | 'tipo';

const EMPTY: Filters = { q: '', os: '', buildingId: '', unitId: '', providerId: '', tipo: '', responsavel: '', from: '', to: '' };
const card = 'rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800';
const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700';
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Row({ it, onView, signCount }: { it: Item; onView: (it: Item) => void; signCount?: number }) {
  const origin = it.osId ? `/ponto/sistema-gestao-os?id=${it.osId}` : '/ponto/sistema-gestao-os/locais';
  return (
    <tr className="border-b border-gray-100 align-top last:border-0 dark:border-gray-700">
      <td className="px-3 py-2">
        <div className="flex items-start gap-2">
          {it.canOpen ? (
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          ) : (
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
          )}
          <div className="min-w-0">
            <p className={`break-words font-medium ${it.canOpen ? 'text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>
              {it.name}
            </p>
            {it.restricted && it.canOpen ? (
              <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-gray-500">
                <Lock className="h-3 w-3" /> Restrito
              </span>
            ) : null}
          </div>
        </div>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{it.tipoLabel}</td>
      <td className="px-3 py-2 whitespace-nowrap">{it.osNumber ? `OS ${it.osNumber}` : '—'}</td>
      <td className="px-3 py-2">
        <p>{it.buildingName ?? '—'}</p>
        {it.unitName ? <p className="text-xs text-gray-500">{it.unitName}</p> : null}
      </td>
      <td className="px-3 py-2">{it.providerName ?? '—'}</td>
      <td className="px-3 py-2">{it.processo ?? '—'}</td>
      <td className="px-3 py-2">{it.responsavel ?? '—'}</td>
      <td className="px-3 py-2 whitespace-nowrap">{when(it.at)}</td>
      <td className="px-3 py-2">
        <div className="flex items-center justify-end gap-1">
          {it.canOpen && canViewFile(null, it.url) ? (
            <button
              type="button"
              title="Visualizar no sistema"
              aria-label={`Visualizar ${it.name}`}
              onClick={() => onView(it)}
              className="rounded p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <FileSearch className="h-5 w-5" />
            </button>
          ) : null}
          {it.canOpen && it.url ? (
            <a
              href={resolveApiMediaUrl(it.url)}
              target="_blank"
              rel="noreferrer"
              title="Abrir o arquivo"
              className="rounded p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              <FileText className="h-5 w-5" />
            </a>
          ) : null}
          {it.canOpen && it.url && canExtractQuantities(it.name, it.url) ? <GestaoOsQuantitativosButton url={it.url} name={it.name} /> : null}
          {it.canOpen && it.url ? (
            <GestaoOsAssinaturasButton
              url={it.url}
              name={it.name}
              documentId={it.id.startsWith('doc:') ? it.id.slice(4) : null}
              count={signCount}
            />
          ) : null}
          <Link
            href={origin}
            title={it.osId ? 'Ir para a OS de origem' : 'Ir para os locais (imóvel)'}
            className="rounded p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            <ExternalLink className="h-5 w-5" />
          </Link>
        </div>
      </td>
    </tr>
  );
}

function Acervo() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [groupBy, setGroupBy] = useState<GroupBy>('');
  const [viewing, setViewing] = useState<Item | null>(null);

  const debounced = useDebounced(filters, 400);
  const activeCount = Object.values(filters).filter(Boolean).length;
  const set = (key: keyof Filters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };

  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ['gestao-os-acervo', debounced, page, groupBy],
    queryFn: async () => {
      const params: Record<string, string | number> = { page, pageSize: groupBy ? 100 : 25 };
      (Object.keys(debounced) as Array<keyof Filters>).forEach((k) => {
        if (debounced[k]) params[k] = debounced[k];
      });
      return (await api.get('/gestao-os/acervo', { params })).data?.data as Data;
    },
    placeholderData: (prev) => prev,
    refetchOnMount: 'always',
  });

  const signCounts = useSignatureCounts((data?.items ?? []).map((i) => i.url));

  const groups = useMemo(() => {
    if (!data || !groupBy) return [];
    const map = new Map<string, { title: string; items: Item[] }>();
    for (const it of data.items) {
      const key = groupBy === 'os' ? it.osId ?? `imovel:${it.buildingId ?? ''}` : it.tipo;
      const title =
        groupBy === 'os'
          ? it.osNumber
            ? `OS ${it.osNumber}${it.buildingName ? ` — ${it.buildingName}` : ''}`
            : `Documentos do imóvel${it.buildingName ? ` — ${it.buildingName}` : ''}`
          : it.tipoLabel;
      if (!map.has(key)) map.set(key, { title, items: [] });
      map.get(key)!.items.push(it);
    }
    return [...map.values()];
  }, [data, groupBy]);

  if (isLoading) return <Loading message="Montando o acervo..." />;
  if (isError || !data) return <p className="text-sm text-red-600">Não foi possível carregar o acervo.</p>;

  const select = (key: keyof Filters, label: string, options: Option[], all: string) => (
    <select
      className={`${inputClass} w-auto max-w-[14rem]`}
      aria-label={label}
      value={filters[key]}
      onChange={(e) => set(key, e.target.value)}
    >
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  const table = (items: Item[]) => (
    <div className={`${card} overflow-x-auto`}>
      <table className="min-w-full text-sm text-gray-800 dark:text-gray-200">
        <thead className="text-left text-xs font-semibold uppercase text-gray-500">
          <tr className="border-b border-gray-200 dark:border-gray-700">
            <th className="px-3 py-2">Documento</th>
            <th className="px-3 py-2">Tipo</th>
            <th className="px-3 py-2">OS</th>
            <th className="px-3 py-2">Imóvel / unidade</th>
            <th className="px-3 py-2">Credenciada</th>
            <th className="px-3 py-2">Demanda / processo</th>
            <th className="px-3 py-2">Responsável</th>
            <th className="px-3 py-2">Data</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <Row key={it.id} it={it} onView={setViewing} signCount={signCounts[signatureKey(it.url)]} />
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputClass} min-w-[16rem] flex-1`}
          placeholder="Buscar por nome, tipo, OS, imóvel, credenciada ou responsável"
          value={filters.q}
          onChange={(e) => set('q', e.target.value)}
        />
        <input
          className={`${inputClass} w-28`}
          placeholder="Nº da OS"
          inputMode="numeric"
          value={filters.os}
          onChange={(e) => set('os', e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {select('tipo', 'Tipo do documento', data.facets.tipos, 'Todos os tipos')}
        {select('buildingId', 'Imóvel', data.facets.imoveis, 'Todos os imóveis')}
        {select('unitId', 'Unidade', data.facets.unidades, 'Todas as unidades')}
        {select('providerId', 'Credenciada', data.facets.credenciadas, 'Todas as credenciadas')}
        <input
          className={`${inputClass} w-44`}
          placeholder="Responsável"
          value={filters.responsavel}
          onChange={(e) => set('responsavel', e.target.value)}
        />
        <label className="flex items-center gap-1 text-xs text-gray-500">
          De
          <input type="date" className={inputClass} value={filters.from} onChange={(e) => set('from', e.target.value)} />
        </label>
        <label className="flex items-center gap-1 text-xs text-gray-500">
          Até
          <input type="date" className={inputClass} value={filters.to} onChange={(e) => set('to', e.target.value)} />
        </label>
        <select
          className={`${inputClass} w-auto`}
          aria-label="Organizar"
          value={groupBy}
          onChange={(e) => {
            setGroupBy(e.target.value as GroupBy);
            setPage(1);
          }}
        >
          <option value="">Lista simples</option>
          <option value="os">Agrupar por OS</option>
          <option value="tipo">Agrupar por tipo</option>
        </select>
        <button type="button" className={btnSecondary} disabled={!activeCount} onClick={() => { setFilters(EMPTY); setPage(1); }}>
          Limpar filtros{activeCount ? ` (${activeCount})` : ''}
        </button>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-300" data-acervo-total={data.total}>
        <strong>{data.total}</strong> documento(s) encontrado(s)
        {activeCount ? <> de {data.totalAll} no acervo</> : null}
        {isFetching ? ' · atualizando…' : ''}
        {data.truncated ? ' · mostrando as OS mais recentes' : ''}
      </p>

      {data.items.length === 0 ? (
        <div className={`${card} p-8 text-center text-sm text-gray-500`}>Nenhum documento com esses critérios.</div>
      ) : groupBy ? (
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.title} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                {g.title} <span className="font-normal text-gray-500">({g.items.length})</span>
              </h3>
              {table(g.items)}
            </section>
          ))}
        </div>
      ) : (
        table(data.items)
      )}

      {data.pages > 1 ? (
        <div className="flex items-center justify-center gap-3">
          <button type="button" className={btnSecondary} disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
            Anterior
          </button>
          <span className="text-sm text-gray-600 dark:text-gray-300">
            Página {data.page} de {data.pages}
          </span>
          <button type="button" className={btnSecondary} disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>
            Próxima
          </button>
        </div>
      ) : null}

      {viewing ? (
        <GestaoOsFileViewerModal url={viewing.url} name={null} title={viewing.name} onClose={() => setViewing(null)} />
      ) : null}
    </>
  );
}

export default function AcervoPage() {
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
    <ProtectedRoute route="/ponto/sistema-gestao-os/acervo">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Relatórios e Análises"
            description="Acervo de documentos: anexos, fotos e assinaturas da execução, orçamentos, propostas e documentos dos imóveis, num só lugar."
          />
          <RelatoriosTabs current="acervo" />
          <Acervo />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
