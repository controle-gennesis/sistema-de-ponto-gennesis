'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Camera,
  ClipboardList,
  Download,
  History,
  Hourglass,
  LogOut,
  MapPin,
  MessageSquare,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  UserRound,
  Wrench,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { authService } from '@/lib/auth';
import { useBrandingLogo } from '@/hooks/useBrandingLogo';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { postLoginPath } from '@/lib/postLoginPath';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { PageStack, pageStatCardsGridClass } from '@/components/ui/pageLayout';
import { cadastroListClasses, listTableRowClasses } from '@/components/ui/RowActionMenu';
import { CadastroListEmpty, CadastroListLoading, CadastroListSummary, formatCadastroListId } from '@/components/ui/CadastroListSummary';
import { PortalPropostas } from './PortalPropostas';
import {
  EmptyState,
  Pill,
  ProgressBar,
  Req,
  SectionCard,
  btnPrimary,
  btnSecondary,
  btnSoft,
  cardClass,
  errMsg,
  initials,
  inputClass,
  labelClass,
  osStatusTone,
  when,
} from './portalUi';
import { AuthorizationDetails, openPdf, type OsAuthorization } from '@/components/gestao-os/GestaoOsAuthorizationPanel';

/**
 * Portal da Credenciada (POC 1.2, req 02): ambiente próprio da empresa credenciada.
 * Mostra só as OS em que a empresa é a executora; a pessoa registra andamento, anexos e mensagens,
 * que aparecem na mesma OS para a gerenciadora e a Administração.
 */

type Me = {
  user: { name: string; email: string } | null;
  provider: { id: string; name: string; tradeName: string | null; document: string | null; status: string } | null;
};
type OsSummary = {
  id: string;
  number: number;
  status: string;
  statusLabel: string;
  priority: string;
  category: string;
  description: string;
  location: string | null;
  gestor: string | null;
  dueAt: string | null;
  openedAt: string;
  percent: number | null;
  authorized?: boolean;
  /** Mensagens da gerenciadora ainda não abertas por esta credenciada. */
  unreadMessages?: number;
};
type Message = {
  id: string;
  kind?: 'comment' | 'system';
  content: string;
  createdAt: string;
  author: { id: string; name: string; company?: string | null } | null;
};
type OsDetail = OsSummary & {
  suspended: boolean;
  authorization: OsAuthorization | null;
  attachments: Array<{ url: string; name: string; mimeType: string | null; uploadedByName: string | null; uploadedAt: string | null }>;
  timeline: Array<{ id: string; at: string; kind: string; title: string; detail?: string; byName?: string }>;
};
type Uploaded = { url: string; name: string; mimeType?: string };

const PRIORITY_LABEL: Record<string, string> = { LOW: 'Baixa', MEDIUM: 'Média', HIGH: 'Alta', URGENT: 'Urgente', CRITICAL: 'Crítica' };

async function uploadFiles(files: FileList | null): Promise<Uploaded[]> {
  const out: Uploaded[] = [];
  for (const file of Array.from(files ?? [])) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await api.post('/gestao-os-portal/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    out.push(res.data?.data);
  }
  return out;
}

export default function PortalCredenciadaClient() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logoSrc, logoAlt } = useBrandingLogo();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Só a credenciada usa esta página: outros logins voltam para o sistema.
  const { data: userData, isLoading: loadingUser, isError: userError } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
    retry: false,
  });
  const user = userData?.data;
  const isCredenciada = user?.agent?.agentType === 'CREDENCIADA';
  useEffect(() => {
    if (userError) router.replace('/auth/login');
    else if (user && !isCredenciada) router.replace(postLoginPath(user));
  }, [user, isCredenciada, userError, router]);

  const { data: me } = useQuery({
    queryKey: ['portal-credenciada', 'me'],
    enabled: isCredenciada,
    queryFn: async () => (await api.get('/gestao-os-portal/me')).data?.data as Me,
  });
  const { data: list = [], isLoading: loadingList } = useQuery({
    queryKey: ['portal-credenciada', 'os'],
    enabled: isCredenciada,
    queryFn: async () => ((await api.get('/gestao-os-portal/os')).data?.data ?? []) as OsSummary[],
    refetchInterval: 30_000,
  });

  const stats = useMemo(
    () => ({
      total: list.length,
      aguardando: list.filter((o) => !o.authorized && o.status !== 'CLOSED' && o.status !== 'CANCELLED').length,
      execucao: list.filter((o) => o.status === 'IN_PROGRESS' || o.status === 'WAITING_PARTS').length,
      mensagens: list.reduce((sum, o) => sum + (o.unreadMessages ?? 0), 0),
    }),
    [list]
  );
  const filtered = useMemo(() => {
    const termo = search.trim().toLowerCase();
    if (!termo) return list;
    return list.filter((o) =>
      [`#${o.number}`, String(o.number), o.category, o.description, o.location, o.statusLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(termo)
    );
  }, [list, search]);

  const logout = async () => {
    await authService.logout();
    queryClient.clear();
    router.replace('/auth/login');
  };

  if (loadingUser || !isCredenciada) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-gray-500">Carregando...</div>;
  }

  const providerLabel = me?.provider ? me.provider.tradeName || me.provider.name : '';
  const firstName = String(user?.name ?? '').trim().split(/\s+/)[0] || '';
  const inList = !selectedId && !proposalId;

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f6f8] text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <header className="relative z-40 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-white px-3 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:px-6">
        <button
          type="button"
          onClick={() => {
            setSelectedId(null);
            setProposalId(null);
          }}
          className="flex min-w-0 items-center gap-4 text-left"
          title="Voltar ao início"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logoSrc ? <img src={logoSrc} alt={logoAlt} className="h-9 w-auto shrink-0" /> : null}
          <span className="hidden h-8 w-px shrink-0 bg-gray-200 dark:bg-gray-700 sm:block" />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">Portal da Credenciada</p>
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5">
            <div className="relative">
              {user?.profilePhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveApiMediaUrl(user.profilePhotoUrl) ?? ''}
                  alt={user?.name ?? ''}
                  className="h-10 w-10 rounded-full object-cover ring-2 ring-red-100 dark:ring-red-900/40"
                />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-red-700 text-sm font-bold text-white">
                  {initials(user?.name)}
                </span>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-900" />
            </div>
            <div className="hidden leading-tight md:block">
              <p className="max-w-[200px] truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{user?.name}</p>
              <p className="max-w-[200px] truncate text-xs text-gray-500 dark:text-gray-400">{user?.email ?? 'Credenciada'}</p>
            </div>
          </div>
          <span className="h-8 w-px bg-gray-200 dark:bg-gray-700" />
          <button type="button" className={btnSoft} onClick={logout}>
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6">
        <PageStack>
          {me?.provider && me.provider.status !== 'ACTIVE' ? (
            <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <p>A empresa não está ativa na Rede Credenciada. Você pode consultar as OS, mas não registrar nada.</p>
            </div>
          ) : null}

          {inList ? (
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">
                {firstName ? `Olá, ${firstName}` : 'Bem-vindo'}
              </h1>
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-400 sm:text-base">
                Acompanhe as ordens de serviço e os pedidos de proposta de {providerLabel || 'sua empresa'}.
              </p>
            </div>
          ) : null}

          {inList ? (
            <div className={pageStatCardsGridClass}>
              <FilterStatCard
                label="Ordens de serviço"
                count={stats.total}
                icon={ClipboardList}
                iconBg="bg-blue-100 dark:bg-blue-900/30"
                iconColor="text-blue-600 dark:text-blue-400"
                loading={loadingList}
              />
              <FilterStatCard
                label="Aguardando autorização"
                count={stats.aguardando}
                icon={Hourglass}
                iconBg="bg-yellow-100 dark:bg-yellow-900/30"
                iconColor="text-yellow-600 dark:text-yellow-400"
                loading={loadingList}
              />
              <FilterStatCard
                label="Em execução"
                count={stats.execucao}
                icon={Wrench}
                iconBg="bg-green-100 dark:bg-green-900/30"
                iconColor="text-green-600 dark:text-green-400"
                loading={loadingList}
              />
              <FilterStatCard
                label="Mensagens novas"
                count={stats.mensagens}
                icon={MessageSquare}
                iconBg="bg-red-100 dark:bg-red-900/30"
                iconColor="text-red-600 dark:text-red-400"
                loading={loadingList}
              />
            </div>
          ) : null}

          {selectedId ? null : <PortalPropostas selectedId={proposalId} onSelect={setProposalId} />}

          {proposalId ? null : selectedId ? (
            <OsDetailView id={selectedId} onBack={() => setSelectedId(null)} />
          ) : (
            <Card className={cadastroListClasses.card}>
              <CardHeader className={cadastroListClasses.cardHeader}>
                <div className={cadastroListClasses.cardHeaderRow}>
                  <div className={cadastroListClasses.cardHeaderIconRow}>
                    <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                      <ClipboardList className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Ordens de Serviço</h3>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {list.length} {list.length === 1 ? 'ordem de serviço' : 'ordens de serviço'}
                      </p>
                    </div>
                  </div>
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Pesquisar..."
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {search ? (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className={cadastroListClasses.cardContent}>
                {loadingList ? (
                  <CadastroListLoading message="Carregando ordens de serviço..." />
                ) : filtered.length === 0 ? (
                  <CadastroListEmpty
                    icon={ClipboardList}
                    title={list.length === 0 ? 'Nenhuma OS encaminhada até agora' : 'Nenhuma OS encontrada'}
                    hint={
                      list.length === 0
                        ? `Aparecem aqui as OS em que a gerenciadora escolher ${providerLabel || 'a sua empresa'} como executora`
                        : 'Tente ajustar a busca'
                    }
                  />
                ) : (
                  <>
                    <CadastroListSummary
                      startItem={1}
                      endItem={filtered.length}
                      total={filtered.length}
                      itemLabel="registro"
                      itemLabelPlural="registros"
                    />
                    <div className="table-scroll">
                      <table className={cadastroListClasses.table}>
                        <thead className="border-b border-gray-200 dark:border-gray-700">
                          <tr>
                            <th className={`${cadastroListClasses.th} w-14 whitespace-nowrap !px-2 sm:!px-3`}>ID</th>
                            <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>OS</th>
                            <th className={cadastroListClasses.th}>Serviço</th>
                            <th className={cadastroListClasses.th}>Local</th>
                            <th className={cadastroListClasses.thCenter}>Situação</th>
                            <th className={cadastroListClasses.thCenter}>Prazo</th>
                            <th className={cadastroListClasses.thCenter}>Executado</th>
                            <th className={cadastroListClasses.thRight}>Ação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                          {filtered.map((os, index) => (
                            <tr key={os.id} className={listTableRowClasses.trNavigable} onClick={() => setSelectedId(os.id)}>
                              <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                                {formatCadastroListId(null, index + 1)}
                              </td>
                              <td className="py-4 pl-2 pr-3 sm:pl-3 sm:pr-6">
                                <div className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">#{os.number}</div>
                                {os.unreadMessages ? (
                                  <div className="mt-1">
                                    <Pill tone="red">
                                      <MessageSquare className="h-3 w-3" />
                                      {os.unreadMessages === 1 ? 'Nova mensagem' : `${os.unreadMessages} novas mensagens`}
                                    </Pill>
                                  </div>
                                ) : null}
                              </td>
                              <td className="max-w-xs px-3 py-4 sm:px-6">
                                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{os.category}</div>
                                <div className="line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{os.description}</div>
                              </td>
                              <td className="px-3 py-4 text-sm text-gray-900 dark:text-gray-100 sm:px-6">{os.location ?? '-'}</td>
                              <td className={cadastroListClasses.tdCenter}>
                                <Pill tone={osStatusTone(os.status)}>{os.statusLabel}</Pill>
                                <div
                                  className={`mt-1 flex items-center justify-center gap-1 text-xs ${
                                    os.authorized ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-gray-400'
                                  }`}
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  {os.authorized ? 'Execução autorizada' : 'Aguardando autorização'}
                                </div>
                              </td>
                              <td className={cadastroListClasses.tdCenter}>{when(os.dueAt)}</td>
                              <td className={cadastroListClasses.tdCenter}>
                                <div className="flex justify-center">
                                  <ProgressBar value={os.percent} />
                                </div>
                              </td>
                              <td className="px-3 py-4 text-right sm:px-6">
                                <button
                                  type="button"
                                  className={btnSoft}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedId(os.id);
                                  }}
                                >
                                  Abrir
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </PageStack>
      </main>
    </div>
  );
}

function InfoTile({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 dark:border-gray-700 dark:bg-gray-800/50">
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </p>
      <div className="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">{children}</div>
    </div>
  );
}

function OsDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const queryClient = useQueryClient();
  const key = ['portal-credenciada', 'os', id];
  const { data: os, isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os-portal/os/${id}`)).data?.data as OsDetail,
  });
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [percent, setPercent] = useState('');
  const [progressPhotos, setProgressPhotos] = useState<Uploaded[]>([]);
  const [message, setMessage] = useState('');
  const { data: messages = [] } = useQuery({
    queryKey: [...key, 'messages'],
    queryFn: async () => ((await api.get(`/gestao-os-portal/os/${id}/messages`)).data?.data ?? []) as Message[],
    refetchInterval: 20_000,
  });
  // Ao sair da OS, atualiza a lista para tirar o aviso de mensagem nova.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: ['portal-credenciada', 'os'], exact: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const photosRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ['portal-credenciada', 'os'] });
  };

  const run = async (fn: () => Promise<void>, ok: string, fail: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await reload();
    } catch (err) {
      toast.error(errMsg(err, fail));
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !os) {
    return <div className={`${cardClass} p-6 text-sm text-gray-500`}>Carregando...</div>;
  }

  const canProgress =
    !!os.authorization && !os.suspended && (os.status === 'IN_PROGRESS' || os.status === 'WAITING_PARTS');
  const closed = os.status === 'CLOSED' || os.status === 'CANCELLED';

  return (
    <div className="space-y-6">
      <button type="button" className={btnSecondary} onClick={onBack}>
        <ArrowLeft className="h-4 w-4" />
        Voltar para a lista
      </button>

      <section className={`${cardClass} p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Ordem de serviço</p>
            <h1 className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-50">
              OS #{os.number} <span className="font-normal text-gray-400">/</span> {os.category}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
              <MapPin className="h-4 w-4" />
              {os.location ?? 'Local não informado'}
            </p>
          </div>
          <Pill tone={osStatusTone(os.status)}>{os.statusLabel}</Pill>
        </div>
        <p className="mt-4 whitespace-pre-wrap rounded-lg bg-gray-50 p-4 text-sm text-gray-800 dark:bg-gray-800/60 dark:text-gray-200">
          {os.description}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <InfoTile icon={AlertTriangle} label="Prioridade">
            {PRIORITY_LABEL[os.priority] ?? os.priority}
          </InfoTile>
          <InfoTile icon={CalendarClock} label="Prazo">
            {when(os.dueAt)}
          </InfoTile>
          <InfoTile icon={UserRound} label="Responsável na gerenciadora">
            {os.gestor ?? '-'}
          </InfoTile>
          <InfoTile icon={Wrench} label="Executado">
            <ProgressBar value={os.percent} />
          </InfoTile>
        </div>
      </section>

      <SectionCard
        icon={ShieldCheck}
        title="Autorização de execução"
        right={
          os.authorization ? (
            <Pill tone="green">{os.authorization.code} · Autorizada</Pill>
          ) : (
            <Pill tone="gray">Aguardando autorização</Pill>
          )
        }
      >
        {os.authorization ? (
          <div className="space-y-4">
            <AuthorizationDetails a={os.authorization} />
            <button
              type="button"
              className={btnSoft}
              onClick={async () => {
                try {
                  await openPdf(`/gestao-os-portal/os/${id}/autorizacao.pdf`);
                } catch {
                  toast.error('Não foi possível abrir o PDF');
                }
              }}
            >
              <Download className="h-4 w-4" />
              Baixar autorização (PDF)
            </button>
          </div>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Quando a gerenciadora autorizar a execução, a autorização aparece aqui e o registro de andamento é liberado.
          </p>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard icon={Wrench} title="Registrar andamento" className="h-full">
          {!canProgress ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {!os.authorization
                ? 'A execução desta OS ainda não foi autorizada pela gerenciadora.'
                : os.suspended
                  ? 'A OS está suspensa pela gerenciadora.'
                  : 'O andamento é registrado quando a OS estiver em execução.'}
            </p>
          ) : (
            <div className="space-y-4">
              <div>
                <label className={labelClass}>
                  O que foi feito <Req />
                </label>
                <textarea
                  className={inputClass}
                  rows={3}
                  placeholder="Descreva o que foi executado"
                  value={progressText}
                  onChange={(e) => setProgressText(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-36">
                  <label className={labelClass}>
                    % executado <Req />
                  </label>
                  <input
                    className={inputClass}
                    inputMode="numeric"
                    placeholder="Ex.: 40"
                    value={percent}
                    onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  />
                </div>
                <div>
                  <input
                    ref={photosRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    className="hidden"
                    onChange={async (e) => {
                      try {
                        setBusy(true);
                        const up = await uploadFiles(e.target.files);
                        setProgressPhotos((prev) => [...prev, ...up]);
                      } catch (err) {
                        toast.error(errMsg(err, 'Não foi possível enviar a foto'));
                      } finally {
                        setBusy(false);
                        e.target.value = '';
                      }
                    }}
                  />
                  <button type="button" className={btnSecondary} disabled={busy} onClick={() => photosRef.current?.click()}>
                    <Camera className="h-4 w-4" />
                    Adicionar fotos
                  </button>
                </div>
              </div>
              {progressPhotos.length ? (
                <p className="text-xs text-gray-500 dark:text-gray-400">{progressPhotos.map((p) => p.name).join(', ')}</p>
              ) : null}
              <button
                type="button"
                className={btnPrimary}
                disabled={busy}
                onClick={() =>
                  run(
                    async () => {
                      await api.post(`/gestao-os-portal/os/${id}/progress`, {
                        description: progressText,
                        percent: Number(percent),
                        photos: progressPhotos,
                      });
                      setProgressText('');
                      setPercent('');
                      setProgressPhotos([]);
                    },
                    'Andamento registrado',
                    'Não foi possível registrar o andamento'
                  )
                }
              >
                Registrar andamento
              </button>
            </div>
          )}
        </SectionCard>

        <SectionCard icon={MessageSquare} title="Conversa com a gerenciadora" className="h-full">
          <div className="space-y-4">
            {messages.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma mensagem nesta OS ainda.</p>
            ) : (
              <ul className="max-h-80 space-y-3 overflow-y-auto pr-1">
                {messages.map((m) =>
                  m.kind === 'system' || !m.author ? (
                    <li key={m.id} className="text-center text-[11px] text-gray-400">
                      {m.content} · {when(m.createdAt)}
                    </li>
                  ) : (
                    <li key={m.id} className={`flex items-end gap-2 ${m.author.company ? 'flex-row-reverse' : ''}`}>
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          m.author.company
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200'
                            : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
                        }`}
                      >
                        {initials(m.author.name)}
                      </span>
                      <div
                        className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm ${
                          m.author.company
                            ? 'rounded-br-sm bg-red-50 text-gray-900 dark:bg-red-950/30 dark:text-gray-100'
                            : 'rounded-bl-sm bg-gray-100 text-gray-900 dark:bg-gray-800 dark:text-gray-100'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-gray-400">
                          <span className="font-semibold text-gray-700 dark:text-gray-200">{m.author.name}</span>
                          <span>{m.author.company || 'Gerenciadora'}</span>
                          <span className="tabular-nums">{when(m.createdAt)}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words">{m.content}</p>
                      </div>
                    </li>
                  )
                )}
              </ul>
            )}
            <textarea
              className={inputClass}
              rows={3}
              placeholder="A mensagem fica registrada na OS, com seu nome, empresa, data e hora."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <button
              type="button"
              className={btnPrimary}
              disabled={busy || !message.trim()}
              onClick={() =>
                run(
                  async () => {
                    await api.post(`/gestao-os-portal/os/${id}/comments`, { content: message });
                    setMessage('');
                  },
                  'Mensagem enviada',
                  'Não foi possível enviar a mensagem'
                )
              }
            >
              <Send className="h-4 w-4" />
              Enviar mensagem
            </button>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        icon={Paperclip}
        title="Documentos da OS"
        right={
          !closed ? (
            <>
              <input
                ref={filesRef}
                type="file"
                multiple
                className="hidden"
                onChange={async (e) => {
                  const files = e.target.files;
                  await run(
                    async () => {
                      const up = await uploadFiles(files);
                      await api.post(`/gestao-os-portal/os/${id}/attachments`, { attachments: up });
                    },
                    'Documento anexado',
                    'Não foi possível anexar'
                  );
                  e.target.value = '';
                }}
              />
              <button type="button" className={btnSoft} disabled={busy} onClick={() => filesRef.current?.click()}>
                <Paperclip className="h-4 w-4" />
                Anexar documento ou foto
              </button>
            </>
          ) : null
        }
      >
        {os.attachments.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum documento anexado.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {os.attachments.map((a, i) => (
              <li key={`${a.url}-${i}`} className="flex flex-wrap items-center gap-3 py-3">
                <span className="rounded-lg bg-gray-100 p-2 dark:bg-gray-800">
                  <Paperclip className="h-4 w-4 text-gray-500" />
                </span>
                <div className="min-w-0">
                  <a
                    href={resolveApiMediaUrl(a.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm font-medium text-red-600 hover:underline dark:text-red-400"
                  >
                    {a.name}
                  </a>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {[a.uploadedByName, when(a.uploadedAt)].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard icon={History} title="Histórico da OS">
        {os.timeline.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Sem registros.</p>
        ) : (
          <ol className="relative ml-2 space-y-5 border-l border-gray-200 dark:border-gray-700">
            {[...os.timeline].reverse().map((item) => (
              <li key={item.id} className="relative pl-6">
                <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-4 ring-white dark:ring-gray-900" />
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {when(item.at)}
                  {item.byName ? ` · ${item.byName}` : ''}
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{item.title}</p>
                {item.detail ? (
                  <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">{item.detail}</p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}

