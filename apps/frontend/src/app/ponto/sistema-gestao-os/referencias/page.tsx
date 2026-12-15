'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';

/** Bases de preço de referência (req 16): SINAPI, SBC e outras, importadas de planilha e usadas na trava de preço do orçamento. */

type ImportRow = {
  id: string;
  base: string;
  refMonth: string;
  uf: string;
  fileName: string | null;
  sheet: string | null;
  rowCount: number;
  createdByName: string | null;
  createdAt: string;
};
type Ref = { base: string; refMonth: string; uf: string; code: string; description: string; unit: string | null; price: number };

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const field =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50';
const label = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900';
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

function Bases() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['gestao-os-referencias'],
    queryFn: async () => (await api.get('/gestao-os/referencias/imports')).data.data as ImportRow[],
  });
  const now = new Date();
  const [base, setBase] = useState('SINAPI');
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [uf, setUf] = useState('RN');
  const [regime, setRegime] = useState('SD');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [qBase, setQBase] = useState('SINAPI');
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
      const res = await api.get('/gestao-os/referencias/search', { params: { base: qBase, uf: 'RN', q } });
      setFound(res.data.data as Ref[]);
    } catch (e) {
      toast.error(errMsg(e, 'Falha na busca'));
    }
  };

  const bases = Array.from(new Set((data ?? []).map((r) => r.base)));

  return (
    <div className="space-y-4">
      <div className={card}>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-50">Importar planilha de preços</h2>
        <p className="mb-3 mt-1 text-xs text-gray-600 dark:text-gray-300">
          SINAPI: envie o arquivo «SINAPI_Referência» do ZIP em XLSX da Caixa; o sistema lê insumos e composições da UF escolhida, no regime escolhido. Outras bases (SBC, por exemplo): .xlsx ou .csv com as colunas Código, Descrição, Unidade e Preço. Importar de novo o mesmo mês substitui os preços dele.
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <div>
            <label className={label}>Base</label>
            <input className={field} list="bases-preco" value={base} onChange={(e) => setBase(e.target.value)} />
            <datalist id="bases-preco">
              <option value="SINAPI" />
              <option value="SBC" />
            </datalist>
          </div>
          <div>
            <label className={label}>Mês de referência</label>
            <input type="month" className={field} value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>
          <div>
            <label className={label}>UF</label>
            <input className={field} maxLength={2} value={uf} onChange={(e) => setUf(e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className={label}>Regime (SINAPI)</label>
            <select className={field} value={regime} onChange={(e) => setRegime(e.target.value)}>
              <option value="SD">Sem desoneração</option>
              <option value="CD">Com desoneração</option>
              <option value="SE">Sem encargos sociais</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className={label}>Planilha</label>
            <input type="file" accept=".xlsx,.xls,.csv" className={field} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
        </div>
        <div className="mt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void send()}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
          >
            {busy ? 'Importando…' : 'Importar'}
          </button>
        </div>
      </div>

      <div className={card}>
        <h2 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Bases importadas</h2>
        {isLoading ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">Carregando…</p>
        ) : !data?.length ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">Nenhuma base importada ainda. Enquanto não houver, o orçamento salva o código sem conferir o preço.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                  <th className="py-2 pr-3">Base</th>
                  <th className="py-2 pr-3">Mês</th>
                  <th className="py-2 pr-3">UF</th>
                  <th className="py-2 pr-3">Itens</th>
                  <th className="py-2 pr-3">Arquivo</th>
                  <th className="py-2 pr-3">Importado por</th>
                  <th className="py-2">Em</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className="border-t border-gray-100 text-gray-800 dark:border-gray-800 dark:text-gray-100">
                    <td className="py-2 pr-3 font-medium">{r.base}</td>
                    <td className="py-2 pr-3">{monthLabel(r.refMonth)}</td>
                    <td className="py-2 pr-3">{r.uf}</td>
                    <td className="py-2 pr-3">{r.rowCount.toLocaleString('pt-BR')}</td>
                    <td className="py-2 pr-3">{r.fileName ?? '—'}</td>
                    <td className="py-2 pr-3">{r.createdByName ?? '—'}</td>
                    <td className="py-2">{new Date(r.createdAt).toLocaleDateString('pt-BR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={card}>
        <h2 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Consultar um preço</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={label}>Base</label>
            <select className={field} value={qBase} onChange={(e) => setQBase(e.target.value)}>
              {(bases.length ? bases : ['SINAPI', 'SBC']).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[220px] flex-1">
            <label className={label}>Código ou descrição</label>
            <input className={field} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void search()} />
          </div>
          <button type="button" onClick={() => void search()} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800">
            Buscar
          </button>
        </div>
        {found ? (
          found.length ? (
            <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-800">
              {found.map((r) => (
                <li key={r.code} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-gray-800 dark:text-gray-100">
                  <span>
                    <b>{r.code}</b> · {r.description}
                  </span>
                  <span className="whitespace-nowrap font-medium">
                    {brl(r.price)} / {r.unit || 'un'} · {r.base} {monthLabel(r.refMonth)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">Nada encontrado nessa base.</p>
          )
        ) : null}
      </div>
    </div>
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
            title="Bases de preço"
            description="SINAPI, SBC e outras referências usadas para conferir o preço dos itens do orçamento. Item acima do máximo bloqueia a aprovação."
          />
          <Bases />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
