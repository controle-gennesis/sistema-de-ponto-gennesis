'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { authService } from '@/lib/auth';
import { useBrandingLogo } from '@/hooks/useBrandingLogo';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { postLoginPath } from '@/lib/postLoginPath';
import { PortalPropostas } from './PortalPropostas';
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
const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnPrimary = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900';

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const errMsg = (err: any, fallback: string) => err?.response?.data?.message ?? fallback;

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

  const logout = async () => {
    await authService.logout();
    queryClient.clear();
    router.replace('/auth/login');
  };

  if (loadingUser || !isCredenciada) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-gray-500">Carregando...</div>;
  }

  const providerLabel = me?.provider ? me.provider.tradeName || me.provider.name : '';

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <header className="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            {logoSrc ? <img src={logoSrc} alt={logoAlt} className="h-8 w-auto" /> : null}
            <div>
              <p className="text-sm font-bold">Portal da Credenciada</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{providerLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-gray-600 dark:text-gray-300">{user?.name}</span>
            <button type="button" className={btnSecondary} onClick={logout}>Sair</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        {me?.provider && me.provider.status !== 'ACTIVE' ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            A empresa não está ativa na Rede Credenciada. Você pode consultar as OS, mas não registrar nada.
          </div>
        ) : null}

        {selectedId ? null : <PortalPropostas selectedId={proposalId} onSelect={setProposalId} />}

        {proposalId ? null : selectedId ? (
          <OsDetailView id={selectedId} onBack={() => setSelectedId(null)} />
        ) : (
          <div className={card}>
            <h1 className="text-lg font-bold">Ordens de serviço da empresa</h1>
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
              Aparecem aqui as OS em que a gerenciadora escolheu {providerLabel || 'a sua empresa'} como executora.
            </p>
            {loadingList ? (
              <p className="text-sm text-gray-500">Carregando...</p>
            ) : list.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhuma OS encaminhada para a empresa até agora.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
                  <thead className="text-left text-xs font-semibold uppercase text-gray-500">
                    <tr>
                      <th className="px-2 py-2">OS</th>
                      <th className="px-2 py-2">Serviço</th>
                      <th className="px-2 py-2">Local</th>
                      <th className="px-2 py-2">Situação</th>
                      <th className="px-2 py-2">Prazo</th>
                      <th className="px-2 py-2">Executado</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {list.map((os) => (
                      <tr key={os.id} className="align-top">
                        <td className="px-2 py-2 font-semibold tabular-nums">
                          #{os.number}
                          {os.unreadMessages ? (
                            <div className="mt-1 inline-block rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              {os.unreadMessages === 1 ? 'Nova mensagem' : `${os.unreadMessages} novas mensagens`}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-2 py-2">
                          <div className="font-medium">{os.category}</div>
                          <div className="line-clamp-2 text-xs text-gray-500">{os.description}</div>
                        </td>
                        <td className="px-2 py-2 text-xs">{os.location ?? '—'}</td>
                        <td className="px-2 py-2 text-xs">
                          <div>{os.statusLabel}</div>
                          <div className={os.authorized ? 'text-green-600 dark:text-green-400' : 'text-gray-500'}>
                            {os.authorized ? 'Execução autorizada' : 'Aguardando autorização'}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-xs">{when(os.dueAt)}</td>
                        <td className="px-2 py-2 text-xs tabular-nums">{os.percent == null ? '—' : `${os.percent}%`}</td>
                        <td className="px-2 py-2 text-right">
                          <button type="button" className={btnSecondary} onClick={() => setSelectedId(os.id)}>Abrir</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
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

  if (isLoading || !os) return <div className={card}>Carregando...</div>;

  const canProgress =
    !!os.authorization && !os.suspended && (os.status === 'IN_PROGRESS' || os.status === 'WAITING_PARTS');
  const closed = os.status === 'CLOSED' || os.status === 'CANCELLED';

  return (
    <div className="space-y-4">
      <button type="button" className={btnSecondary} onClick={onBack}>← Voltar para a lista</button>

      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold">OS #{os.number} · {os.category}</h1>
            <p className="text-xs text-gray-500">{os.location ?? 'Local não informado'}</p>
          </div>
          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold dark:bg-gray-800">{os.statusLabel}</span>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm">{os.description}</p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div><dt className="text-gray-500">Prioridade</dt><dd>{PRIORITY_LABEL[os.priority] ?? os.priority}</dd></div>
          <div><dt className="text-gray-500">Prazo</dt><dd>{when(os.dueAt)}</dd></div>
          <div><dt className="text-gray-500">Responsável na gerenciadora</dt><dd>{os.gestor ?? '—'}</dd></div>
          <div><dt className="text-gray-500">Executado</dt><dd>{os.percent == null ? '—' : `${os.percent}%`}</dd></div>
        </dl>
      </div>

      <div className={`${card} space-y-3 ${os.authorization ? 'border-green-300 dark:border-green-800' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Autorização de execução</h2>
          {os.authorization ? (
            <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-200">
              {os.authorization.code} · Autorizada
            </span>
          ) : (
            <span className="rounded-full bg-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
              Aguardando autorização
            </span>
          )}
        </div>
        {os.authorization ? (
          <>
            <AuthorizationDetails a={os.authorization} />
            <button
              type="button"
              className={btnSecondary}
              onClick={async () => {
                try {
                  await openPdf(`/gestao-os-portal/os/${id}/autorizacao.pdf`);
                } catch {
                  toast.error('Não foi possível abrir o PDF');
                }
              }}
            >
              Baixar autorização (PDF)
            </button>
          </>
        ) : (
          <p className="text-xs text-gray-500">
            Quando a gerenciadora autorizar a execução, a autorização aparece aqui e o registro de andamento é liberado.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={`${card} space-y-3`}>
          <h2 className="text-sm font-semibold">Registrar andamento</h2>
          {!canProgress ? (
            <p className="text-xs text-gray-500">
              {!os.authorization
                ? 'A execução desta OS ainda não foi autorizada pela gerenciadora.'
                : os.suspended
                  ? 'A OS está suspensa pela gerenciadora.'
                  : 'O andamento é registrado quando a OS estiver em execução.'}
            </p>
          ) : (
            <>
              <div>
                <label className={labelClass}>O que foi feito *</label>
                <textarea className={inputClass} rows={3} value={progressText} onChange={(e) => setProgressText(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-32">
                  <label className={labelClass}>% executado *</label>
                  <input className={inputClass} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))} />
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
                    Adicionar fotos
                  </button>
                </div>
              </div>
              {progressPhotos.length ? (
                <p className="text-xs text-gray-500">{progressPhotos.map((p) => p.name).join(', ')}</p>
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
            </>
          )}
        </div>

        <div className={`${card} space-y-3`}>
          <h2 className="text-sm font-semibold">Conversa com a gerenciadora</h2>
          {messages.length === 0 ? (
            <p className="text-xs text-gray-500">Nenhuma mensagem nesta OS ainda.</p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {messages.map((m) =>
                m.kind === 'system' || !m.author ? (
                  <li key={m.id} className="text-center text-[11px] text-gray-400">
                    {m.content} · {when(m.createdAt)}
                  </li>
                ) : (
                  <li
                    key={m.id}
                    className={`rounded-lg border p-2 text-sm ${
                      m.author.company
                        ? 'ml-6 border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/20'
                        : 'mr-6 border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-gray-500">
                      <span className="font-semibold text-gray-700 dark:text-gray-200">
                        {m.author.name} <span className="font-normal">· {m.author.company || 'Gerenciadora'}</span>
                      </span>
                      <span className="tabular-nums">{when(m.createdAt)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words">{m.content}</p>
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
            Enviar mensagem
          </button>
        </div>
      </div>

      <div className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Documentos da OS</h2>
          {!closed ? (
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
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => filesRef.current?.click()}>
                Anexar documento ou foto
              </button>
            </>
          ) : null}
        </div>
        {os.attachments.length === 0 ? (
          <p className="text-xs text-gray-500">Nenhum documento anexado.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {os.attachments.map((a, i) => (
              <li key={`${a.url}-${i}`} className="flex flex-wrap items-center gap-2">
                <a href={resolveApiMediaUrl(a.url)} target="_blank" rel="noreferrer" className="text-red-600 hover:underline dark:text-red-400">
                  {a.name}
                </a>
                <span className="text-xs text-gray-500">{[a.uploadedByName, when(a.uploadedAt)].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <h2 className="mb-2 text-sm font-semibold">Histórico da OS</h2>
        {os.timeline.length === 0 ? (
          <p className="text-xs text-gray-500">Sem registros.</p>
        ) : (
          <ol className="space-y-2">
            {[...os.timeline].reverse().map((item) => (
              <li key={item.id} className="border-l-2 border-gray-200 pl-3 dark:border-gray-700">
                <p className="text-xs text-gray-500">{when(item.at)}{item.byName ? ` · ${item.byName}` : ''}</p>
                <p className="text-sm font-medium">{item.title}</p>
                {item.detail ? <p className="whitespace-pre-wrap text-xs text-gray-600 dark:text-gray-300">{item.detail}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
