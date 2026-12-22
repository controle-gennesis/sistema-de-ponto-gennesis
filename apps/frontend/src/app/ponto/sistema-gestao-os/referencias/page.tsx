'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Plus, Search, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { MonthPickerField } from '@/components/ui/MonthPickerField';
import { FileDropZone } from '@/components/ui/FileDropZone';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { CadastroListEmpty, CadastroListLoading, CadastroListSummary, formatCadastroListId } from '@/components/ui/CadastroListSummary';
import { cadastroListClasses, listTableRowClasses } from '@/components/ui/RowActionMenu';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';

/** Bases de preço de referência (req 16): SINAPI, SBC e outras, importadas de planilha e usadas na trava de preço do orçamento. */

type ImportRow = {
  id: string;
  base: string;
  refMonth: string;
  uf: string;
  fileName: string | null;
  sheet: string | null;
  rowCount: number | null;
  createdByName: string | null;
  createdAt: string | null;
};
type Ref = { base: string; refMonth: string; uf: string; code: string; description: string; unit: string | null; price: number | null };
type SinapiApiRow = { code: number | string; description: string; unit: string | null; unitPrice: number | null; referenceMonth: string | null; stateCode: string | null };

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const monthLabel = (m: string) => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : '');
const field =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const label = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const UF_OPTIONS = labeledToSelectOptions(
  ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'].map(
    (u) => ({ value: u, label: u })
  )
);

const REGIME_OPTIONS = labeledToSelectOptions([
  { value: 'SD', label: 'Sem desoneração' },
  { value: 'CD', label: 'Com desoneração' },
  { value: 'SE', label: 'Sem encargos sociais' },
]);

function Bases() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['gestao-os-referencias'],
    queryFn: async () => (await api.get('/gestao-os/referencias/imports')).data.data as ImportRow[],
  });
  const now = new Date();
  const [showImport, setShowImport] = useState(false);
  const [base, setBase] = useState('SINAPI');
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [uf, setUf] = useState('RN');
  const [regime, setRegime] = useState('SD');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [qBase, setQBase] = useState('SINAPI');
  const [qMonth, setQMonth] = useState('');
  const [qUf, setQUf] = useState('RN');
  const [found, setFound] = useState<Ref[] | null>(null);

  const send = async () => {
    if (!file) return toast.error('Escolha a planilha');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('base', base.trim());
      form.append('refMonth', month);
      form.append('uf', uf.trim());
      form.append('regime', regime);
      form.append('file', file);
      const res = await api.post('/gestao-os/referencias/import', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      const d = res.data.data as { base: string; refMonth: string; rowCount: number };
      toast.success(`${d.rowCount.toLocaleString('pt-BR')} preços importados em ${d.base} ${monthLabel(d.refMonth)}`);
      setFile(null);
      setShowImport(false);
      void qc.invalidateQueries({ queryKey: ['gestao-os-referencias'] });
    } catch (e) {
      toast.error(errMsg(e, 'Falha ao importar a planilha'));
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    if (q.trim().length < 2) return toast.error('Digite ao menos 2 letras ou o início do código');
    try {
      if (qBase === 'SINAPI') {
        // SINAPI vem direto da API, sem precisar importar planilha.
        const params = { search: q.trim(), state: qUf, limit: 30, ...(qMonth ? { month: qMonth } : {}) };
        const [itens, comps] = await Promise.all([
          api.get('/sinapi/items', { params, timeout: 60000 }),
          api.get('/sinapi/compositions', { params, timeout: 60000 }),
        ]);
        const toRef = (r: SinapiApiRow): Ref => ({
          base: 'SINAPI',
          refMonth: r.referenceMonth ?? '',
          uf: r.stateCode ?? 'RN',
          code: String(r.code),
          description: r.description,
          unit: r.unit,
          price: r.unitPrice,
        });
        const rows = [...((comps.data?.data ?? []) as SinapiApiRow[]), ...((itens.data?.data ?? []) as SinapiApiRow[])];
        setFound(rows.map(toRef));
        return;
      }
      const res = await api.get('/gestao-os/referencias/search', { params: { base: qBase, uf: qUf, q } });
      const lista = res.data.data as Ref[];
      setFound(qMonth ? lista.filter((r) => r.refMonth === qMonth) : lista);
    } catch (e) {
      toast.error(errMsg(e, 'Falha na busca'));
    }
  };

  const bases = Array.from(new Set((data ?? []).map((r) => r.base)));
  const baseOptions = labeledToSelectOptions((bases.length ? bases : ['SINAPI', 'SBC']).map((b) => ({ value: b, label: b })));
  const { data: sinapiMeta } = useQuery({
    queryKey: ['sinapi-metadata'],
    queryFn: async () => (await api.get('/sinapi/metadata', { timeout: 60000 })).data.data as { defaultMonth: string | null; availableMonths?: string[] },
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  // O SINAPI vem da API online: aparece na lista sem precisar importar planilha.
  const sinapiOnline: ImportRow[] = sinapiMeta
    ? (sinapiMeta.availableMonths?.length ? sinapiMeta.availableMonths : [sinapiMeta.defaultMonth ?? '']).map(
        (mes): ImportRow => ({
          id: `sinapi-api-${mes}`,
          base: 'SINAPI',
          refMonth: mes,
          uf: 'Todas',
          fileName: 'API do SINAPI (online)',
          sheet: null,
          rowCount: null,
          createdByName: null,
          createdAt: null,
        })
      )
    : [];
  const lista = [...sinapiOnline, ...(data ?? [])];
  const importBaseOptions = labeledToSelectOptions(
    Array.from(new Set(['SINAPI', 'SBC', 'SEINFRA', 'IOPES', 'ORSE', 'EMOP', 'SCO', 'CPOS', 'FDE', ...bases])).map((b) => ({ value: b, label: b }))
  );

  return (
    <>
      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <Database className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Bases de Preço</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {lista.length} {lista.length === 1 ? 'base disponível' : 'bases disponíveis'}
                </p>
              </div>
            </div>
            <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Importar Planilha</span>
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={cadastroListClasses.cardContent}>
          {isLoading ? (
            <CadastroListLoading message="Carregando bases..." />
          ) : lista.length === 0 ? (
            <CadastroListEmpty
              icon={Database}
              title="Nenhuma base importada"
              hint="Enquanto não houver, o orçamento salva o código sem conferir o preço"
            />
          ) : (
            <>
              <CadastroListSummary
                startItem={1}
                endItem={lista.length}
                total={lista.length}
                itemLabel="base"
                itemLabelPlural="bases"
                currentPage={1}
                totalPages={1}
              />
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th scope="col" className={`${cadastroListClasses.thCenter} w-[1%]`}>ID</th>
                      <th scope="col" className={cadastroListClasses.th}>Base</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Mês</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>UF</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Itens</th>
                      <th scope="col" className={cadastroListClasses.th}>Arquivo</th>
                      <th scope="col" className={cadastroListClasses.th}>Importado por</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Em</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {lista.map((r, index) => (
                      <tr key={r.id} className={listTableRowClasses.tr}>
                        <td className={`${cadastroListClasses.tdMono} text-center`}>{formatCadastroListId(null, index + 1)}</td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-900 dark:text-gray-100 sm:px-6">{r.base}</td>
                        <td className={cadastroListClasses.tdCenter}>{monthLabel(r.refMonth)}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.uf}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.rowCount == null ? '-' : r.rowCount.toLocaleString('pt-BR')}</td>
                        <td className="min-w-0 px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6">{r.fileName ?? '-'}</td>
                        <td className="px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6">{r.createdByName ?? '-'}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.createdAt ? new Date(r.createdAt).toLocaleDateString('pt-BR') : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <Search className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Consultar Preço</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">Busque um item pelo código ou pela descrição</p>
              </div>
            </div>
            <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <div className="w-full sm:w-40">
                <StringSingleSelectDropdown value={qBase} onChange={setQBase} options={baseOptions} allowEmpty={false} />
              </div>
              <div className="w-full sm:w-24">
                <StringSingleSelectDropdown value={qUf} onChange={setQUf} options={UF_OPTIONS} allowEmpty={false} />
              </div>
              <div className="w-full sm:w-52">
                <MonthPickerField value={qMonth} onChange={setQMonth} placeholder="Mês de referência" />
              </div>
              <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                <input
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void search()}
                  placeholder="Pesquisar código ou descrição..."
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
                {q ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQ('');
                      setFound(null);
                    }}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void search()}
                className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span>Buscar</span>
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={cadastroListClasses.cardContent}>
          {found === null ? (
            <CadastroListEmpty
              icon={Search}
              title="Nenhuma busca realizada"
              hint="Pesquise por código ou descrição para ver os preços da base"
            />
          ) : (
            found.length === 0 ? (
              <CadastroListEmpty icon={Search} title="Nada encontrado nessa base" hint="Tente outro código ou outra descrição" />
            ) : (
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th scope="col" className={cadastroListClasses.thCenter}>Código</th>
                      <th scope="col" className={cadastroListClasses.th}>Descrição</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Unidade</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Preço</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Base</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Mês</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>UF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {found.map((r, i) => (
                      <tr key={`${r.code}-${i}`} className={listTableRowClasses.tr}>
                        <td className={`${cadastroListClasses.tdMono} text-center`}>{r.code}</td>
                        <td className="min-w-0 px-3 py-4 text-sm text-gray-900 dark:text-gray-100 sm:px-6">{r.description}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.unit || 'un'}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.price == null ? '-' : brl(r.price)}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.base}</td>
                        <td className={cadastroListClasses.tdCenter}>{monthLabel(r.refMonth) || '-'}</td>
                        <td className={cadastroListClasses.tdCenter}>{r.uf || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={showImport}
        onClose={() => setShowImport(false)}
        title="Importar Planilha de Preços"
        size="lg"
        footer={
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || !file}
              onClick={() => void send()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
            >
              {busy ? 'Importando...' : 'Importar'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className={label}>Base *</label>
              <StringSingleSelectDropdown value={base} onChange={setBase} options={importBaseOptions} allowEmpty={false} />
            </div>
            <div>
              <label className={label}>Mês de referência *</label>
              <MonthPickerField value={month} onChange={setMonth} />
            </div>
            <div>
              <label className={label}>UF *</label>
              <StringSingleSelectDropdown value={uf} onChange={setUf} options={UF_OPTIONS} allowEmpty={false} />
            </div>
            <div>
              <label className={label}>Regime (SINAPI)</label>
              <StringSingleSelectDropdown value={regime} onChange={setRegime} options={REGIME_OPTIONS} allowEmpty={false} />
            </div>
          </div>
          <div>
            <label className={label}>Planilha *</label>
            {file ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100">
                <span className="flex min-w-0 items-center gap-2">
                  <Upload className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span className="truncate">{file.name}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  aria-label="Remover arquivo"
                  className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <FileDropZone
                label="Clique ou arraste a planilha"
                hint=".xlsx, .xls ou .csv"
                accept=".xlsx,.xls,.csv"
                onFiles={(files) => setFile(files[0] ?? null)}
              />
            )}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            SINAPI: envie o arquivo «SINAPI_Referência» do ZIP em XLSX da Caixa. Outras bases: planilha com as colunas Código, Descrição, Unidade e Preço.
            Importar de novo o mesmo mês substitui os preços dele.
          </p>
        </div>
      </Modal>
    </>
  );
}

export default function ReferenciasPage() {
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
    <ProtectedRoute route="/ponto/sistema-gestao-os/referencias">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Bases de Preço"
            description="Consulte e gerencie as bases de preço usadas para conferir os itens do orçamento"
          />
          <Bases />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
