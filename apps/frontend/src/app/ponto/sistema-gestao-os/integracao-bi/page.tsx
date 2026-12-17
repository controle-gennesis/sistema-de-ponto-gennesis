'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';

/** Integração com BI (POC E2, req 45): tokens da API de dados somente leitura e roteiro de conexão no Power BI. */

type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  userId: string;
  userName: string;
  createdByName: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  requestCount: number;
};
type Field = { name: string; type: 'text' | 'number' | 'datetime' | 'boolean'; description: string; references?: string };
type Table = { id: string; label: string; description: string; fields: Field[] };
type UserOpt = { id: string; name: string; position: string | null };

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800';
const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnPrimary = 'rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700';
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const M_TYPE: Record<Field['type'], string> = { text: 'type text', number: 'type number', datetime: 'type datetimezone', boolean: 'type logical' };

function apiBase() {
  const base = String(api.defaults.baseURL || '').replace(/\/$/, '');
  return `${base}/gestao-os/bi/v1`;
}

/** Consulta do Power BI (Power Query M): pagina a API, monta a tabela e aplica os tipos do catálogo. */
function powerQuery(table: Table, token: string) {
  const cols = table.fields.map((f) => `"${f.name}"`).join(', ');
  const types = table.fields.map((f) => `{"${f.name}", ${M_TYPE[f.type]}}`).join(', ');
  return `let
    Base = "${apiBase()}",
    Token = "${token || 'COLE_O_TOKEN_AQUI'}",
    Pagina = (n as number) =>
        Json.Document(
            Web.Contents(
                Base,
                [
                    RelativePath = "${table.id}",
                    Query = [page = Text.From(n), pageSize = "1000"],
                    Headers = [Authorization = "Bearer " & Token]
                ]
            )
        ),
    Paginas = List.Generate(
        () => Pagina(1),
        each _ <> null,
        each if [hasMore] = true then Pagina([page] + 1) else null,
        each [data]
    ),
    Linhas = List.Combine(Paginas),
    Tabela = Table.FromRecords(Linhas, {${cols}}, MissingField.UseNull),
    Tipada = Table.TransformColumnTypes(Tabela, {${types}})
in
    Tipada`;
}

function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={btnSecondary}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
        }
      }}
    >
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {done ? 'Copiado' : label}
    </button>
  );
}

function Integracao() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [userId, setUserId] = useState('');
  const [days, setDays] = useState('365');
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const [tableId, setTableId] = useState('ordens-servico');

  const tokens = useQuery({
    queryKey: ['gestao-os-bi-tokens'],
    queryFn: async () => (await api.get('/gestao-os/bi-tokens')).data?.data as TokenRow[],
    refetchOnMount: 'always',
  });
  const users = useQuery({
    queryKey: ['gestao-os-bi-users'],
    queryFn: async () => (await api.get('/gestao-os/bi-tokens/users')).data?.data as UserOpt[],
  });
  const catalog = useQuery({
    queryKey: ['gestao-os-bi-catalog'],
    queryFn: async () => (await api.get('/gestao-os/bi-tokens/catalog')).data?.data as Table[],
  });

  const create = useMutation({
    mutationFn: async () =>
      (await api.post('/gestao-os/bi-tokens', { name, userId, expiresInDays: days ? Number(days) : null })).data?.data as {
        token: string;
        name: string;
      },
    onSuccess: (d) => {
      setCreated({ token: d.token, name: d.name });
      setName('');
      void qc.invalidateQueries({ queryKey: ['gestao-os-bi-tokens'] });
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || 'Não foi possível criar o token.');
    },
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => api.post(`/gestao-os/bi-tokens/${id}/revoke`),
    onSuccess: () => {
      toast.success('Token revogado. Quem usa esse token perde o acesso na hora.');
      void qc.invalidateQueries({ queryKey: ['gestao-os-bi-tokens'] });
    },
    onError: () => toast.error('Não foi possível revogar.'),
  });

  const table = useMemo(() => catalog.data?.find((t) => t.id === tableId), [catalog.data, tableId]);
  const script = table ? powerQuery(table, created?.token ?? '') : '';

  if (tokens.isLoading || catalog.isLoading) return <Loading message="Carregando..." />;

  return (
    <>
      <section className={`${card} space-y-1`}>
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Endereço da API de dados</h3>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded bg-gray-100 px-2 py-1 text-sm dark:bg-gray-900" data-bi-base>{apiBase()}</code>
          <CopyButton text={apiBase()} />
        </div>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Somente leitura. Cada tabela é paginada e aceita <code>?atualizadoDesde=</code> para trazer só o que mudou. O token vale
          como o usuário escolhido: o BI vê só o que esse usuário vê (unidade e permissões).
        </p>
      </section>

      <section className={`${card} space-y-3`}>
        <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
          <KeyRound className="h-4 w-4" /> Novo token
        </h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-gray-500">
            Nome
            <input className={`${inputClass} mt-1 block w-56`} placeholder="Ex.: Power BI da gestão" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="text-xs text-gray-500">
            Usuário (permissões e abrangência)
            <select className={`${inputClass} mt-1 block w-64`} value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Usuário do token">
              <option value="">Escolha...</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.position ? ` — ${u.position}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-500">
            Validade (dias)
            <input className={`${inputClass} mt-1 block w-24`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button type="button" className={btnPrimary} disabled={create.isPending || name.trim().length < 3 || !userId} onClick={() => create.mutate()}>
            {create.isPending ? 'Criando...' : 'Criar token'}
          </button>
        </div>
        {created ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/30" role="status">
            <p className="font-semibold text-amber-900 dark:text-amber-200">Token “{created.name}” criado. Copie agora: ele não será mostrado de novo.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-white px-2 py-1 dark:bg-gray-900" data-bi-token>{created.token}</code>
              <CopyButton text={created.token} />
            </div>
          </div>
        ) : null}
      </section>

      <section className={`${card} space-y-2`}>
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Tokens</h3>
        {tokens.data?.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm text-gray-800 dark:text-gray-200">
              <thead className="text-left text-xs font-semibold uppercase text-gray-500">
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="px-3 py-2">Nome</th>
                  <th className="px-3 py-2">Início do token</th>
                  <th className="px-3 py-2">Usuário</th>
                  <th className="px-3 py-2">Criado</th>
                  <th className="px-3 py-2">Validade</th>
                  <th className="px-3 py-2">Último uso</th>
                  <th className="px-3 py-2 text-right">Pedidos</th>
                  <th className="px-3 py-2">Situação</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {tokens.data.map((t) => {
                  const expired = !!t.expiresAt && new Date(t.expiresAt).getTime() < Date.now();
                  const status = t.revokedAt ? 'Revogado' : expired ? 'Expirado' : 'Ativo';
                  return (
                    <tr key={t.id} className="border-b border-gray-100 dark:border-gray-700">
                      <td className="px-3 py-2 font-medium">{t.name}</td>
                      <td className="px-3 py-2 font-mono text-xs">{t.prefix}…</td>
                      <td className="px-3 py-2">{t.userName}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{when(t.createdAt)}<span className="block text-xs text-gray-500">{t.createdByName}</span></td>
                      <td className="px-3 py-2 whitespace-nowrap">{t.expiresAt ? when(t.expiresAt) : 'Sem validade'}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{when(t.lastUsedAt)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.requestCount}</td>
                      <td className="px-3 py-2">
                        <span className={status === 'Ativo' ? 'text-emerald-600' : 'text-gray-500'}>{status}</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {status === 'Ativo' ? (
                          <button
                            type="button"
                            className="text-sm font-semibold text-red-600 hover:underline"
                            onClick={() => {
                              if (window.confirm(`Revogar o token “${t.name}”? O BI que usa esse token deixa de funcionar.`)) revoke.mutate(t.id);
                            }}
                          >
                            Revogar
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Nenhum token criado ainda.</p>
        )}
      </section>

      <section className={`${card} space-y-3`}>
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Como conectar no Power BI</h3>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
          <li>No Power BI Desktop: <strong>Obter dados › Consulta em branco</strong>.</li>
          <li>Abra o <strong>Editor Avançado</strong>, apague o texto e cole o script abaixo (troque <code>COLE_O_TOKEN_AQUI</code> pelo token, se ele não estiver preenchido).</li>
          <li>Clique em <strong>Concluído</strong>. Se pedir credenciais, escolha <strong>Anônimo</strong> (o token já vai no cabeçalho) e <strong>Conectar</strong>.</li>
          <li>Repita para cada tabela. Os campos <code>*_id</code> ligam as tabelas (ex.: <code>ordens-servico.imovel_id</code> = <code>imoveis.id</code>).</li>
          <li>Para atualizar sozinho: no serviço do Power BI, configure a atualização agendada do conjunto de dados.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <select className={inputClass} value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label="Tabela">
            {(catalog.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label} ({t.id})
              </option>
            ))}
          </select>
          <CopyButton text={script} label="Copiar script" />
        </div>
        {table ? <p className="text-sm text-gray-600 dark:text-gray-400">{table.description}</p> : null}
        <textarea readOnly className={`${inputClass} h-64 w-full font-mono text-xs`} value={script} aria-label="Script do Power BI" data-bi-script />
      </section>

      <section className={`${card} space-y-2`}>
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Tabelas e campos</h3>
        {(catalog.data ?? []).map((t) => (
          <details key={t.id} className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
            <summary className="cursor-pointer text-sm font-semibold">
              {t.label} <span className="font-normal text-gray-500">— {t.id} · {t.fields.length} campos</span>
            </summary>
            <p className="mt-1 text-xs text-gray-500">{t.description}</p>
            <table className="mt-2 min-w-full text-xs text-gray-800 dark:text-gray-200">
              <tbody>
                {t.fields.map((f) => (
                  <tr key={f.name} className="border-t border-gray-100 dark:border-gray-700">
                    <td className="px-2 py-1 font-mono">{f.name}</td>
                    <td className="px-2 py-1">{f.type}</td>
                    <td className="px-2 py-1">{f.description}</td>
                    <td className="px-2 py-1 text-gray-500">{f.references ? `→ ${f.references}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
      </section>
    </>
  );
}

export default function IntegracaoBiPage() {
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
    <ProtectedRoute route="/ponto/sistema-gestao-os/integracao-bi">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Integração com BI"
            description="Acesso seguro e somente leitura aos dados da Gestão de OS para Power BI e outras ferramentas de BI."
          />
          <Integracao />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
