'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Database, KeyRound, Link2, Plug, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { CadastroListEmpty, CadastroListSummary, formatCadastroListId } from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses, listTableRowClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import type { MultiSelectSearchOption } from '@/components/ui/MultiSelectSearchDropdown';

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

const field =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const label = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const btnOutline =
  'flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
const btnCancel = 'rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
const btnSubmit = 'rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50';
const td = 'whitespace-nowrap px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6';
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


function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <CardHeader className={cadastroListClasses.cardHeader}>
      <div className={cadastroListClasses.cardHeaderRow}>
        <div className={cadastroListClasses.cardHeaderIconRow}>
          <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
            <Icon className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">{subtitle}</p>
          </div>
        </div>
        {actions ? <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
      </div>
    </CardHeader>
  );
}

function CopyButton({ text, label: texto = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={btnOutline}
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
      {done ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
      <span>{done ? 'Copiado' : texto}</span>
    </button>
  );
}

function Integracao() {
  const qc = useQueryClient();
  const [showNew, setShowNew] = useState(false);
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

  const lista = tokens.data ?? [];
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } = useRowActionMenu(lista);

  const table = useMemo(() => catalog.data?.find((t) => t.id === tableId), [catalog.data, tableId]);
  const script = table ? powerQuery(table, created?.token ?? '') : '';
  const userOptions: MultiSelectSearchOption[] = (users.data ?? []).map((u) => ({
    value: u.id,
    label: u.name,
    description: u.position ?? undefined,
    searchText: `${u.name} ${u.position ?? ''}`,
  }));
  const tableOptions = labeledToSelectOptions((catalog.data ?? []).map((t) => ({ value: t.id, label: `${t.label} (${t.id})` })));

  const statusDe = (t: TokenRow) => {
    const expired = !!t.expiresAt && new Date(t.expiresAt).getTime() < Date.now();
    return t.revokedAt ? 'Revogado' : expired ? 'Expirado' : 'Ativo';
  };
  const confirmarRevogar = (t: TokenRow) => {
    if (window.confirm(`Revogar o token “${t.name}”? O BI que usa esse token deixa de funcionar.`)) revoke.mutate(t.id);
  };
  const fecharNovo = () => {
    setShowNew(false);
    setCreated(null);
    setUserId('');
    setDays('365');
  };

  if (tokens.isLoading || catalog.isLoading) return <Loading message="Carregando..." />;

  return (
    <>
      <Card className={cadastroListClasses.card}>
        <SectionHeader
          icon={Link2}
          title="Endereço da API de Dados"
          subtitle="Use este endereço no Power BI ou em outra ferramenta de BI"
          actions={<CopyButton text={apiBase()} />}
        />
        <CardContent className={cadastroListClasses.cardContent}>
          <code className="block break-all rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-bi-base>
            {apiBase()}
          </code>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
            Somente leitura. Cada tabela é paginada e aceita <code>?atualizadoDesde=</code> para trazer só o que mudou. O token vale
            como o usuário escolhido: o BI vê só o que esse usuário vê (unidade e permissões).
          </p>
        </CardContent>
      </Card>

      <Card className={cadastroListClasses.card}>
        <SectionHeader
          icon={KeyRound}
          title="Tokens"
          subtitle={`${lista.length} ${lista.length === 1 ? 'token cadastrado' : 'tokens cadastrados'}`}
          actions={
            <button type="button" className={btnOutline} onClick={() => setShowNew(true)}>
              <Plus className="h-4 w-4 shrink-0" />
              <span>Novo Token</span>
            </button>
          }
        />
        <CardContent className={cadastroListClasses.cardContent}>
          {lista.length === 0 ? (
            <CadastroListEmpty icon={KeyRound} title="Nenhum token criado" hint="Crie um token para ligar o Power BI aos dados" />
          ) : (
            <>
              <CadastroListSummary
                startItem={1}
                endItem={lista.length}
                total={lista.length}
                itemLabel="token"
                itemLabelPlural="tokens"
                currentPage={1}
                totalPages={1}
              />
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th scope="col" className={`${cadastroListClasses.thCenter} w-[1%]`}>ID</th>
                      <th scope="col" className={cadastroListClasses.th}>Nome</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Início do Token</th>
                      <th scope="col" className={cadastroListClasses.th}>Usuário</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Criado</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Validade</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Último Uso</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Pedidos</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Situação</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {lista.map((t, index) => {
                      const status = statusDe(t);
                      return (
                        <tr key={t.id} className={listTableRowClasses.tr}>
                          <td className={`${cadastroListClasses.tdMono} text-center`}>{formatCadastroListId(null, index + 1)}</td>
                          <td className="px-3 py-4 text-sm font-medium text-gray-900 dark:text-gray-100 sm:px-6">{t.name}</td>
                          <td className={`${cadastroListClasses.tdMono} text-center`}>{t.prefix}…</td>
                          <td className="px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6">{t.userName}</td>
                          <td className={`${td} text-center`}>
                            {when(t.createdAt)}
                            {t.createdByName ? <span className="block text-xs text-gray-500">{t.createdByName}</span> : null}
                          </td>
                          <td className={`${td} text-center`}>{t.expiresAt ? when(t.expiresAt) : 'Sem validade'}</td>
                          <td className={`${td} text-center`}>{when(t.lastUsedAt)}</td>
                          <td className={cadastroListClasses.tdCenter}>{t.requestCount}</td>
                          <td className={cadastroListClasses.tdCenter}>
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                status === 'Ativo'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                  : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                              }`}
                            >
                              {status}
                            </span>
                          </td>
                          <RowActionMenuCell
                            isOpen={isRowMenuOpen(t.id)}
                            onToggle={(e) => toggleRowActionMenu(t.id, e.currentTarget as HTMLButtonElement)}
                          />
                        </tr>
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
                      label: 'Revogar',
                      tone: 'danger',
                      icon: <Trash2 className="h-4 w-4" />,
                      disabled: statusDe(rowForActionMenu) !== 'Ativo',
                      disabledTitle: 'Esse token já não está ativo',
                      onClick: () => confirmarRevogar(rowForActionMenu),
                    },
                  ]}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card className={cadastroListClasses.card}>
        <SectionHeader icon={Plug} title="Como Conectar no Power BI" subtitle="Passo a passo e script pronto para cada tabela" />
        <CardContent className={cadastroListClasses.cardContent}>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-gray-700 dark:text-gray-300">
            <li>No Power BI Desktop: <strong>Obter dados › Consulta em branco</strong>.</li>
            <li>Abra o <strong>Editor Avançado</strong>, apague o texto e cole o script abaixo (troque <code>COLE_O_TOKEN_AQUI</code> pelo token, se ele não estiver preenchido).</li>
            <li>Clique em <strong>Concluído</strong>. Se pedir credenciais, escolha <strong>Anônimo</strong> (o token já vai no cabeçalho) e <strong>Conectar</strong>.</li>
            <li>Repita para cada tabela. Os campos <code>*_id</code> ligam as tabelas (ex.: <code>ordens-servico.imovel_id</code> = <code>imoveis.id</code>).</li>
            <li>Para atualizar sozinho: no serviço do Power BI, configure a atualização agendada do conjunto de dados.</li>
          </ol>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-96">
              <StringSingleSelectDropdown value={tableId} onChange={setTableId} options={tableOptions} allowEmpty={false} />
            </div>
            <CopyButton text={script} label="Copiar Script" />
          </div>
          {table ? <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">{table.description}</p> : null}
          <textarea
            readOnly
            className={`${field} mt-3 h-64 font-mono text-xs`}
            value={script}
            aria-label="Script do Power BI"
            data-bi-script
          />
        </CardContent>
      </Card>

      <Card className={cadastroListClasses.card}>
        <SectionHeader icon={Database} title="Tabelas e Campos" subtitle="O que cada tabela traz e como elas se ligam" />
        <CardContent className={cadastroListClasses.cardContent}>
          <div className="space-y-2">
            {(catalog.data ?? []).map((t) => (
              <details key={t.id} className="rounded-lg border border-gray-200 px-4 py-3 dark:border-gray-700">
                <summary className="cursor-pointer text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {t.label}{' '}
                  <span className="font-normal text-gray-500">
                    · {t.id} · {t.fields.length} campos
                  </span>
                </summary>
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{t.description}</p>
                <div className="table-scroll mt-3">
                  <table className={cadastroListClasses.table}>
                    <thead className="border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th scope="col" className={cadastroListClasses.th}>Campo</th>
                        <th scope="col" className={cadastroListClasses.thCenter}>Tipo</th>
                        <th scope="col" className={cadastroListClasses.th}>Descrição</th>
                        <th scope="col" className={cadastroListClasses.th}>Liga com</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {t.fields.map((f) => (
                        <tr key={f.name}>
                          <td className="px-3 py-3 font-mono text-xs text-gray-900 dark:text-gray-100 sm:px-6">{f.name}</td>
                          <td className="px-3 py-3 text-center text-sm text-gray-700 dark:text-gray-400 sm:px-6">{f.type}</td>
                          <td className="px-3 py-3 text-sm text-gray-700 dark:text-gray-400 sm:px-6">{f.description}</td>
                          <td className="px-3 py-3 text-sm text-gray-500 dark:text-gray-400 sm:px-6">{f.references ? `→ ${f.references}` : '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        </CardContent>
      </Card>

      <Modal
        isOpen={showNew}
        onClose={fecharNovo}
        title="Novo Token"
        size="lg"
        footer={
          created ? (
            <div className="flex justify-end">
              <button type="button" onClick={fecharNovo} className={btnSubmit}>
                Fechar
              </button>
            </div>
          ) : (
            <div className="flex justify-end gap-3">
              <button type="button" onClick={fecharNovo} className={btnCancel}>
                Cancelar
              </button>
              <button
                type="button"
                className={btnSubmit}
                disabled={create.isPending || name.trim().length < 3 || !userId}
                onClick={() => create.mutate()}
              >
                {create.isPending ? 'Criando...' : 'Criar Token'}
              </button>
            </div>
          )
        }
      >
        {created ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/30" role="status">
            <p className="font-semibold text-amber-900 dark:text-amber-200">
              Token “{created.name}” criado. Copie agora: ele não será mostrado de novo.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-white px-2 py-1 text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-bi-token>
                {created.token}
              </code>
              <CopyButton text={created.token} />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className={label}>Nome *</label>
              <input className={field} placeholder="Digite o nome do token" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className={label}>Usuário (permissões e abrangência) *</label>
              <StringSingleSelectDropdown value={userId} onChange={setUserId} options={userOptions} placeholder="Selecione o usuário" />
            </div>
            <div>
              <label className={label}>Validade (dias)</label>
              <input
                className={field}
                inputMode="numeric"
                placeholder="Ex: 365"
                value={days}
                onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
              />
            </div>
          </div>
        )}
      </Modal>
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
