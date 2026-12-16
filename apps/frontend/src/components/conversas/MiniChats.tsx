'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { BellOff, Ban, ClipboardList, FileSpreadsheet, BarChart3, Mic as IconeMicrofone, Trash2, CalendarDays, CheckCheck, ChevronDown, Image as IconeImagem, MapPin, MessageCircle, Mic, Paperclip, Phone, Plus, Search, SendHorizontal, Smile, UserRound, Video, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { hasStoredAuthToken } from '@/lib/authSession';
import { visibleTabRefetchInterval } from '@/hooks/useVisibleTabRefetchInterval';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { useChatAoVivo } from '@/lib/chatRecursos';
import { ChatCallCard, parseCallContent } from './ChatCallCard';
import { CartaoExtra } from './CartaoExtra';
import { ChatArquivoAcoes, ChatPdfAttachmentCard } from './ChatPdfAttachmentCard';
import { AudioMensagem } from '@/components/chat/AudioMensagem';
import { useTemaChat } from './TemaConversa';
import type { ChatExtra, RespostaDaMensagem } from './chatExtras';
import {
  incomingChatBubbleClass,
  ownChatBubbleClass,
  ownChatBubbleDeletedClass,
  ownChatMetaTextClass,
  ownChatReadCheckClass,
  ownChatReplyAccentClass,
  ownChatReplyBoxClass,
  ownChatReplyTitleClass,
  ownChatUnreadCheckClass,
} from './chatBubbleTheme';
import { fixMojibakeFileName } from '@/lib/fixMojibakeFileName';
import { NotificationCountBadge } from '@/components/ui/NotificationCountBadge';
import { NavTooltip } from '@/components/layout/NavTooltip';
import { FotoPessoa } from './FotoPessoa';
import { SeletorEmojis } from './SeletorEmojis';
import { CriarExtraModal, MenuAnexar } from './AnexarExtra';
import { AgendarModal } from './RecursosDoChat';
import type { NovoExtra, TipoExtra } from './chatExtras';
import { isGennecyBotUser } from '@/lib/gennecyBot';
import { OpcoesGennecy, separarOpcoesGennecy } from '@/components/conversas/OpcoesGennecy';
import AvisoDeSistema from './AvisoDeSistema';

/** Janelinhas de conversa no canto da tela (estilo MSN), para responder sem sair da página. */

type Pessoa = { id: string; name: string; profilePhotoUrl?: string | null };
type Anexo = { id: string; fileName: string; fileUrl: string | null; mimeType: string | null; fileSize?: number | null };
type Mensagem = {
  id: string;
  senderId: string;
  content: string;
  createdAt: string;
  isSystem?: boolean;
  deletedAt?: string | null;
  sender: Pessoa;
  attachments?: Anexo[];
  isRead?: boolean;
  editedAt?: string | null;
  extra?: ChatExtra | null;
  responses?: RespostaDaMensagem[];
  replyTo?: {
    id: string;
    content: string;
    deletedAt?: string | null;
    sender: Pessoa;
    attachments?: Pick<Anexo, 'id' | 'fileName' | 'mimeType'>[];
  } | null;
};
type Chat = {
  id: string;
  chatType: 'DIRECT' | 'GROUP' | 'GROUP_CALL';
  groupName?: string | null;
  groupAvatarUrl?: string | null;
  initiatorId: string;
  initiator: Pessoa;
  recipient: Pessoa | null;
  lastMessageAt: string | null;
  unreadCount?: number;
  participants?: { userId: string; user?: Pessoa }[];
  mute?: { until: string | null } | null;
  messages: Mensagem[];
};
type Janela = { id: string; minimizada: boolean };

const EVENTO = 'mini-chat:open';
const ARMAZEM = 'mini-chats-janelas';
const CHAVE_CONVERSA_ABERTA = 'conversas-selected-chat-id';
const MAXIMO_JANELAS = 3;

/** Abre (ou expande) a janelinha de uma conversa, de qualquer lugar do sistema. */
export function abrirMiniChat(chatId: string) {
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: { chatId } }));
}

const buscarConversas = async (): Promise<Chat[]> => (await api.get('/chats/direct')).data.data;

function useConversas(ligado: boolean) {
  return useQuery({
    queryKey: ['directChats'],
    queryFn: buscarConversas,
    enabled: ligado,
    staleTime: 5_000,
    refetchInterval: () => (ligado ? visibleTabRefetchInterval(8_000) : false),
  });
}

const ehGrupo = (c: Chat) => c.chatType === 'GROUP' || c.chatType === 'GROUP_CALL';
const outraPessoa = (c: Chat, meuId?: string) => (c.initiatorId === meuId ? c.recipient : c.initiator);
const nomeDaConversa = (c: Chat, meuId?: string) =>
  ehGrupo(c) ? c.groupName || (c.chatType === 'GROUP_CALL' ? 'Chamada' : 'Grupo') : outraPessoa(c, meuId)?.name || 'Conversa';
const fotoDaConversa = (c: Chat, meuId?: string) => (ehGrupo(c) ? c.groupAvatarUrl : outraPessoa(c, meuId)?.profilePhotoUrl);
const silenciada = (c: Chat) => Boolean(c.mute && (!c.mute.until || new Date(c.mute.until) > new Date()));

function juntarMensagens(antes: Chat, novo: Chat): Chat {
  const porId = new Map((antes.messages ?? []).map((m) => [m.id, m]));
  (novo.messages ?? []).forEach((m) => porId.set(m.id, m));
  const todas = [...porId.values()].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  return { ...antes, ...novo, messages: todas };
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const duracao = (sec: number) => {
  const t = Math.max(0, Math.floor(sec));
  if (t < 60) return `${t} s`;
  const m = Math.floor(t / 60);
  return t % 60 ? `${m} min ${t % 60} s` : `${m} min`;
};

const diaDaMensagem = (iso: string) => {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
};

/** Horário na lista: hora hoje, "Ontem", dia da semana ou data. */
function horaDaLista(iso: string) {
  const d = new Date(iso);
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((dia(new Date()) - dia(d)) / 86_400_000);
  if (dias <= 0) return hora(iso);
  if (dias === 1) return 'Ontem';
  if (dias < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return d.toLocaleDateString('pt-BR');
}

/** Resumo de uma linha da última mensagem, como na lista do chat. */
function previaDaMensagem(m: Mensagem) {
  if (m.deletedAt) return 'Mensagem apagada';
  const ligacao = parseCallContent(m.content);
  if (ligacao || m.isSystem) {
    if (m.content.startsWith('CALL_LOG:')) {
      try {
        const p = JSON.parse(m.content.slice('CALL_LOG:'.length)) as { type?: string; status?: string; mode?: string };
        const video = p.type === 'video';
        const nome = video ? 'Videochamada' : 'Ligação de voz';
        const icone = video ? '📹 ' : '📞 ';
        if (p.status === 'rejected') return icone + 'Ligação recusada';
        if (p.status === 'cancelled') return icone + 'Ligação cancelada';
        if (p.status === 'missed') return icone + (p.mode === 'group' ? nome + ' não atendida' : video ? 'Videochamada perdida' : 'Ligação perdida');
        return icone + nome;
      } catch {
        /* cai no texto */
      }
    }
    return m.content.startsWith('CALL_') ? '📞 Ligação' : m.content;
  }
  if (m.content && m.content !== '📎' && m.content !== '(anexo)') return m.content;
  const a = m.attachments?.[0];
  if (a) {
    if (a.mimeType?.startsWith('audio/')) return '🎤 Mensagem de voz';
    if (a.mimeType?.startsWith('image/')) return '📷 Foto';
    return `📎 ${fixMojibakeFileName(a.fileName)}`;
  }
  return 'Mensagem';
}

/** Imagens em grade: uma grande, duas ou mais em blocos de 2 colunas. */
function GradeDeImagens({ imagens, preencher }: { imagens: Anexo[]; preencher?: boolean }) {
  const mostrar = imagens.slice(0, 4);
  const sobra = imagens.length - mostrar.length;
  return (
    <div className={clsx('grid w-full gap-0.5 overflow-hidden', preencher ? 'rounded-lg' : 'rounded-lg', mostrar.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
      {mostrar.map((a, i) => {
        const url = resolveApiMediaUrl(a.fileUrl ?? null)!;
        return (
          <a key={a.id} href={url} target="_blank" rel="noreferrer" className="relative block bg-black/5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={fixMojibakeFileName(a.fileName)}
              loading="lazy"
              className={clsx('block w-full object-cover transition-opacity hover:opacity-90', mostrar.length === 1 ? 'max-h-52 min-h-20' : 'aspect-square')}
            />
            {sobra > 0 && i === mostrar.length - 1 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-2xl font-semibold text-white">+{sobra}</span>
            )}
          </a>
        );
      })}
    </div>
  );
}

const ehImagem = (a: Anexo) => Boolean(a.mimeType?.startsWith('image/')) && Boolean(resolveApiMediaUrl(a.fileUrl ?? null));
const ehAudio = (a: Anexo) => Boolean(a.mimeType?.startsWith('audio/')) && Boolean(resolveApiMediaUrl(a.fileUrl ?? null));
const ehVideo = (a: Anexo) => Boolean(a.mimeType?.startsWith('video/')) && Boolean(resolveApiMediaUrl(a.fileUrl ?? null));

async function baixarAnexo(url: string, nome: string) {
  try {
    const res = await api.get('/chats/direct/attachments/download', { params: { url, fileName: nome }, responseType: 'blob', timeout: 30000 });
    const objeto = URL.createObjectURL(res.data as Blob);
    const link = document.createElement('a');
    link.href = objeto;
    link.download = nome;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objeto);
  } catch {
    toast.error('Não foi possível baixar o anexo.');
  }
}

const rotuloDoArquivo = (nome: string, mime: string | null) => {
  const ext = (nome.split('.').pop() || '').toUpperCase();
  return mime === 'application/pdf' || ext === 'PDF' ? 'PDF' : ext && ext.length <= 5 ? ext : 'Arquivo';
};

const ICONES_DA_PREVIA = [
  ['📞 ', Phone],
  ['📹 ', Video],
  ['📷 ', IconeImagem],
  ['🎤 ', Mic],
  ['📎 ', Paperclip],
  ['📊 ', BarChart3],
  ['👤 ', UserRound],
  ['📅 ', CalendarDays],
  ['📍 ', MapPin],
  ['📄 ', FileSpreadsheet],
  ['📋 ', ClipboardList],
] as const;

/** Nas citações, troca o emoji do começo por ícone, que alinha direito com o texto. */
function previaComIcone(texto: string) {
  const Icone = ICONES_DA_PREVIA.find(([emoji]) => texto.startsWith(emoji))?.[1];
  if (!Icone) return texto;
  return (
    <>
      <Icone size={13} strokeWidth={2.2} className="mr-1 inline-block shrink-0 align-[-2px]" aria-hidden />
      {texto.slice(texto.indexOf(' ') + 1)}
    </>
  );
}

/** Cartões feitos para a tela cheia: aqui ficam um pouco menores, para caber na janelinha. */
const ENCOLHER = { zoom: 0.82 } as React.CSSProperties;

function Bolha({
  m,
  minha,
  grupo,
  primeira,
  meuId,
  chat,
  onResponder,
  onConversar,
  onOpcao,
}: {
  m: Mensagem;
  minha: boolean;
  grupo: boolean;
  primeira: boolean;
  meuId?: string;
  chat: Chat;
  onResponder: (m: Mensagem, valores: string[]) => void;
  onConversar: (userId: string) => void;
  /** Só na última mensagem da Gennecy: as opções viram botões. */
  onOpcao?: (valor: string) => void;
}) {
  const metaClass = minha ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400';
  const meta = (
    <>
      {m.editedAt && !m.deletedAt && <span>(editada)</span>}
      <span>{hora(m.createdAt)}</span>
      {minha && !m.deletedAt && (
        <CheckCheck size={14} strokeWidth={2.4} className={m.isRead ? ownChatReadCheckClass : ownChatUnreadCheckClass} />
      )}
    </>
  );
  const cor = minha
    ? clsx(ownChatBubbleClass, primeira && 'rounded-tr-[4px]')
    : clsx(incomingChatBubbleClass, primeira && 'rounded-tl-[4px]');

  // Ligação: o mesmo cartão do chat em tela cheia.
  const call = parseCallContent(m.content);
  if (call) {
    return (
      <div className={clsx('flex', minha ? 'justify-end' : 'justify-start', primeira ? 'mt-2' : 'mt-0.5')}>
        <div className={clsx('w-[16.5rem] max-w-[88%] overflow-hidden rounded-xl shadow-sm', cor)}>
          <ChatCallCard call={call} isOwn={minha} meta={meta} semResposta={call.started && call.mode !== 'group' && Date.now() - new Date(m.createdAt).getTime() > 60_000} />
        </div>
      </div>
    );
  }
  if (m.isSystem) {
    return (
      <div className="flex justify-center px-2 py-1.5">
        <AvisoDeSistema texto={m.content ?? ''} criadoEm={m.createdAt} />
      </div>
    );
  }

  const apagada = Boolean(m.deletedAt);
  const anexos = apagada ? [] : (m.attachments ?? []);
  // Enquete, contato, evento e localização já aparecem no cartão; o texto é só para a lista e apps antigos.
  const texto = !apagada && !m.extra && m.content && m.content !== '📎' && m.content !== '(anexo)' ? m.content : '';
  const gennecy = onOpcao && texto ? separarOpcoesGennecy(texto.replace(/^🤖\s*Gennecy:\s*/i, '')) : null;
  const imagens = anexos.filter(ehImagem);
  const outros = anexos.filter((a) => !ehImagem(a) && resolveApiMediaUrl(a.fileUrl ?? null));
  const soImagens = anexos.length > 0 && imagens.length === anexos.length && !texto;
  const soArquivo = anexos.length === 1 && outros.length === 1 && !ehAudio(outros[0]!) && !ehVideo(outros[0]!) && !texto;
  const soAudio = anexos.length > 0 && outros.length === anexos.length && outros.every(ehAudio) && !texto;
  const extra = !apagada ? m.extra : null;
  const extraFino = Boolean(extra);
  const horaNoCartao =
    extra?.type === 'contact' || extra?.type === 'location' || extra?.type === 'orcamento' || extra?.type === 'ficha' || extra?.type === 'poll' || extra?.type === 'event';
  // Arquivo com legenda: os botões Ver / Salvar vão embaixo do texto.
  const arquivosComTexto = texto ? outros.filter((a) => !ehAudio(a) && !ehVideo(a)) : [];
  const comCitacao = Boolean(m.replyTo) && !apagada;

  return (
    <div className={clsx('flex', minha ? 'justify-end' : 'justify-start', primeira ? 'mt-2' : 'mt-0.5')}>
      <div className={clsx('flex min-w-0 max-w-[88%] flex-col', minha ? 'items-end' : 'items-start')}>
        <div
          className={clsx(
            'relative inline-flex w-max min-w-0 max-w-full flex-col items-start overflow-hidden rounded-xl shadow-sm',
            extraFino ? 'p-[3px]' : soImagens ? 'w-60 p-1' : imagens.length > 0 ? 'w-60 p-1' : soArquivo ? 'w-[15rem] !max-w-full p-0' : arquivosComTexto.length > 0 ? '!w-[19rem] !max-w-full p-2' : soAudio ? 'p-1.5' : 'px-2.5 py-1.5',
            apagada
              ? minha
                ? ownChatBubbleDeletedClass
                : 'border border-gray-200 bg-white/70 text-gray-500 dark:border-gray-700 dark:bg-gray-800/75 dark:text-gray-400'
              : cor,
          )}
        >
          {grupo && !minha && primeira && !soImagens && !extraFino && (
            <span className="mb-1 block text-[13px] font-semibold leading-[18px] text-red-600 dark:text-red-400">{m.sender?.name}</span>
          )}

          {apagada ? (
            <p className="text-sm italic opacity-80">
              <Ban size={15} className="mr-1.5 inline-block shrink-0 align-[-3px]" aria-hidden />
              Mensagem apagada
            </p>
          ) : (
            <>
              {comCitacao && m.replyTo && (
                <div
                  className={clsx(
                    'mb-1.5 flex min-w-[12rem] max-w-full items-stretch self-stretch overflow-hidden rounded-lg',
                    // Quase encostado na borda do balão, como no chat em tela cheia.
                    soImagens || extraFino ? 'mt-0.5' : grupo && !minha && primeira ? 'mt-0.5 -mx-1.5' : '-mx-1.5 -mt-0.5',
                    minha ? ownChatReplyBoxClass : 'bg-black/[0.05] dark:bg-white/10',
                  )}
                >
                  <span className={clsx('w-1 shrink-0 self-stretch', minha ? ownChatReplyAccentClass : 'bg-red-500')} aria-hidden />
                  <span className="min-w-0 flex-1 px-2.5 py-2">
                    <span className={clsx('block truncate text-[13px] font-semibold leading-tight', minha ? ownChatReplyTitleClass : 'text-red-600 dark:text-red-400')}>
                      {m.replyTo.sender?.name}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug opacity-80 [overflow-wrap:anywhere]">
                      {previaComIcone(
                        m.replyTo.deletedAt
                          ? 'Mensagem apagada'
                          : m.replyTo.content && m.replyTo.content !== '📎'
                            ? m.replyTo.content
                            : m.replyTo.attachments?.[0]
                              ? `📎 ${fixMojibakeFileName(m.replyTo.attachments[0].fileName)}`
                              : 'Mensagem',
                      )}
                    </span>
                  </span>
                </div>
              )}

              {extra && (
                <div style={horaNoCartao && (extra.type === 'orcamento' || extra.type === 'ficha') ? undefined : ENCOLHER} className="max-w-full">
                <CartaoExtra
                  extra={extra}
                  respostas={m.responses ?? []}
                  meuId={meuId}
                  foto={extra.type === 'contact' ? extra.photo : null}
                  onResponder={(valores) => onResponder(m, valores)}
                  onConversar={onConversar}
                  isOwn={minha}
                  meta={horaNoCartao ? <span className={clsx('inline-flex items-center gap-1', metaClass)}>{meta}</span> : null}
                  membros={chat.participants?.map((p) => ({ id: p.userId, name: p.user?.name ?? '' }))}
                  autorId={m.senderId}
                />
                </div>
              )}

              {imagens.length > 0 && <GradeDeImagens imagens={imagens} />}

              {outros.map((a) => {
                const url = resolveApiMediaUrl(a.fileUrl ?? null)!;
                const nome = fixMojibakeFileName(a.fileName) || 'Anexo';
                if (ehAudio(a)) {
                  return (
                    <div key={a.id} style={ENCOLHER}>
                    <AudioMensagem
                      key={a.id}
                      src={url}
                      doCliente={!minha}
                      fundoClaro={minha}
                      foto={<FotoPessoa foto={m.sender?.profilePhotoUrl} className="h-10 w-10" />}
                      hora={hora(m.createdAt)}
                      status={m.isRead ? 'read' : 'delivered'}
                    />
                    </div>
                  );
                }
                if (ehVideo(a)) {
                  return <video key={a.id} controls preload="metadata" src={url} className="max-h-64 w-full rounded-lg bg-black" />;
                }
                return (
                  <div key={a.id} className="w-full">
                  <ChatPdfAttachmentCard
                    fileName={nome}
                    fileSize={a.fileSize ?? null}
                    typeLabel={rotuloDoArquivo(nome, a.mimeType)}
                    isOwn={minha}
                    preencher={soArquivo}
                    acoesFora={Boolean(texto) && !soArquivo}
                    previaUrl={url}
                    meta={soArquivo ? meta : undefined}
                    onOpen={() => window.open(url, '_blank', 'noreferrer')}
                    onSave={() => void baixarAnexo(url, nome)}
                  />
                  </div>
                );
              })}

              {texto && <p className={clsx('whitespace-pre-wrap text-[13px] leading-snug [overflow-wrap:anywhere]', anexos.length > 0 && 'mt-1.5', imagens.length > 0 && 'px-1.5')}>{gennecy?.texto ?? texto}</p>}
              {gennecy?.opcoes.length && onOpcao ? <OpcoesGennecy opcoes={gennecy.opcoes} onEscolher={onOpcao} /> : null}
            </>
          )}

          {!soArquivo && !soAudio && !horaNoCartao && !soImagens && (
            <span className={clsx('mt-0.5 flex items-center gap-1 self-end text-[11px] leading-none', imagens.length > 0 && 'px-1.5 pb-0.5', metaClass)}>{meta}</span>
          )}
          {arquivosComTexto.map((a) => {
            const url = resolveApiMediaUrl(a.fileUrl ?? null)!;
            const nome = fixMojibakeFileName(a.fileName) || 'Anexo';
            return (
              <ChatArquivoAcoes
                key={`acoes-${a.id}`}
                isOwn={minha}
                className="-mx-2 -mb-2 mt-1.5 !w-[calc(100%+1rem)]"
                onOpen={() => window.open(url, '_blank', 'noreferrer')}
                onSave={() => void baixarAnexo(url, nome)}
              />
            );
          })}
          {soImagens && (
            <span className="pointer-events-none absolute bottom-2 right-3 flex items-center gap-1 text-[11px] leading-none text-white [filter:drop-shadow(0_1px_3px_rgba(0,0,0,0.8))]">
              <span>{hora(m.createdAt)}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Um quadrado: abrir a janela (como o "maximizar" do Windows). */
function IconeMaximizar({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="3" y="3" width="10" height="10" rx="1.5" />
    </svg>
  );
}

/** Dois quadrados sobrepostos: voltar a janela para o tamanho pequeno ("restaurar"). */
function IconeRestaurar({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="2.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M5.5 5.5V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 13.5 4v5a1.5 1.5 0 0 1-1.5 1.5h-1.5" />
    </svg>
  );
}

function JanelaDeConversa({
  chat,
  minimizada,
  meuId,
  escrevendo,
  avisar,
  onAlternar,
  onFechar,
  onConversar,
}: {
  chat: Chat;
  minimizada: boolean;
  meuId?: string;
  escrevendo: boolean;
  avisar: (chatId: string, kind: 'typing' | 'recording' | 'stop') => void;
  onAlternar: () => void;
  onFechar: () => void;
  onConversar: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [emojis, setEmojis] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const ultimaLida = useRef('');
  const caixa = useRef<HTMLDivElement>(null);
  const { atributosTema } = useTemaChat(meuId, chat.id);
  const [entrou, setEntrou] = useState(false);
  useEffect(() => {
    const t = window.requestAnimationFrame(() => setEntrou(true));
    return () => window.cancelAnimationFrame(t);
  }, []);

  const { data } = useQuery({
    queryKey: ['directChat', chat.id],
    enabled: !minimizada,
    staleTime: 3_000,
    refetchInterval: () => visibleTabRefetchInterval(6_000),
    queryFn: async () => {
      const guardado = queryClient.getQueryData<Chat>(['directChat', chat.id]);
      const ultima = guardado?.messages?.[guardado.messages.length - 1];
      if (guardado && ultima?.createdAt) {
        const novo = (await api.get(`/chats/direct/${chat.id}`, { params: { since: ultima.createdAt } })).data.data as Chat;
        return novo.messages?.length ? juntarMensagens(guardado, novo) : { ...guardado, ...novo, messages: guardado.messages };
      }
      return (await api.get(`/chats/direct/${chat.id}`)).data.data as Chat;
    },
  });
  const mensagens = useMemo(
    () =>
      (data?.messages ?? [])
        .filter((m) => (!m.isSystem || m.content) && !/^CALL_STARTED:/.test(m.content ?? ''))
        .slice(-60),
    [data],
  );
  const ultimoId = mensagens[mensagens.length - 1]?.id ?? '';
  const naoLidas = chat.unreadCount ?? 0;

  // Desce até a última mensagem ao abrir e quando chega mensagem.
  useEffect(() => {
    if (!minimizada) fim.current?.scrollIntoView({ block: 'end' });
  }, [ultimoId, minimizada]);

  // Janela aberta e à vista: conta como lida.
  useEffect(() => {
    if (minimizada || !ultimoId || (!naoLidas && ultimaLida.current === ultimoId)) return;
    ultimaLida.current = ultimoId;
    void api
      .patch(`/chats/direct/${chat.id}/read`)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['directChats'] });
        void queryClient.invalidateQueries({ queryKey: ['chat-unread-count'] });
      })
      .catch(() => undefined);
  }, [minimizada, ultimoId, naoLidas, chat.id, queryClient]);

  // Menu do "+": mensagens especiais e agendamento, como na tela cheia.
  const [menuAnexar, setMenuAnexar] = useState(false);
  const [criandoExtra, setCriandoExtra] = useState<TipoExtra | null>(null);
  const [agendando, setAgendando] = useState(false);
  const { data: usuarios = [] } = useQuery({
    queryKey: ['chatUsersMini'],
    queryFn: async (): Promise<(Pessoa & { employee?: { department?: string | null } | null })[]> => (await api.get('/chats/direct/users')).data.data,
    enabled: criandoExtra === 'contact',
    staleTime: 60_000,
  });

  // Gravação de voz: o botão do microfone aparece enquanto não há texto.
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const trechos = useRef<Blob[]>([]);
  const cancelada = useRef(false);

  const pararMicrofone = () => {
    gravador.current?.stream.getTracks().forEach((t) => t.stop());
  };

  const iniciarGravacao = async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Seu navegador não permite gravar áudio.');
      return;
    }
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      const rec = tipo ? new MediaRecorder(fluxo, { mimeType: tipo }) : new MediaRecorder(fluxo);
      trechos.current = [];
      cancelada.current = false;
      rec.ondataavailable = (e) => e.data.size && trechos.current.push(e.data);
      rec.onstop = () => {
        pararMicrofone();
        setGravando(false);
        if (cancelada.current || !trechos.current.length) return;
        const mime = rec.mimeType || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : 'webm';
        void enviar([new File(trechos.current, `mensagem-de-voz-${Date.now()}.${ext}`, { type: mime })]);
      };
      gravador.current = rec;
      rec.start();
      setSegundos(0);
      setGravando(true);
      avisar(chat.id, 'recording');
    } catch {
      toast.error('Não foi possível usar o microfone. Libere o acesso no navegador.');
    }
  };

  const terminarGravacao = (enviarAudio: boolean) => {
    cancelada.current = !enviarAudio;
    if (gravador.current?.state === 'recording') gravador.current.stop();
    else {
      pararMicrofone();
      setGravando(false);
    }
    avisar(chat.id, 'stop');
  };

  useEffect(() => {
    if (!gravando) return;
    const t = window.setInterval(() => setSegundos((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [gravando]);

  // Minimizou ou fechou durante a gravação: descarta.
  useEffect(() => {
    if (minimizada && gravando) terminarGravacao(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minimizada]);
  useEffect(() => () => {
    cancelada.current = true;
    if (gravador.current?.state === 'recording') gravador.current.stop();
    else pararMicrofone();
  }, []);

  // Enquete, evento e comunicado: responde direto do cartão.
  const responder = (msg: Mensagem, valores: string[]) => {
    if (!meuId) return;
    const chave = ['directChat', chat.id];
    const eu: Pessoa = { id: meuId, name: 'Você' };
    queryClient.setQueryData(chave, (old: Chat | undefined) =>
      old
        ? {
            ...old,
            messages: old.messages.map((x) =>
              x.id === msg.id
                ? { ...x, responses: [...(x.responses ?? []).filter((r) => r.userId !== meuId), ...valores.map((value) => ({ userId: meuId, value, user: eu }))] }
                : x,
            ),
          }
        : old,
    );
    api
      .post(`/chats/direct/messages/${msg.id}/responses`, { values: valores })
      .catch(() => toast.error('Não foi possível responder'))
      .finally(() => queryClient.invalidateQueries({ queryKey: chave }));
  };

  const responderGennecy = async (valor: string) => {
    try {
      const form = new FormData();
      form.append('chatId', chat.id);
      form.append('content', valor);
      await api.post('/chats/direct/messages', form);
      void queryClient.invalidateQueries({ queryKey: ['directChat', chat.id] });
      // A resposta da Gennecy chega um instante depois.
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['directChat', chat.id] }), 3500);
    } catch {
      toast.error('Não foi possível enviar.');
    }
  };

  const enviar = async (soArquivos?: File[], extra?: NovoExtra) => {
    const conteudo = soArquivos || extra ? '' : texto.trim();
    const lista = soArquivos ?? (extra ? [] : arquivos);
    if ((!conteudo && !lista.length && !extra) || enviando) return;
    setEnviando(true);
    try {
      const form = new FormData();
      form.append('chatId', chat.id);
      form.append('content', conteudo);
      if (extra) form.append('extra', JSON.stringify(extra));
      lista.forEach((f) => form.append('attachments', f));
      const res = await api.post('/chats/direct/messages', form);
      const enviada = res.data?.data as Mensagem | undefined;
      const guardado = queryClient.getQueryData<Chat>(['directChat', chat.id]);
      if (guardado && enviada) {
        queryClient.setQueryData(['directChat', chat.id], juntarMensagens(guardado, { ...guardado, messages: [enviada] }));
      }
      if (!soArquivos && !extra) {
        setTexto('');
        setArquivos([]);
      }
      setCriandoExtra(null);
      setEmojis(false);
      avisar(chat.id, 'stop');
      void queryClient.invalidateQueries({ queryKey: ['directChats'] });
      campo.current?.focus();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string; message?: string } } })?.response?.data;
      toast.error(msg?.error || msg?.message || 'Não foi possível enviar.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      ref={caixa}
      data-minichat
      className={clsx(
        'pointer-events-auto flex w-[400px] transition-[height,opacity] duration-300 ease-out flex-col overflow-hidden rounded-t-lg border border-b-0 border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900',
        entrou ? 'opacity-100' : 'opacity-0',
        minimizada ? 'h-11' : 'h-[560px] max-h-[calc(100dvh-5rem)]',
      )}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onAlternar}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onAlternar()}
        className="flex h-11 shrink-0 cursor-pointer select-none items-center gap-2.5 border-b border-gray-200 bg-white pl-3 pr-2 text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
      >
        <FotoPessoa foto={fotoDaConversa(chat, meuId)} className="h-7 w-7" />
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="block truncate text-[14px] font-semibold leading-tight">{nomeDaConversa(chat, meuId)}</span>
          {escrevendo && <span className="block text-[10.5px] leading-3 text-red-600 dark:text-red-400">digitando…</span>}
        </span>
        {naoLidas > 0 && minimizada && (
          <NotificationCountBadge count={naoLidas} inline />
        )}
        {(
          [
            [minimizada ? IconeMaximizar : IconeRestaurar, minimizada ? 'Abrir' : 'Minimizar', onAlternar],
            [X, 'Fechar', onFechar],
          ] as const
        ).map(([Icone, rotulo, acao]) => (
          <button
            key={rotulo}
            type="button"
            title={rotulo}
            aria-label={rotulo}
            onClick={(e) => {
              e.stopPropagation();
              acao();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <Icone size={15} />
          </button>
        ))}
      </div>

      {(
        <div {...atributosTema} className={clsx('app-theme-bg relative flex min-h-0 flex-1 flex-col overflow-hidden', minimizada && 'pointer-events-none')} aria-hidden={minimizada}>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {mensagens.map((m, i) => {
              const anterior = mensagens[i - 1];
              const novoDia = !anterior || new Date(anterior.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
              // Uma sequência da mesma pessoa (ligações inclusive) só tem a quina de cima na primeira mensagem.
              const primeira = novoDia || anterior.senderId !== m.senderId || (Boolean(anterior.isSystem) && !parseCallContent(anterior.content));
              return (
                <div key={m.id}>
                  {novoDia && (
                    <div className="pointer-events-none sticky top-0 z-20 my-3 flex justify-center">
                      <span className="rounded-md bg-white px-2.5 py-1 text-xs text-gray-600 shadow-sm dark:bg-gray-800 dark:text-gray-300">
                        {new Date(m.createdAt).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
                      </span>
                    </div>
                  )}
                  <Bolha
                    m={m}
                    minha={m.senderId === meuId}
                    grupo={ehGrupo(chat)}
                    primeira={primeira}
                    meuId={meuId}
                    chat={chat}
                    onResponder={responder}
                    onConversar={onConversar}
                    onOpcao={i === mensagens.length - 1 && isGennecyBotUser(m.sender as never) ? responderGennecy : undefined}
                  />
                </div>
              );
            })}
            {!mensagens.length && <p className="py-10 text-center text-xs text-gray-400">Carregando…</p>}
            <div ref={fim} />
          </div>

          {arquivos.length > 0 && (
            <div className="flex flex-wrap gap-1 border-t border-gray-100 px-2 py-1 dark:border-gray-800">
              {arquivos.map((f, i) => (
                <span key={i} className="flex max-w-full items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] dark:bg-gray-800">
                  <span className="max-w-[170px] truncate">{f.name}</span>
                  <button type="button" aria-label="Remover arquivo" onClick={() => setArquivos((l) => l.filter((_, n) => n !== i))}>
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="relative shrink-0 px-2 pb-2 pt-1">
            {emojis && (
              <SeletorEmojis
                onEscolher={(e) => {
                  setTexto((t) => t + e);
                  campo.current?.focus();
                }}
                className="absolute bottom-full left-1 z-10 mb-1 !h-[280px] w-[320px]"
              />
            )}
            <div className="relative flex items-end gap-0.5 rounded-[26px] bg-white p-1.5 dark:bg-gray-900">
              {gravando && (
                <div className="absolute inset-0 z-[5] flex items-center gap-2 rounded-[26px] bg-white p-1.5 dark:bg-gray-900">
                  <button
                    type="button"
                    aria-label="Cancelar gravação"
                    onClick={() => terminarGravacao(false)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    <Trash2 size={18} />
                  </button>
                  <span className="flex flex-1 items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
                    <span className="tabular-nums">{`${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`}</span>
                    <span className="text-gray-400">Gravando…</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Enviar áudio"
                    onClick={() => terminarGravacao(true)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 dark:bg-red-900/30 dark:text-red-400"
                  >
                    <SendHorizontal size={17} />
                  </button>
                </div>
              )}
            <input
              ref={entrada}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                setArquivos((l) => [...l, ...Array.from(e.target.files ?? [])].slice(0, 10));
                e.target.value = '';
              }}
            />
            <div className="relative shrink-0">
              {menuAnexar && (
                <MenuAnexar
                  onArquivo={() => entrada.current?.click()}
                  onExtra={setCriandoExtra}
                  onAgendar={() => setAgendando(true)}
                  onFechar={() => setMenuAnexar(false)}
                />
              )}
              <button
                type="button"
                aria-label="Anexar"
                aria-expanded={menuAnexar}
                onClick={() => setMenuAnexar((v) => !v)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <Plus size={20} className={clsx('transition-transform duration-200', menuAnexar && 'rotate-45')} />
              </button>
            </div>
            <button
              type="button"
              aria-label="Emojis"
              onClick={() => setEmojis((v) => !v)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <Smile size={18} />
            </button>
            <textarea
              ref={campo}
              rows={1}
              value={texto}
              placeholder="Digite uma mensagem"
              onChange={(e) => {
                setTexto(e.target.value);
                if (e.target.value) avisar(chat.id, 'typing');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void enviar();
                }
              }}
              className="max-h-24 min-h-9 min-w-0 flex-1 resize-none !border-0 !bg-transparent !shadow-none !ring-0 !outline-none px-2 py-2 text-[14px] leading-5 text-gray-900 outline-none placeholder:text-gray-500 dark:text-gray-100"
            />
            {texto.trim() || arquivos.length ? (
              <button
                type="button"
                aria-label="Enviar"
                disabled={enviando}
                onClick={() => void enviar()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50"
              >
                <SendHorizontal size={17} />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Gravar áudio"
                disabled={enviando}
                onClick={() => void iniciarGravacao()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50"
              >
                <IconeMicrofone size={18} />
              </button>
            )}
            </div>
          </div>
        </div>
      )}
      <CriarExtraModal
        tipo={criandoExtra}
        pessoas={usuarios
          .filter((u) => u.id !== meuId && !isGennecyBotUser(u as never))
          .map((u) => ({ id: u.id, name: u.name, foto: resolveApiMediaUrl(u.profilePhotoUrl ?? null), setor: u.employee?.department }))}
        enviando={enviando}
        onClose={() => setCriandoExtra(null)}
        onEnviar={(extra) => void enviar(undefined, extra)}
      />
      {agendando && (
        <AgendarModal chatId={chat.id} textoInicial={texto} onClose={() => setAgendando(false)} onAgendada={() => setTexto('')} />
      )}
    </div>
  );
}

/** Janelinhas fixas no rodapé, à direita. Some dentro da tela cheia do chat. */
export function MiniChats() {
  const { user } = usePermissions();
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const naTelaCheia = Boolean(pathname?.startsWith('/ponto/conversas'));
  const pronto = hasStoredAuthToken() && !!user?.id;
  const [janelas, setJanelas] = useState<Janela[]>([]);
  const [carregado, setCarregado] = useState(false);
  const anterior = useRef<Record<string, number> | null>(null);

  const { data: conversas = [] } = useConversas(pronto && !naTelaCheia);
  const { escrevendo, avisar } = useChatAoVivo(pronto && !naTelaCheia && janelas.length > 0);

  useEffect(() => {
    try {
      const salvo = JSON.parse(sessionStorage.getItem(ARMAZEM) || '[]');
      if (Array.isArray(salvo)) setJanelas(salvo.slice(0, MAXIMO_JANELAS));
    } catch {
      /* sem janelas guardadas */
    }
    setCarregado(true);
  }, []);
  useEffect(() => {
    if (carregado) sessionStorage.setItem(ARMAZEM, JSON.stringify(janelas));
  }, [janelas, carregado]);

  const abrir = useCallback((id: string, minimizada: boolean) => {
    setJanelas((atuais) => {
      const existente = atuais.find((j) => j.id === id);
      if (existente) {
        // Mensagem nova numa janela minimizada: ela vai para a ponta direita.
        if (minimizada && existente.minimizada) return [existente, ...atuais.filter((j) => j.id !== id)];
        return atuais.map((j) => (j.id === id ? { ...j, minimizada: j.minimizada && minimizada } : j));
      }
      // Conversa com mensagem nova entra na ponta direita; as abertas à mão vão entrando à esquerda.
      return minimizada ? [{ id, minimizada }, ...atuais].slice(0, MAXIMO_JANELAS) : [...atuais, { id, minimizada }].slice(-MAXIMO_JANELAS);
    });
  }, []);

  useEffect(() => {
    const aoPedir = (e: Event) => {
      const id = (e as CustomEvent<{ chatId?: string }>).detail?.chatId;
      if (id) abrir(id, false);
    };
    window.addEventListener(EVENTO, aoPedir);
    return () => window.removeEventListener(EVENTO, aoPedir);
  }, [abrir]);

  // Clicar fora de uma janela aberta minimiza.
  const algumaAberta = janelas.some((j) => !j.minimizada);
  useEffect(() => {
    if (!algumaAberta) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as HTMLElement | null;
      // Janelas de aviso do sistema (toasts, menus) não contam como "fora".
      if (!alvo || alvo.closest('[data-minichat], [role="dialog"]') || !alvo.isConnected) return;
      setJanelas((l) => (l.some((j) => !j.minimizada) ? l.map((j) => (j.minimizada ? j : { ...j, minimizada: true })) : l));
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [algumaAberta]);

  // Mensagem nova numa conversa que não está aberta: a janela aparece minimizada.
  useEffect(() => {
    if (!conversas.length) return;
    const agora: Record<string, number> = {};
    conversas.forEach((c) => (agora[c.id] = c.unreadCount ?? 0));
    const antes = anterior.current;
    anterior.current = agora;
    if (!antes) return;
    conversas.forEach((c) => {
      if ((agora[c.id] ?? 0) > (antes[c.id] ?? 0) && !silenciada(c) && c.chatType !== 'GROUP_CALL') abrir(c.id, true);
    });
  }, [conversas, abrir]);

  // Dentro da tela cheia as janelas ficam fora e a leitura é dela; ao voltar, recomeça do zero.
  useEffect(() => {
    if (naTelaCheia) anterior.current = null;
  }, [naTelaCheia]);

  // Telas com barra fixa embaixo (orçamento, relatório fotográfico) marcam a barra com
  // data-barra-inferior: as janelas sobem a altura dela para não ficarem atrás.
  const [alturaDaBarra, setAlturaDaBarra] = useState(0);
  const temJanela = janelas.length > 0;
  useEffect(() => {
    if (!temJanela) return;
    const medir = () =>
      setAlturaDaBarra(
        Math.max(0, ...Array.from(document.querySelectorAll<HTMLElement>('[data-barra-inferior]'), (el) => el.offsetHeight))
      );
    medir();
    const id = window.setInterval(medir, 500);
    return () => window.clearInterval(id);
  }, [temJanela]);

  if (!pronto || naTelaCheia || !janelas.length) return null;

  const visiveis = janelas
    .map((j) => ({ j, chat: conversas.find((c) => c.id === j.id) }))
    .filter((x): x is { j: Janela; chat: Chat } => Boolean(x.chat));

  return (
    <div
      className="pointer-events-none fixed right-4 z-[55] hidden flex-row-reverse items-end gap-3 md:flex"
      style={{ bottom: alturaDaBarra }}
    >
      {visiveis.map(({ j, chat }) => (
        <JanelaDeConversa
          key={j.id}
          chat={chat}
          minimizada={j.minimizada}
          meuId={user?.id}
          escrevendo={Object.keys(escrevendo[chat.id] ?? {}).length > 0}
          avisar={avisar}
          onAlternar={() => setJanelas((l) => l.map((x) => (x.id === j.id ? { ...x, minimizada: !x.minimizada } : x)))}
          onFechar={() => setJanelas((l) => l.filter((x) => x.id !== j.id))}
          onConversar={(userId) => {
            void api.post('/chats/direct', { recipientId: userId }).then((r) => {
              const id = r.data?.data?.id as string | undefined;
              if (!id) return;
              void queryClient.invalidateQueries({ queryKey: ['directChats'] });
              abrir(id, false);
            });
          }}
        />
      ))}
    </div>
  );
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Botão de chat da barra do topo: o ícone abre o chat; a setinha lista as conversas em janelinha. */
export function BotaoChatComLista({ naoLidas }: { naoLidas: number }) {
  const { user } = usePermissions();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const raiz = useRef<HTMLDivElement>(null);
  const [filtro, setFiltro] = useState<'tudo' | 'naoLidas'>('tudo');
  const { data: conversas = [], isLoading } = useConversas(aberto && hasStoredAuthToken() && !!user?.id);
  const { data: online } = useQuery({
    queryKey: ['chatOnline'],
    queryFn: async (): Promise<string[]> => (await api.get('/chats/direct/online')).data.data,
    enabled: aberto && hasStoredAuthToken() && !!user?.id,
    staleTime: 10_000,
  });

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => !raiz.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  const visiveis = conversas.filter((c) => c.chatType !== 'GROUP_CALL');
  const totalNaoLidas = visiveis.filter((c) => (c.unreadCount ?? 0) > 0).length;
  const lista = visiveis
    .filter((c) => filtro === 'tudo' || (c.unreadCount ?? 0) > 0)
    .filter((c) => semAcento(nomeDaConversa(c, user?.id)).includes(semAcento(busca)))
    .sort((a, b) => +new Date(b.lastMessageAt ?? 0) - +new Date(a.lastMessageAt ?? 0))
    .slice(0, 40);

  return (
    <div ref={raiz} className="relative flex items-center">
      {/* A dica fica só no ícone (não na setinha nem na lista) e some ao abrir a lista. */}
      <NavTooltip label={aberto ? '' : 'Chat'}>
      <Link
        href="/ponto/conversas"
        aria-label={`Chat${naoLidas > 0 ? `, ${naoLidas} não lidas` : ''}`}
        className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 transition-colors hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
      >
        <MessageCircle className="h-5 w-5" />
        <NotificationCountBadge count={naoLidas} rail />
      </Link>
      </NavTooltip>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-label="Listar conversas"
        aria-expanded={aberto}
        className="-ml-5 flex h-10 w-12 shrink-0 items-center justify-end rounded-r-full bg-gray-200/80 pr-2 text-gray-600 transition-colors hover:bg-gray-300/80 dark:bg-gray-700/70 dark:text-gray-300 dark:hover:bg-gray-600/80"
      >
        <ChevronDown size={14} strokeWidth={2.5} className={clsx('transition-transform duration-200', aberto && 'rotate-180')} />
      </button>
      {aberto && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-[70] flex max-h-[calc(100dvh-5.5rem)] w-[22rem] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900">
          <div className="shrink-0 px-4 pb-3 pt-4">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                autoFocus
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar conversa..."
                className="h-10 w-full rounded-lg !border-0 bg-gray-100 pl-11 pr-4 text-sm text-gray-900 !outline-none !ring-0 placeholder:text-gray-500 focus:bg-gray-100 dark:bg-gray-800 dark:text-gray-100"
              />
            </div>
            <div className="mt-3 flex items-center gap-2">
              {([
                ['tudo', 'Tudo', visiveis.length],
                ['naoLidas', 'Não lidas', totalNaoLidas],
              ] as const).map(([valor, rotulo, total]) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setFiltro(valor)}
                  className={clsx(
                    'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-sm font-semibold transition-colors',
                    filtro === valor
                      ? 'border-[#ce3736] bg-[#ce3736] text-white dark:border-[#ef4444] dark:bg-[#ef4444]'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800',
                  )}
                >
                  {rotulo}
                  <span className={clsx('text-xs font-bold', filtro === valor && 'text-white/85')}>{total}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-scroll overscroll-contain">
            {lista.map((c) => {
              const ultima = c.messages?.[c.messages.length - 1];
              const naoLidas = c.unreadCount ?? 0;
              const outra = outraPessoa(c, user?.id);
              const status = !ehGrupo(c) && outra && online ? online.includes(outra.id) : undefined;
              const minha = Boolean(ultima && ultima.senderId === user?.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    abrirMiniChat(c.id);
                    setAberto(false);
                  }}
                  className="flex w-full items-center gap-3 border-l-4 border-l-transparent pl-3 text-left outline-none transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  <div className="relative shrink-0">
                    <FotoPessoa foto={fotoDaConversa(c, user?.id)} className="h-12 w-12" />
                    {status !== undefined && (
                      <span className="absolute bottom-0 right-0 flex h-3.5 w-3.5 rounded-full bg-white p-[2px] dark:bg-gray-900">
                        <span className={clsx('h-full w-full rounded-full', status ? 'bg-emerald-500' : 'bg-red-500')} />
                      </span>
                    )}
                    <NotificationCountBadge count={naoLidas} rail />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 border-b border-gray-200 py-3.5 pr-3 dark:border-gray-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className={clsx('truncate text-sm text-gray-900 dark:text-gray-100', naoLidas > 0 ? 'font-semibold' : 'font-medium')}>
                        {nomeDaConversa(c, user?.id)}
                      </p>
                      <span className="ml-1 shrink-0 text-xs leading-5 text-gray-400">{c.lastMessageAt ? horaDaLista(c.lastMessageAt) : ''}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {minha && ultima && (
                        <CheckCheck size={14} strokeWidth={2.4} className={clsx('shrink-0', ultima.isRead ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-300')} />
                      )}
                      <p className={clsx('min-h-4 truncate text-xs leading-4', naoLidas > 0 ? 'font-medium text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400')}>
                        {ultima && ehGrupo(c) && !ultima.isSystem && !ultima.deletedAt && `${minha ? 'Você' : (ultima.sender?.name?.trim().split(' ')[0] ?? 'Alguém')}: `}
                        {ultima ? previaComIcone(previaDaMensagem(ultima)) : ' '}
                      </p>
                      {silenciada(c) && <BellOff size={13} className="shrink-0 text-gray-400" aria-label="Silenciada" />}
                    </div>
                  </div>
                </button>
              );
            })}
            {isLoading && <p className="py-8 text-center text-sm text-gray-500">Carregando…</p>}
            {!isLoading && !lista.length && <p className="py-8 text-center text-sm text-gray-500">{filtro === 'naoLidas' ? 'Nenhuma conversa não lida.' : 'Nenhuma conversa ainda.'}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
