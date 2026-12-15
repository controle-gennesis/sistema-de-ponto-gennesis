'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { MainLayout } from '@/components/layout/MainLayout';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { toast } from 'react-hot-toast';
import {
  Search,
  Send,
  MessageSquare,
  X,
  Plus,
  ChevronLeft,
  Users,
  UserPlus,
  CheckCheck,
  Loader2,
  ImageIcon,
  FileText,
  Download,
  Smile,
  Mic,
  Pencil,
  LogOut,
  Star,
  Ban,
  Palette,
  Pin,
  PinOff,
  Trash2,
  Check,
  Camera,
  ChevronRight,
  ChevronDown,
  MoreVertical,
  Info,
  MinusCircle,
  XCircle,
  CornerUpLeft,
  Hash,
  Copy,
  Video,
  Phone,
  PhoneOutgoing,
  Play,
  Pause,
  Paperclip,
  BarChart3,
  UserRound,
  CalendarDays,
  MapPin,
  Archive,
  ArchiveRestore,
  CircleCheck,
  Clock,
  MoreHorizontal,
  Mail,
  Building2,
  Briefcase,
  IdCard,
} from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import { clsx } from 'clsx';
import { CircularPhotoCropModal } from '@/components/conversas/CircularPhotoCropModal';
import { FotoPessoa } from '@/components/conversas/FotoPessoa';
import { ChatMentionPicker } from '@/components/conversas/ChatMentionPicker';
import { ChatComposerField } from '@/components/conversas/ChatComposerField';
import { ChatPdfAttachmentCard, ChatArquivoAcoes } from '@/components/conversas/ChatPdfAttachmentCard';
import { ChatCallCard, parseCallContent } from '@/components/conversas/ChatCallCard';
import { Pontinhos } from '@/components/conversas/Pontinhos';
import { BotaoMidia, MidiaLinksDocs, totalDeMidia } from '@/components/conversas/MidiaLinksDocs';
import { OndaGravacao } from '@/components/conversas/OndaGravacao';
import { CartaoExtra } from '@/components/conversas/CartaoExtra';
import { CriarExtraModal, MenuAnexar } from '@/components/conversas/AnexarExtra';
import type { ChatExtra, NovoExtra, RespostaDaMensagem, TipoExtra } from '@/components/conversas/chatExtras';
import { ConversasListSkeleton } from '@/components/conversas/ConversasSkeleton';
import { PdfViewerModal } from '@/components/conversas/PdfViewerModal';
import {
  incomingChatBubbleClass,
  ownChatAttachmentCardClass,
  ownChatAttachmentIconClass,
  ownChatBubbleClass,
  ownChatBubbleDeletedClass,
  ownChatBubbleMenuBtnClass,
  ownChatMentionClass,
  ownChatMetaTextClass,
  ownChatPinClass,
  ownChatReadCheckClass,
  ownChatReplyBoxClass,
  ownChatStarClass,
  ownChatUnreadCheckClass,
} from '@/components/conversas/chatBubbleTheme';
import { AudioMensagem } from '@/components/chat/AudioMensagem';
import {
  AgendarModal,
  ComunicadoModal,
  EncaminharModal,
  LembrarModal,
  PreviaDeLink,
  ReacoesDaMensagem,
  ResultadosDaBusca,
  SilenciarModal,
  TarefaDaMensagem,
} from '@/components/conversas/RecursosDoChat';
import {
  recursosApi,
  textoDeEscrevendo,
  useChatAoVivo,
  usePreferenciaSincronizada,
  type Reacao,
} from '@/lib/chatRecursos';
import { AlarmClock, ClipboardList, FileSpreadsheet, BellOff, Bell, Forward, ListTodo, Megaphone as IconeAvisos } from 'lucide-react';
import { AnexosPreview } from '@/components/chat/AnexosPreview';
import { ChatTopicsSidebar, fetchChatTopics } from '@/components/conversas/ChatTopicsSidebar';
import { MentionHighlightedText } from '@/components/conversas/MentionHighlightedText';
import {
  formatGennecyMessageContent,
  GENNECY_BOT_AVATAR_PATH,
  isGennecyBotUser,
  isGennecyDirectChat,
} from '@/lib/gennecyBot';
import { OpcoesGennecy, separarOpcoesGennecy } from '@/components/conversas/OpcoesGennecy';
import {
  applyMentionInsert,
  buildChatMentionOptions,
  detectMentionQuery,
  type ChatMentionOption,
  mentionHandleFromName,
  splitTextWithMentions,
} from '@/lib/chatMentions';
import { dedupeFiles, getFilesFromClipboard } from '@/lib/chatComposerFiles';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { useNativeCallContext } from '@/contexts/NativeCallContext';
import { syncConversasActiveChatId } from '@/hooks/useChatSounds';
import { AUTH_TOKEN_REFRESHED_EVENT, hasStoredAuthToken } from '@/lib/authSession';
import { visibleTabRefetchInterval } from '@/hooks/useVisibleTabRefetchInterval';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { Modal } from '@/components/ui/Modal';
import { TemaConversaModal, useTemaChat } from '@/components/conversas/TemaConversa';
import {
  BlocoDosDados,
  CabecalhoDosDados,
  InfoDosDados,
  LinhaDosDados,
} from '@/components/conversas/AcoesDosDados';
import { FiltrosConversas, useListasConversas, type FiltroConversas } from '@/components/conversas/FiltrosConversas';
import { Button } from '@/components/ui/Button';
import { DadosMensagemModal } from '@/components/conversas/DadosMensagemModal';
import { ListaLigacoes } from '@/components/conversas/ListaLigacoes';
import { SeletorEmojis } from '@/components/conversas/SeletorEmojis';
import { CadastroListEmpty } from '@/components/ui/CadastroListSummary';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import AvisoDeSistema from '@/components/conversas/AvisoDeSistema';

const SELECTED_CHAT_STORAGE_KEY = 'conversas-selected-chat-id';

// ─── Types ────────────────────────────────────────────────────────────────────

interface UserBasic {
  id: string;
  name: string;
  email: string;
  profilePhotoUrl?: string | null;
  employee?: {
    department: string;
    position: string;
    employeeId: string;
  } | null;
}

interface MessageAttachment {
  id: string;
  fileName: string;
  fileUrl: string | null;
  fileKey?: string | null;
  fileSize: number | null;
  mimeType: string | null;
}

/** Mensagem citada em uma resposta (retorno da API) */
interface MessageReplyPreview {
  id: string;
  content: string;
  deletedAt?: string | null;
  isSystem?: boolean;
  sender: UserBasic;
  attachments: Pick<MessageAttachment, 'id' | 'fileName' | 'mimeType'>[];
}

interface Message {
  id: string;
  chatId: string;
  senderId: string;
  /** Evento de grupo/fixar/descrição — exibido no centro, sem bolha */
  isSystem?: boolean;
  content: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  sender: UserBasic;
  attachments: MessageAttachment[];
  replyToId?: string | null;
  topicId?: string | null;
  replyTo?: MessageReplyPreview | null;
  reactions?: Reacao[];
  /** Preenchido pela API para o usuário logado: favoritou esta mensagem */
  favorites?: { id: string }[];
  editedAt?: string | null;
  deletedAt?: string | null;
  /** Enquete, contato, evento ou localização */
  extra?: ChatExtra | null;
  responses?: RespostaDaMensagem[];
}

interface ChatParticipant {
  userId: string;
  isAdmin: boolean;
  joinedAt?: string;
  user: UserBasic;
}

interface DirectChat {
  id: string;
  chatType: 'DIRECT' | 'GROUP' | 'GROUP_CALL';
  groupName?: string | null;
  groupDescription?: string | null;
  groupAvatarUrl?: string | null;
  parentGroupChatId?: string | null;
  status: string;
  initiatorId: string;
  recipientId: string | null;
  lastMessageAt: string | null;
  /** Vem só na lista de conversas, que traz apenas a última mensagem. */
  unreadCount?: number;
  /** A fixada mais recente (servidor antigo só manda esta). */
  pinnedMessageId?: string | null;
  pinnedMessage?: Message | null;
  /** Até 3 fixadas, da mais antiga para a mais nova. */
  pinnedMessages?: { id: string; messageId: string; createdAt: string; message: Message }[];
  /** Conversa silenciada por mim (vem na lista). */
  mute?: { until: string | null } | null;
  onlyAdminsSend?: boolean;
  initiator: UserBasic;
  recipient: UserBasic | null;
  participants?: ChatParticipant[];
  messages: Message[];
}

/** Empurra um balão flutuante para o lado, se ele passar das bordas da conversa. */
function encaixarNaConversa(el: HTMLElement | null) {
  if (!el) return;
  el.style.translate = '';
  const area = el.closest('.overflow-y-auto')?.getBoundingClientRect();
  const caixa = el.getBoundingClientRect();
  const esquerda = (area?.left ?? 0) + 8;
  const direita = (area?.right ?? window.innerWidth) - 8;
  const desvio = caixa.left < esquerda ? esquerda - caixa.left : caixa.right > direita ? direita - caixa.right : 0;
  if (desvio) el.style.translate = `${desvio}px 0`;
}

/** Um bloco por dia: é o que faz a data presa no topo dar lugar à seguinte. */
function agruparPorDia(mensagens: { createdAt: string }[], itens: React.ReactNode[]) {
  const dias: { chave: string; itens: React.ReactNode[] }[] = [];
  mensagens.forEach((m, i) => {
    const chave = new Date(m.createdAt).toDateString();
    if (dias[dias.length - 1]?.chave !== chave) dias.push({ chave, itens: [] });
    dias[dias.length - 1].itens.push(itens[i]);
  });
  return dias.map((d) => (
    <div key={d.chave} className="space-y-1">
      {d.itens}
    </div>
  ));
}

// ─── API helpers ──────────────────────────────────────────────────────────────

const fetchUsers = async (): Promise<UserBasic[]> => {
  const res = await api.get('/chats/direct/users');
  return res.data.data;
};

const fetchOnlineUsers = async (): Promise<string[]> => {
  const res = await api.get('/chats/direct/online');
  return res.data.data;
};

const fetchDirectChats = async (): Promise<DirectChat[]> => {
  const res = await api.get('/chats/direct');
  return res.data.data;
};

const fetchDirectChatById = async (
  id: string,
  options?: { since?: string },
): Promise<DirectChat> => {
  const res = await api.get(`/chats/direct/${id}`, {
    params: options?.since ? { since: options.since } : undefined,
  });
  return res.data.data;
};

/** Mescla mensagens por id (sync incremental no polling). */
function mergeDirectChatMessages(existing: DirectChat, incoming: DirectChat): DirectChat {
  if (!incoming.messages?.length) {
    return { ...existing, ...incoming, messages: existing.messages ?? [] };
  }
  const byId = new Map((existing.messages ?? []).map((m) => [m.id, m]));
  for (const m of incoming.messages) {
    byId.set(m.id, m);
  }
  const merged = Array.from(byId.values()).sort(
    (a, b) => +new Date(a.createdAt) - +new Date(b.createdAt),
  );
  return { ...existing, ...incoming, messages: merged };
}

type ActiveNativeGroupCallInfo = {
  active: boolean;
  callId?: string;
  video?: boolean;
  joinedUserIds?: string[];
  userInCall?: boolean;
};

const fetchActiveNativeGroupCall = async (chatId: string): Promise<ActiveNativeGroupCallInfo> => {
  const res = await api.get(`/chats/direct/${chatId}/active-native-call`);
  return res.data.data;
};

const openDirectChat = async (recipientId: string): Promise<DirectChat> => {
  const res = await api.post('/chats/direct', { recipientId });
  return res.data.data;
};

const createGroupChat = async ({
  groupName,
  groupDescription,
  groupAvatarFile,
  participantIds,
}: {
  groupName: string;
  groupDescription?: string;
  groupAvatarFile?: File | null;
  participantIds: string[];
}): Promise<DirectChat> => {
  const formData = new FormData();
  formData.append('groupName', groupName);
  if (groupDescription) formData.append('groupDescription', groupDescription);
  formData.append('participantIds', JSON.stringify(participantIds));
  if (groupAvatarFile) formData.append('groupAvatar', groupAvatarFile);
  const res = await api.post('/chats/direct/groups', formData);
  return res.data.data;
};

const leaveGroupChat = async (chatId: string): Promise<void> => {
  await api.delete(`/chats/direct/groups/${chatId}/leave`);
};

const updateGroupChatApi = async (
  chatId: string,
  body: { groupName?: string; groupDescription?: string | null }
): Promise<DirectChat> => {
  const res = await api.patch(`/chats/direct/groups/${chatId}`, body);
  return res.data.data;
};

const uploadGroupAvatarApi = async (chatId: string, file: File): Promise<DirectChat> => {
  const fd = new FormData();
  fd.append('groupAvatar', file);
  const res = await api.patch(`/chats/direct/groups/${chatId}/avatar`, fd);
  return res.data.data;
};

const removeGroupAvatarApi = async (chatId: string): Promise<DirectChat> => {
  const res = await api.delete(`/chats/direct/groups/${chatId}/avatar`);
  return res.data.data;
};

const addGroupMembersApi = async (
  chatId: string,
  participantIds: string[]
): Promise<DirectChat> => {
  const res = await api.post(`/chats/direct/groups/${chatId}/members`, { participantIds });
  return res.data.data;
};

const removeGroupMemberApi = async (chatId: string, userId: string): Promise<DirectChat> => {
  const res = await api.delete(`/chats/direct/groups/${chatId}/members/${userId}`);
  return res.data.data;
};

const sendDirectMessage = async ({
  chatId,
  content,
  files,
  replyToId,
  topicId,
  extra,
}: {
  chatId: string;
  content: string;
  files?: File[];
  replyToId?: string;
  topicId?: string | null;
  extra?: NovoExtra;
}): Promise<{ message: Message; gennecyProcessing?: boolean; gennecyMode?: 'task' | 'chat' | null }> => {
  const form = new FormData();
  form.append('chatId', chatId);
  form.append('content', content);
  if (replyToId) form.append('replyToId', replyToId);
  if (topicId) form.append('topicId', topicId);
  if (extra) form.append('extra', JSON.stringify(extra));
  if (files) files.forEach(f => form.append('attachments', f));
  const res = await api.post('/chats/direct/messages', form);
  return {
    message: res.data.data,
    gennecyProcessing: Boolean(res.data.gennecyProcessing),
    gennecyMode: res.data.gennecyMode ?? null,
  };
};

/** Começo do id da mensagem que ainda está sendo enviada. */
const PENDENTE = 'pendente-';

/** Arquivos por mensagem (o servidor aceita o mesmo tanto). */
const MAXIMO_DE_ANEXOS = 30;

const markAsRead = async (chatId: string) => {
  await api.patch(`/chats/direct/${chatId}/read`);
};

const favoriteMessageApi = async (messageId: string): Promise<Message> => {
  const res = await api.post(`/chats/direct/messages/${messageId}/favorite`);
  return res.data.data;
};

const unfavoriteMessageApi = async (messageId: string): Promise<Message> => {
  const res = await api.delete(`/chats/direct/messages/${messageId}/favorite`);
  return res.data.data;
};

const pinMessageApi = async (chatId: string, messageId: string): Promise<DirectChat> => {
  const res = await api.post(`/chats/direct/${chatId}/pin/${messageId}`);
  return res.data.data;
};

const unpinMessageApi = async (chatId: string, messageId: string): Promise<DirectChat> => {
  const res = await api.delete(`/chats/direct/${chatId}/pin/${messageId}`);
  return res.data.data;
};

/** Quantas mensagens a conversa pode ter fixadas no topo (o servidor tira a mais antiga). */
const MAXIMO_DE_FIXADAS = 3;

const editMessageApi = async (messageId: string, content: string): Promise<Message> => {
  const res = await api.patch(`/chats/direct/messages/${messageId}`, { content });
  return res.data.data;
};

const deleteMessageApi = async (messageId: string): Promise<Message> => {
  const res = await api.delete(`/chats/direct/messages/${messageId}`);
  return res.data.data;
};

const hideMessageForMeApi = async (messageId: string): Promise<void> => {
  await api.post(`/chats/direct/messages/${messageId}/hide-for-me`);
};

const clearConversationForMeApi = async (chatId: string): Promise<void> => {
  await api.post(`/chats/direct/${chatId}/clear-for-me`);
};

// ─── Utility ──────────────────────────────────────────────────────────────────

function formatMessageTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}



/** Lista de conversas: hora se for hoje, depois "Ontem", dia da semana e, passada uma semana, a data. */
function formatListTime(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  const inicio = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  // Arredonda para não errar a conta em dias de 23 ou 25 horas.
  const dias = Math.round((inicio(hoje) - inicio(d)) / 86_400_000);
  if (dias <= 0) return formatMessageTime(iso);
  if (dias === 1) return 'Ontem';
  if (dias < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return d.toLocaleDateString('pt-BR');
}

const NAME_COLOR_CLASSES = [
  'text-sky-700 dark:text-sky-300',
  'text-emerald-700 dark:text-emerald-300',
  'text-violet-700 dark:text-violet-300',
  'text-amber-700 dark:text-amber-300',
  'text-rose-700 dark:text-rose-300',
  'text-cyan-700 dark:text-cyan-300',
];

function indiceDaCor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % NAME_COLOR_CLASSES.length;
}

function getNameColorClass(seed: string) {
  return NAME_COLOR_CLASSES[indiceDaCor(seed)];
}

/** Barra e fundo da citação, na mesma ordem das cores de nome. */
const QUOTE_COLOR_CLASSES = [
  { barra: 'bg-sky-500 dark:bg-sky-400', fundo: 'bg-sky-50 dark:bg-sky-950/35' },
  { barra: 'bg-emerald-500 dark:bg-emerald-400', fundo: 'bg-emerald-50 dark:bg-emerald-950/35' },
  { barra: 'bg-violet-500 dark:bg-violet-400', fundo: 'bg-violet-50 dark:bg-violet-950/35' },
  { barra: 'bg-amber-500 dark:bg-amber-400', fundo: 'bg-amber-50 dark:bg-amber-950/30' },
  { barra: 'bg-rose-500 dark:bg-rose-400', fundo: 'bg-rose-50 dark:bg-rose-950/35' },
  { barra: 'bg-cyan-500 dark:bg-cyan-400', fundo: 'bg-cyan-50 dark:bg-cyan-950/35' },
];

/** Cores da citação de quem foi respondido; as próprias mensagens ficam no vermelho do sistema. */
function coresDaCitacao(sender: { id?: string; name?: string } | null | undefined, meuId?: string) {
  if (sender?.id && sender.id === meuId) {
    return {
      nome: 'text-red-600 dark:text-red-400',
      barra: 'bg-red-500 dark:bg-red-400',
      fundo: 'bg-red-50 dark:bg-red-950/30',
    };
  }
  const i = indiceDaCor(String(sender?.id || sender?.name || 'reply-sender'));
  return { nome: NAME_COLOR_CLASSES[i], ...QUOTE_COLOR_CLASSES[i] };
}

function formatFileSize(bytes: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeAttachmentName(name: string | null | undefined) {
  const raw = String(name || '').trim() || 'Anexo';
  if (!/[ÃÂ]/.test(raw)) return raw;
  try {
    const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder('utf-8').decode(bytes);
    return decoded.includes('�') ? raw : decoded;
  } catch {
    return raw;
  }
}

function getAttachmentTypeLabel(fileName: string, mimeType: string | null) {
  const ext = fileName.split('.').pop()?.trim();
  if (ext) return ext.toUpperCase();
  if (mimeType) return mimeType.split('/').pop()?.toUpperCase() || 'ARQUIVO';
  return 'ARQUIVO';
}

function isImageMime(mimeType: string | null) {
  return mimeType?.startsWith('image/') ?? false;
}

function isAudioMime(mimeType: string | null) {
  if (!mimeType) return false;
  return mimeType.startsWith('audio/') || mimeType === 'application/ogg';
}

function isPdfMime(mimeType: string | null, fileName?: string) {
  if (mimeType === 'application/pdf') return true;
  return fileName?.toLowerCase().endsWith('.pdf') ?? false;
}

function pickAudioRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function formatVoiceRecordingTime(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function formatCallDurationPt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return mm > 0 ? `${h} h ${mm} min` : `${h} h`;
  }
  return rem > 0 ? `${m} min ${rem} s` : `${m} min`;
}

/** Exibe mensagens de sistema CALL_LOG / CALL_STARTED em português no chat. */
function formatSystemChatContent(raw: string): string {
  if (raw.startsWith('CALL_LOG:')) {
    try {
      const payload = JSON.parse(raw.slice('CALL_LOG:'.length)) as {
        mode: 'direct' | 'group';
        type: 'voice' | 'video';
        durationSec: number;
        status: 'answered' | 'missed' | 'rejected' | 'cancelled';
      };
      const isVideo = payload.type === 'video';
      const kindShort = isVideo ? 'Videochamada' : 'Ligação de voz';
      const kindGroup = payload.mode === 'group' ? `${kindShort} em grupo` : kindShort;
      const dur = formatCallDurationPt(payload.durationSec ?? 0);

      if (payload.status === 'rejected') {
        return payload.mode === 'group' ? 'Alguém recusou a chamada em grupo.' : 'Ligação recusada.';
      }
      if (payload.status === 'cancelled') {
        return payload.mode === 'group' ? 'Chamada em grupo encerrada.' : 'Ligação cancelada.';
      }
      if (payload.status === 'missed') {
        if (payload.mode === 'group') {
          return (payload.durationSec ?? 0) >= 30
            ? `Chamada encerrada · ${dur}`
            : `${kindGroup} não atendida`;
        }
        return isVideo ? 'Videochamada perdida' : 'Ligação perdida';
      }
      return kindGroup;
    } catch {
      return raw;
    }
  }
  if (raw.startsWith('CALL_STARTED:')) {
    try {
      const payload = JSON.parse(raw.slice('CALL_STARTED:'.length)) as {
        mode: 'direct' | 'group';
        type: 'voice' | 'video';
      };
      const tipo = payload.type === 'video' ? 'Videochamada' : 'Ligação de voz';
      return payload.mode === 'group' ? `${tipo} em grupo` : tipo;
    } catch {
      return raw;
    }
  }
  return raw;
}

function isCallEventMessageContent(content: string | undefined | null): boolean {
  if (!content) return false;
  return content.startsWith('CALL_LOG:') || content.startsWith('CALL_STARTED:');
}

/** API às vezes não devolve isSystem=true; conteúdo CALL_* ainda deve ser tratado como sistema. */
function messageIsSystemLike(m: Pick<Message, 'isSystem' | 'content'>): boolean {
  return Boolean(m.isSystem) || isCallEventMessageContent(m.content);
}

/** '📎' e '(anexo)' só preenchem mensagem sem texto; não aparecem na tela. */
function textoVisivel(content: string | null | undefined) {
  return content && content !== '📎' && content !== '(anexo)' ? content : '';
}

function getReplyQuoteSnippet(reply: MessageReplyPreview) {
  if (reply.deletedAt) return 'Mensagem apagada';
  if (reply.isSystem || isCallEventMessageContent(reply.content))
    return formatSystemChatContent(reply.content || '') || 'Evento';
  if (textoVisivel(reply.content)) {
    const t = textoVisivel(reply.content).trim();
    return t.length > 160 ? `${t.slice(0, 157)}…` : t;
  }
  const att = reply.attachments?.[0];
  if (att) {
    if (isImageMime(att.mimeType ?? null)) return '📷 Foto';
    if (isAudioMime(att.mimeType ?? null)) return '🎤 Mensagem de voz';
    return `📎 ${normalizeAttachmentName(att.fileName)}`;
  }
  return 'Mensagem';
}

function isMessageFavorited(m: Message) {
  return (m.favorites?.length ?? 0) > 0;
}

const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

/** Reações rápidas (estilo WhatsApp) — salvas no servidor, todos veem */
const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/** Só o remetente, mensagem não apagada, até 15 min após o envio */
function canEditOrDeleteMessage(m: Message, currentUserId: string | undefined): boolean {
  if (messageIsSystemLike(m)) return false;
  if (!currentUserId || m.senderId !== currentUserId) return false;
  if (m.deletedAt) return false;
  const elapsed = Date.now() - new Date(m.createdAt).getTime();
  return elapsed >= 0 && elapsed <= MESSAGE_EDIT_WINDOW_MS;
}

function getMessageSearchPreview(m: Message) {
  if (m.deletedAt) return 'Mensagem apagada';
  if (messageIsSystemLike(m)) {
    const texto = formatSystemChatContent(m.content || '');
    const call = parseCallContent(m.content);
    return call ? `${call.type === 'video' ? '📹' : '📞'} ${texto}` : texto;
  }
  if (textoVisivel(m.content)) return textoVisivel(m.content);
  if (m.attachments?.length) {
    const a0 = m.attachments[0];
    if (isAudioMime(a0.mimeType)) return '🎤 Mensagem de voz';
    if (isImageMime(a0.mimeType)) return '📷 Foto';
    return `📎 ${normalizeAttachmentName(a0.fileName)}`;
  }
  return 'Mensagem';
}

const ICONES_DA_PREVIA = [
  ['📞 ', Phone],
  ['📹 ', Video],
  ['📷 ', ImageIcon],
  ['🎤 ', Mic],
  ['📎 ', Paperclip],
  ['📊 ', BarChart3],
  ['👤 ', UserRound],
  ['📅 ', CalendarDays],
  ['📍 ', MapPin],
  ['📄 ', FileSpreadsheet],
  ['📋 ', ClipboardList],
] as const;

/** Nas prévias, troca o emoji do começo por ícone, que alinha direito com o texto. */
function previewComIcone(texto: string) {
  if (texto === 'Mensagem apagada') {
    return (
      <>
        <Ban size={13} strokeWidth={2.2} className="mr-1 inline-block shrink-0 align-[-2px]" aria-hidden />
        {texto}
      </>
    );
  }
  const Icone = ICONES_DA_PREVIA.find(([emoji]) => texto.startsWith(emoji))?.[1];
  if (!Icone) return texto;
  return (
    <>
      <Icone size={13} strokeWidth={2.2} className="mr-1 inline-block shrink-0 align-[-2px]" aria-hidden />
      {texto.slice(texto.indexOf(' ') + 1)}
    </>
  );
}

// ─── Avatar component ─────────────────────────────────────────────────────────

function Avatar({
  user,
  size = 'md',
  online,
}: {
  user: UserBasic;
  size?: 'sm' | 'md' | 'lg' | 'list' | 'xl';
  /** Sem valor, não mostra a bolinha. */
  online?: boolean;
}) {
  const sizeClass = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-12 h-12',
    list: 'w-12 h-12',
    xl: 'w-24 h-24',
  }[size];
  let photoUrl = user.profilePhotoUrl ?? null;
  if (
    isGennecyBotUser(user) &&
    (!photoUrl || photoUrl.includes('logoredonda'))
  ) {
    photoUrl = GENNECY_BOT_AVATAR_PATH;
  }
  const foto = <FotoPessoa foto={photoUrl} className={sizeClass} />;
  if (online === undefined) return foto;
  const estado = online ? 'Online' : 'Offline';
  return (
    <span className="relative flex shrink-0">
      {foto}
      {/* Mesma bolinha da lista de funcionários. */}
      {/* Aro branco por fora e cor por dentro: com `border`, a cor vazava na beirada do aro. */}
      <span
        className="absolute bottom-0 right-0 flex h-3.5 w-3.5 rounded-full bg-white p-[2px] dark:bg-gray-900"
        title={estado}
        aria-label={estado}
      >
        <span className={clsx('h-full w-full rounded-full', online ? 'bg-emerald-500' : 'bg-red-500')} />
      </span>
    </span>
  );
}

function GroupChatAvatar({ avatarUrl, size = 'md' }: { avatarUrl?: string | null; size?: 'md' | 'list' | 'xl' }) {
  const resolved = resolveApiMediaUrl(avatarUrl ?? null);
  const box = size === 'xl' ? 'w-24 h-24' : size === 'list' ? 'w-12 h-12' : 'w-10 h-10';
  const iconSize = size === 'xl' ? 40 : size === 'list' ? 20 : 18;
  return (
    <div
      className={clsx(
        'rounded-full text-white flex items-center justify-center overflow-hidden flex-shrink-0',
        !resolved && 'bg-red-600',
        box
      )}
    >
      {resolved ? (
        <img src={resolved} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        <Users size={iconSize} />
      )}
    </div>
  );
}

/** Mesmo padrão visual dos checkboxes modais em Drive/Orçamento (caixa 20×20, vermelho, check SVG). */
function GroupMemberPickCheckbox({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
}) {
  return (
    <>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span
        className={clsx(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-all shadow-sm outline-none group-focus-within:ring-2 group-focus-within:ring-red-500/80 group-focus-within:ring-offset-2 ring-offset-white dark:ring-offset-gray-800',
          checked
            ? 'border-red-600 bg-red-600 dark:border-red-500 dark:bg-red-500'
            : 'border-gray-300 bg-white group-hover:border-red-400 dark:border-gray-500 dark:bg-gray-800 dark:group-hover:border-red-400/70',
          disabled && 'opacity-45'
        )}
        aria-hidden
      >
        {checked && (
          <svg className="h-3 w-3 text-white pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
          </svg>
        )}
      </span>
    </>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function ConversasPage() {
  const router = useRouter();
  const { user } = usePermissions();

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  return (
    <MainLayout userRole="EMPLOYEE" userName={user?.name || ''} onLogout={handleLogout}>
      <ConversasContent />
    </MainLayout>
  );
}

interface GroupPhotoCropState {
  imageSrc: string;
  intent:
    | { kind: 'new-group' }
    | { kind: 'group-avatar'; chatId: string };
}

function ConversasContent() {
  const MIN_LEFT_PANEL_WIDTH = 360;
  const MIN_RIGHT_PANEL_WIDTH = 480;

  const { user: currentUser, isLoading: isLoadingUser } = usePermissions();
  const nativeCall = useNativeCallContext();
  const queryClient = useQueryClient();

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  /** Painel de tópicos: fechado por padrão, abre pelo botão do topo. */
  const [showTopics, setShowTopics] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showUsers, setShowUsers] = useState(false);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  // Modal "Novo grupo"
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [newGroupModalStep, setNewGroupModalStep] = useState<1 | 2>(1);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');
  const [newGroupPhotoFile, setNewGroupPhotoFile] = useState<File | null>(null);
  const [newGroupPhotoPreview, setNewGroupPhotoPreview] = useState<string | null>(null);
  const [newGroupMemberSearch, setNewGroupMemberSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [mentionMenu, setMentionMenu] = useState<{
    start: number;
    query: string;
    activeIndex: number;
  } | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [composeImageIndex, setComposeImageIndex] = useState(0);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isMobileView, setIsMobileView] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showGroupDetails, setShowGroupDetails] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [editingGroupDescription, setEditingGroupDescription] = useState(false);
  const [groupDescriptionDraft, setGroupDescriptionDraft] = useState('');
  const [groupMemberSearch, setGroupMemberSearch] = useState('');
  const [showMemberSearch, setShowMemberSearch] = useState(false);
  const [showAddGroupMembers, setShowAddGroupMembers] = useState(false);
  const [addMemberPickSearch, setAddMemberPickSearch] = useState('');
  const [addMemberPickSelection, setAddMemberPickSelection] = useState<string[]>([]);
  const [contactDetailsUser, setContactDetailsUser] = useState<UserBasic | null>(null);
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [msgSearchQuery, setMsgSearchQuery] = useState('');
  const msgSearchInputRef = useRef<HTMLInputElement>(null);
  const [showStarredMsgSidebar, setShowStarredMsgSidebar] = useState(false);
  const [midiaAberta, setMidiaAberta] = useState(false);
  const [starredMsgSearchQuery, setStarredMsgSearchQuery] = useState('');
  const starredMsgInputRef = useRef<HTMLInputElement>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showEditModalEmojiPicker, setShowEditModalEmojiPicker] = useState(false);
  const editModalTextareaRef = useRef<HTMLTextAreaElement>(null);
  const editModalEmojiWrapRef = useRef<HTMLDivElement>(null);
  const msgRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [messageContextMenu, setMessageContextMenu] = useState<{
    x: number;
    y: number;
    messageId: string;
    isFavorited: boolean;
    isPinned: boolean;
  } | null>(null);
  /** Mensagem sendo respondida (envio usa `replyToId` na API) */
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [acaoNaMensagem, setAcaoNaMensagem] = useState<{ tipo: 'encaminhar' | 'lembrar' | 'tarefa'; mensagem: Message } | null>(null);
  const [silenciando, setSilenciando] = useState<string | null>(null);
  const [agendando, setAgendando] = useState(false);
  const [comunicando, setComunicando] = useState(false);
  const [reactionPickerForMessageId, setReactionPickerForMessageId] = useState<string | null>(null);
  const [reactionPickerShowMore, setReactionPickerShowMore] = useState(false);
  /** Espaço livre na conversa acima e abaixo do botão de reagir. */
  const [espacoReacao, setEspacoReacao] = useState({ acima: 0, abaixo: 0 });
  const [voiceRecordingActive, setVoiceRecordingActive] = useState(false);
  const [voiceRecordingMs, setVoiceRecordingMs] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<BlobPart[]>([]);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingMaxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceRecordingActiveRef = useRef(false);
  const [leftPanelWidth, setLeftPanelWidth] = useState(MIN_LEFT_PANEL_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const [chatHeaderMenuOpen, setChatHeaderMenuOpen] = useState(false);
  const chatHeaderMenuRef = useRef<HTMLDivElement | null>(null);

  const layoutRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  /** Mensagens ainda a caminho do servidor. */
  const [pendentes, setPendentes] = useState<Message[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [menuAnexar, setMenuAnexar] = useState(false);
  const [criandoExtra, setCriandoExtra] = useState<TipoExtra | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const painelConversaRef = useRef<HTMLDivElement>(null);
  const emojiContainerRef = useRef<HTMLDivElement>(null);
  const newGroupPhotoInputRef = useRef<HTMLInputElement>(null);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  const [groupPhotoCrop, setGroupPhotoCrop] = useState<GroupPhotoCropState | null>(null);

  const closeGroupPhotoCrop = useCallback(() => {
    setGroupPhotoCrop((prev) => {
      if (prev?.imageSrc.startsWith('blob:')) URL.revokeObjectURL(prev.imageSrc);
      return null;
    });
  }, []);

  const handleGroupPhotoCropConfirm = async (file: File) => {
    if (!groupPhotoCrop) return;
    const { intent } = groupPhotoCrop;
    if (groupPhotoCrop.imageSrc.startsWith('blob:')) {
      URL.revokeObjectURL(groupPhotoCrop.imageSrc);
    }
    setGroupPhotoCrop(null);

    if (intent.kind === 'new-group') {
      setNewGroupPhotoFile(file);
      const url = URL.createObjectURL(file);
      setNewGroupPhotoPreview((prev) => {
        if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
        return url;
      });
    } else {
      uploadGroupAvatarMutation.mutate({ chatId: intent.chatId, file });
    }
  };

  const handleGroupPhotoReplaceSource = useCallback((picked: File) => {
    setGroupPhotoCrop((prev) => {
      if (prev?.imageSrc.startsWith('blob:')) URL.revokeObjectURL(prev.imageSrc);
      if (!prev) return null;
      return { ...prev, imageSrc: URL.createObjectURL(picked) };
    });
  }, []);

  const [groupAvatarMenu, setGroupAvatarMenu] = useState(false);
  const [showGroupAvatarViewer, setShowGroupAvatarViewer] = useState(false);
  const [pdfViewer, setPdfViewer] = useState<{ url: string; name: string } | null>(null);
  const fecharPdfViewer = useCallback(() => setPdfViewer(null), []);
  const [messageImageViewer, setMessageImageViewer] = useState<{
    src: string;
    name: string;
    /** Fotos da mesma mensagem, para passar de uma para outra. */
    lista?: { src: string; name: string }[];
  } | null>(null);
  const passarFoto = useCallback((passo: number) => {
    setMessageImageViewer((atual) => {
      if (!atual?.lista) return atual;
      const i = atual.lista.findIndex((f) => f.src === atual.src);
      const foto = atual.lista[(i + passo + atual.lista.length) % atual.lista.length]!;
      return { ...atual, ...foto };
    });
  }, []);
  useEffect(() => {
    if (!messageImageViewer?.lista) return;
    const setas = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') passarFoto(-1);
      if (e.key === 'ArrowRight') passarFoto(1);
    };
    window.addEventListener('keydown', setas);
    return () => window.removeEventListener('keydown', setas);
  }, [messageImageViewer?.lista, passarFoto]);
  const groupAvatarMenuRef = useRef<HTMLDivElement>(null);

  const closeEditModal = useCallback(() => {
    setEditingMessageId(null);
    setEditDraft('');
    setShowEditModalEmojiPicker(false);
  }, []);

  // Responsive
  useEffect(() => {
    const check = () => setIsMobileView(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const syncLeftPanelWidth = useCallback(() => {
    if (!layoutRef.current || isMobileView) return;
    const rect = layoutRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const max = Math.max(MIN_LEFT_PANEL_WIDTH, rect.width - MIN_RIGHT_PANEL_WIDTH);
    setLeftPanelWidth((prev) => Math.min(Math.max(prev, MIN_LEFT_PANEL_WIDTH), max));
  }, [isMobileView, MIN_LEFT_PANEL_WIDTH, MIN_RIGHT_PANEL_WIDTH]);

  useLayoutEffect(() => {
    syncLeftPanelWidth();
  }, [syncLeftPanelWidth]);

  useEffect(() => {
    if (!layoutRef.current || isMobileView) return;
    const el = layoutRef.current;
    const ro = new ResizeObserver(() => syncLeftPanelWidth());
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobileView, syncLeftPanelWidth]);

  useEffect(() => {
    if (!isResizing || isMobileView) return;

    const onMouseMove = (e: MouseEvent) => {
      if (!layoutRef.current) return;
      const rect = layoutRef.current.getBoundingClientRect();
      const max = Math.max(MIN_LEFT_PANEL_WIDTH, rect.width - MIN_RIGHT_PANEL_WIDTH);
      const next = e.clientX - rect.left;
      setLeftPanelWidth(Math.min(Math.max(next, MIN_LEFT_PANEL_WIDTH), max));
    };

    const onMouseUp = () => setIsResizing(false);

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isResizing, isMobileView]);

  const authReady = hasStoredAuthToken() && !!currentUser;

  // Queries
  const {
    data: chats = [],
    isLoading: chatsLoading,
    isError: chatsError,
    refetch: refetchChats,
  } = useQuery({
    queryKey: ['directChats'],
    queryFn: fetchDirectChats,
    enabled: authReady,
    staleTime: 5_000,
    refetchInterval: () => (authReady ? visibleTabRefetchInterval(8_000) : false),
  });

  const chatsListLoading =
    isLoadingUser || (hasStoredAuthToken() && !currentUser) || (authReady && chatsLoading);

  useEffect(() => {
    const onTokenRefreshed = () => {
      void queryClient.invalidateQueries({ queryKey: ['directChats'] });
    };
    window.addEventListener(AUTH_TOKEN_REFRESHED_EVENT, onTokenRefreshed);
    return () => window.removeEventListener(AUTH_TOKEN_REFRESHED_EVENT, onTokenRefreshed);
  }, [queryClient]);

  useEffect(() => {
    // Clique no aviso do navegador: abre a conversa indicada no endereço.
    const url = new URL(window.location.href);
    const doAviso = url.searchParams.get('conversa');
    if (doAviso) {
      url.searchParams.delete('conversa');
      window.history.replaceState(window.history.state, '', url);
    }
    const saved = doAviso || sessionStorage.getItem(SELECTED_CHAT_STORAGE_KEY);
    if (saved) setSelectedChatId(saved);
  }, []);

  useEffect(() => {
    if (selectedChatId) {
      sessionStorage.setItem(SELECTED_CHAT_STORAGE_KEY, selectedChatId);
    } else {
      sessionStorage.removeItem(SELECTED_CHAT_STORAGE_KEY);
    }
  }, [selectedChatId]);

  useEffect(() => {
    if (!selectedChatId || chatsLoading) return;
    if (!chats.some((chat) => chat.id === selectedChatId && !isGennecyDirectChat(chat, currentUser?.id))) {
      setSelectedChatId(null);
    }
  }, [chats, chatsLoading, selectedChatId, currentUser?.id]);

  useEffect(() => {
    if (!authReady) return;
    void queryClient.prefetchQuery({
      queryKey: ['chatUsers'],
      queryFn: fetchUsers,
      staleTime: 5 * 60 * 1000,
    });
  }, [authReady, queryClient]);

  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ['chatUsers'],
    queryFn: fetchUsers,
    enabled: authReady,
    staleTime: 5 * 60 * 1000,
  });

  const { data: idsOnline } = useQuery({
    queryKey: ['chatOnline'],
    queryFn: fetchOnlineUsers,
    enabled: authReady,
    refetchInterval: 20_000,
  });
  const online = useMemo(() => (idsOnline ? new Set(idsOnline) : null), [idsOnline]);
  /** Indefinido enquanto não se sabe (e para a Gennecy), para não pintar de offline à toa. */
  const estaOnline = (user: UserBasic) =>
    online && !isGennecyBotUser(user) ? online.has(user.id) : undefined;

  /** O cartão guarda a foto do envio; mostra a atual da pessoa, igual ao resto do chat. */
  const fotoDoContato = (extra: ChatExtra) => {
    if (extra.type !== 'contact') return null;
    const pessoa = (users as UserBasic[]).find((u) => u.id === extra.userId);
    return pessoa ? pessoa.profilePhotoUrl ?? null : extra.photo;
  };

  const { data: activeChat, isLoading: chatLoading } = useQuery({
    queryKey: ['directChat', selectedChatId],
    queryFn: async () => {
      const chatId = selectedChatId!;
      const cached = queryClient.getQueryData<DirectChat>(['directChat', chatId]);
      const lastMsg = cached?.messages?.length
        ? cached.messages[cached.messages.length - 1]
        : undefined;
      if (cached && lastMsg?.createdAt) {
        const delta = await fetchDirectChatById(chatId, { since: lastMsg.createdAt });
        if (!delta.messages?.length) {
          return { ...cached, ...delta, messages: cached.messages };
        }
        return mergeDirectChatMessages(cached, delta);
      }
      return fetchDirectChatById(chatId);
    },
    enabled: !!selectedChatId,
    staleTime: 3_000,
    refetchInterval: () => visibleTabRefetchInterval(6_000),
  });

  // Até 3 fixadas, da mais antiga para a mais nova (servidor antigo manda só uma).
  const mensagensFixadas = useMemo(() => {
    if (activeChat?.pinnedMessages) {
      return activeChat.pinnedMessages.map((p) => p.message).filter((m) => m && !m.deletedAt);
    }
    return activeChat?.pinnedMessage && !activeChat.pinnedMessage.deletedAt ? [activeChat.pinnedMessage] : [];
  }, [activeChat?.pinnedMessages, activeChat?.pinnedMessage]);
  const idsFixadas = useMemo(() => new Set(mensagensFixadas.map((m) => m.id)), [mensagensFixadas]);
  const chaveMensagensFixadas = mensagensFixadas.map((m) => m.id).join(',');
  // A faixa começa pela mais nova; cada clique leva até ela e passa para a anterior.
  const [fixadaVista, setFixadaVista] = useState(0);
  useEffect(() => {
    setFixadaVista(Math.max(0, mensagensFixadas.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveMensagensFixadas]);
  const fixadaAtual = mensagensFixadas.length ? mensagensFixadas[Math.min(fixadaVista, mensagensFixadas.length - 1)] : undefined;

  const rejoinContextGroupId =
    activeChat?.chatType === 'GROUP'
      ? activeChat.id
      : activeChat?.chatType === 'GROUP_CALL' && activeChat.parentGroupChatId
        ? activeChat.parentGroupChatId
        : null;

  const { data: activeNativeGroupCall } = useQuery({
    queryKey: ['activeNativeGroupCall', rejoinContextGroupId ?? ''],
    queryFn: () => fetchActiveNativeGroupCall(rejoinContextGroupId!),
    enabled: Boolean(rejoinContextGroupId),
    refetchInterval: () => visibleTabRefetchInterval(8_000),
  });

  const viewingGroupOrCallSideForActiveCall =
    !!nativeCall.activeChatId &&
    (selectedChatId === nativeCall.activeChatId ||
      (activeChat?.chatType === 'GROUP_CALL' &&
        activeChat.parentGroupChatId === nativeCall.activeChatId));

  const suppressGroupRejoinBanner =
    viewingGroupOrCallSideForActiveCall &&
    nativeCall.isGroupCall &&
    (nativeCall.phase === 'calling' ||
      nativeCall.phase === 'connected' ||
      nativeCall.phase === 'ringing');

  const showGroupCallRejoinBanner = Boolean(
    rejoinContextGroupId &&
      activeNativeGroupCall?.active &&
      activeNativeGroupCall.userInCall === false &&
      !suppressGroupRejoinBanner &&
      activeNativeGroupCall.callId
  );


  useEffect(() => {
    setContactDetailsUser(null);
    setMidiaAberta(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = '44px';
    }
  }, [selectedChatId]);

  useEffect(() => {
    syncConversasActiveChatId(selectedChatId);
    return () => syncConversasActiveChatId(null);
  }, [selectedChatId]);

  // Ao abrir, a conversa já aparece no fim; mensagens novas descem com animação.
  const chatRoladoRef = useRef<string | null>(null);
  const grudadoNoFimRef = useRef(true);
  /** Última mensagem vista na rolagem automática: votar numa enquete minha não conta como mensagem nova. */
  const ultimaRoladaRef = useRef<string | undefined>(undefined);
  /** Longe do fim da conversa (lendo mensagens antigas): mostra o botão de descer. */
  const [longeDoFim, setLongeDoFim] = useState(false);
  /** Mensagens que chegaram enquanto a pessoa lia mais para cima. */
  const [novasAbaixo, setNovasAbaixo] = useState<string[]>([]);
  /** A mais nova delas que me marca, para o botão "@" levar até ela. */
  const [mencaoAbaixo, setMencaoAbaixo] = useState<string | null>(null);
  const maisNovaRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const lista = activeChat?.id === selectedChatId ? activeChat?.messages ?? [] : [];
    const anterior = maisNovaRef.current;
    maisNovaRef.current = lista[lista.length - 1]?.id;
    if (!anterior || grudadoNoFimRef.current) return;
    const i = lista.findIndex((m) => m.id === anterior);
    if (i < 0) return;
    const chegaram = lista
      .slice(i + 1)
      .filter((m) => m.senderId !== currentUser?.id && !messageIsSystemLike(m));
    if (!chegaram.length) return;
    setNovasAbaixo((antes) => Array.from(new Set([...antes, ...chegaram.map((m) => m.id)])));
    const meuApelido = currentUser?.name ? mentionHandleFromName(currentUser.name).toLowerCase() : '';
    const marcou = chegaram
      .slice()
      .reverse()
      .find(
        (m) =>
          !m.deletedAt &&
          Boolean(meuApelido) &&
          splitTextWithMentions(m.content || '').some(
            (s) => s.type === 'mention' && s.value.slice(1).toLowerCase() === meuApelido,
          ),
      );
    if (marcou) setMencaoAbaixo(marcou.id);
  }, [activeChat?.messages, activeChat?.id, selectedChatId, currentUser?.id, currentUser?.name]);
  useLayoutEffect(() => {
    if (!selectedChatId) {
      chatRoladoRef.current = null;
      return;
    }
    const fim = messagesEndRef.current;
    const caixa = fim?.closest('.overflow-y-auto');
    if (!fim || !caixa || activeChat?.id !== selectedChatId) return;
    if (chatRoladoRef.current === selectedChatId) {
      // Lendo mais para cima: não puxa para o fim (o botão de descer avisa das novas).
      // Mensagem minha sempre desce.
      const ultima = activeChat.messages[activeChat.messages.length - 1];
      const ehNova = ultima?.id !== ultimaRoladaRef.current;
      ultimaRoladaRef.current = ultima?.id;
      const minha = ehNova && Boolean(currentUser?.id && ultima?.senderId === currentUser.id);
      if (grudadoNoFimRef.current || minha || pendentes.length) fim.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    chatRoladoRef.current = selectedChatId;
    ultimaRoladaRef.current = activeChat.messages[activeChat.messages.length - 1]?.id;
    grudadoNoFimRef.current = true;
    setLongeDoFim(false);
    setNovasAbaixo([]);
    setMencaoAbaixo(null);
    maisNovaRef.current = activeChat.messages[activeChat.messages.length - 1]?.id;
    caixa.scrollTo({ top: caixa.scrollHeight, behavior: 'instant' });
  }, [selectedChatId, activeChat?.id, activeChat?.messages, pendentes.length]);

  useEffect(() => {
    if (!showEmojiPicker) return;
    const onDown = (e: MouseEvent) => {
      if (emojiContainerRef.current && !emojiContainerRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showEmojiPicker]);

  useEffect(() => {
    if (!activeChat || activeChat.chatType !== 'GROUP') {
      setShowGroupDetails(false);
      setGroupMemberSearch('');
      setShowMemberSearch(false);
      setShowAddGroupMembers(false);
      setAddMemberPickSearch('');
      setAddMemberPickSelection([]);
    }
  }, [activeChat?.id, activeChat?.chatType]);

  const inviteGroupConference = useCallback(
    (mode: 'video' | 'audio') => {
      if (!currentUser?.id || !activeChat) return;
      const groupChatId =
        activeChat.chatType === 'GROUP'
          ? activeChat.id
          : activeChat.chatType === 'GROUP_CALL' && activeChat.parentGroupChatId
            ? activeChat.parentGroupChatId
            : null;
      if (!groupChatId) return;
      const ids = activeChat.participants?.filter((p) => p.userId !== currentUser.id).map((p) => p.userId) ?? [];
      if (ids.length === 0) {
        toast.error('Sem outros participantes para convidar.');
        return;
      }
      void nativeCall.startGroupOutgoing(groupChatId, mode === 'video', ids);
    },
    [activeChat, currentUser?.id, nativeCall]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('callInvite');
    if (!inviteToken) return;
    const video = params.get('callType') !== 'audio';
    void nativeCall.joinGroupFromInvite(inviteToken, video);
  }, [nativeCall]);

  useEffect(() => {
    if (!showGroupDetails) {
      setEditingGroupName(false);
      setEditingGroupDescription(false);
      setShowAddGroupMembers(false);
      setAddMemberPickSearch('');
      setAddMemberPickSelection([]);
      setShowStarredMsgSidebar(false);
      setStarredMsgSearchQuery('');
    }
  }, [showGroupDetails]);

  useEffect(() => {
    if (showStarredMsgSidebar) {
      setTimeout(() => starredMsgInputRef.current?.focus(), 50);
    } else {
      setStarredMsgSearchQuery('');
    }
  }, [showStarredMsgSidebar]);

  useEffect(() => {
    if (!contactDetailsUser) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"]')) return;
      if (midiaAberta) return setMidiaAberta(false);
      if (showMsgSearch) return setShowMsgSearch(false);
      if (showStarredMsgSidebar) return setShowStarredMsgSidebar(false);
      setContactDetailsUser(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contactDetailsUser, midiaAberta, showMsgSearch, showStarredMsgSidebar]);

  // Esc fecha o que estiver aberto por cima e, sem nada aberto, fecha a conversa (como na Central).
  useEffect(() => {
    if (!selectedChatId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Estes já tratam o próprio Esc (ou não podem ser descartados por engano).
      if (
        contactDetailsUser || showAddGroupMembers || editingMessageId || messageContextMenu || mentionMenu ||
        showNewGroupModal || groupPhotoCrop || voiceRecordingActive || attachedFiles.length > 0 || criandoExtra ||
        document.querySelector('[role="dialog"]')
      ) return;
      if (messageImageViewer) return setMessageImageViewer(null);
      if (midiaAberta) return setMidiaAberta(false);
      if (showGroupAvatarViewer) return setShowGroupAvatarViewer(false);
      if (reactionPickerForMessageId) return setReactionPickerForMessageId(null);
      if (showEmojiPicker) return setShowEmojiPicker(false);
      if (chatHeaderMenuOpen) return setChatHeaderMenuOpen(false);
      if (groupAvatarMenu) return setGroupAvatarMenu(false);
      if (showMsgSearch) return setShowMsgSearch(false);
      if (showStarredMsgSidebar) return setShowStarredMsgSidebar(false);
      if (showGroupDetails) return setShowGroupDetails(false);
      if (replyingTo) return setReplyingTo(null);
      setSelectedChatId(null);
    };
    // Na captura, antes que os outros atalhos fechem o que está aberto.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    selectedChatId, contactDetailsUser, showAddGroupMembers, editingMessageId, messageContextMenu, mentionMenu,
    showNewGroupModal, groupPhotoCrop, voiceRecordingActive, attachedFiles.length, messageImageViewer, midiaAberta,
    showGroupAvatarViewer, reactionPickerForMessageId, showEmojiPicker, chatHeaderMenuOpen, groupAvatarMenu,
    showMsgSearch, showStarredMsgSidebar, showGroupDetails, replyingTo
  ]);

  // Mark as read
  // Guarda a última tentativa por conversa: sem isso a tela repetia o pedido dezenas de vezes
  // por segundo (as mensagens seguiam como não lidas) e estourava o limite do servidor.
  const ultimaLidaRef = useRef(new Map<string, { id: string; quando: number }>());
  useEffect(() => {
    if (!selectedChatId || !activeChat || !currentUser || activeChat.id !== selectedChatId) return;
    const dosOutros = activeChat.messages.filter((m) => m.senderId !== currentUser.id);
    const ultima = dosOutros[dosOutros.length - 1]?.id;
    if (!ultima) return;
    const anterior = ultimaLidaRef.current.get(selectedChatId);
    const nova = anterior?.id !== ultima;
    const unread = dosOutros.some((m) => !m.isRead);
    // Mesma mensagem: só tenta de novo se continuar não lida, e no máximo a cada 30 s.
    if (!nova && !(unread && Date.now() - anterior!.quando > 30_000)) return;
    if (!unread && (activeChat.chatType === 'DIRECT' || document.visibilityState !== 'visible')) return;
    ultimaLidaRef.current.set(selectedChatId, { id: ultima, quando: Date.now() });
    markAsRead(selectedChatId)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['directChats'] });
      })
      .catch(() => {
        /* tenta de novo na próxima atualização, depois da espera */
      });
  }, [activeChat, selectedChatId, currentUser, queryClient]);

  // Mutations
  const openChatMutation = useMutation({
    mutationFn: openDirectChat,
    onSuccess: (chat) => {
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      setSelectedChatId(chat.id);
      setShowUsers(false);
      setUserSearch('');
    },
    onError: () => toast.error('Erro ao abrir conversa'),
  });

  const closeNewGroupModal = useCallback(() => {
    setShowNewGroupModal(false);
    setNewGroupModalStep(1);
    setNewGroupName('');
    setNewGroupDescription('');
    setNewGroupPhotoFile(null);
    setNewGroupPhotoPreview((prev) => {
      if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
      return null;
    });
    setNewGroupMemberSearch('');
    setGroupMembers([]);
    setGroupPhotoCrop((prev) => {
      if (prev?.imageSrc.startsWith('blob:')) URL.revokeObjectURL(prev.imageSrc);
      return null;
    });
  }, []);

  const createGroupMutation = useMutation({
    mutationFn: createGroupChat,
    onSuccess: (chat) => {
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      setSelectedChatId(chat.id);
      setShowUsers(false);
      closeNewGroupModal();
      toast.success('Grupo criado com sucesso');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || 'Erro ao criar grupo');
    }
  });

  const updateGroupMutation = useMutation({
    mutationFn: ({
      chatId,
      groupName,
      groupDescription,
    }: {
      chatId: string;
      groupName?: string;
      groupDescription?: string | null;
    }) => updateGroupChatApi(chatId, { groupName, groupDescription }),
    onSuccess: (data) => {
      queryClient.setQueryData(['directChat', data.id], data);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Grupo atualizado');
      setEditingGroupName(false);
      setEditingGroupDescription(false);
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Erro ao atualizar grupo'
      );
    },
  });

  const uploadGroupAvatarMutation = useMutation({
    mutationFn: ({ chatId, file }: { chatId: string; file: File }) =>
      uploadGroupAvatarApi(chatId, file),
    onSuccess: (data) => {
      queryClient.setQueryData(['directChat', data.id], data);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Foto do grupo atualizada');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || 'Erro ao carregar foto');
    },
  });

  const removeGroupAvatarMutation = useMutation({
    mutationFn: (chatId: string) => removeGroupAvatarApi(chatId),
    onSuccess: (data) => {
      queryClient.setQueryData(['directChat', data.id], data);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Foto do grupo removida');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || 'Erro ao remover foto');
    },
  });

  const addGroupMembersMutation = useMutation({
    mutationFn: ({ chatId, participantIds }: { chatId: string; participantIds: string[] }) =>
      addGroupMembersApi(chatId, participantIds),
    onSuccess: (data) => {
      queryClient.setQueryData(['directChat', data.id], data);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      setShowAddGroupMembers(false);
      setAddMemberPickSelection([]);
      setAddMemberPickSearch('');
      toast.success('Membro(s) adicionado(s) ao grupo');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Erro ao adicionar membros'
      );
    },
  });

  const removeGroupMemberMutation = useMutation({
    mutationFn: ({ chatId, userId }: { chatId: string; userId: string }) =>
      removeGroupMemberApi(chatId, userId),
    onSuccess: (data) => {
      queryClient.setQueryData(['directChat', data.id], data);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Membro removido do grupo');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Erro ao remover membro'
      );
    },
  });

  const leaveGroupMutation = useMutation({
    mutationFn: leaveGroupChat,
    onSuccess: (_, chatId) => {
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      queryClient.invalidateQueries({ queryKey: ['chat-unread-count', currentUser?.id] });
      queryClient.removeQueries({ queryKey: ['directChat', chatId] });
      setShowGroupDetails(false);
      setGroupMemberSearch('');
      if (selectedChatId === chatId) {
        setSelectedChatId(null);
      }
      toast.success('Você saiu do grupo');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || 'Erro ao sair do grupo');
    },
  });

  // A mensagem aparece na hora, com um relógio, e o envio segue por trás.
  /** Um envio de cada vez, para chegarem na ordem em que foram escritos. */
  const filaDeEnvio = useRef<Promise<void>>(Promise.resolve());
  const conversaAbertaRef = useRef(selectedChatId);
  conversaAbertaRef.current = selectedChatId;

  const enviarNaHora = useCallback(
    (envio: { chatId: string; content: string; files?: File[]; replyToId?: string; topicId?: string }, citada: Message | null) => {
      if (!currentUser?.id) return;
      const provisorio = `${PENDENTE}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const arquivos = (envio.files ?? []).map((f, i) => ({
        id: `${provisorio}-${i}`,
        fileName: f.name,
        fileUrl: URL.createObjectURL(f),
        fileSize: f.size,
        mimeType: f.type,
      }));
      setPendentes((atuais) => [
        ...atuais,
        {
          id: provisorio,
          chatId: envio.chatId,
          senderId: currentUser.id,
          sender: currentUser as UserBasic,
          content: envio.content,
          isRead: false,
          readAt: null,
          createdAt: new Date().toISOString(),
          attachments: arquivos as Message['attachments'],
          replyTo: citada,
          topicId: envio.topicId ?? null,
          favorites: [],
        },
      ]);
      const tirar = (id: string) => setPendentes((atuais) => atuais.filter((m) => m.id !== id));

      filaDeEnvio.current = filaDeEnvio.current.then(async () => {
        let enviada: Awaited<ReturnType<typeof sendDirectMessage>>;
        try {
          enviada = await sendDirectMessage(envio);
        } catch {
          tirar(provisorio);
          toast.error('Erro ao enviar mensagem');
          // Devolve o que foi escrito, se a pessoa ainda está na conversa e não começou outra.
          if (conversaAbertaRef.current === envio.chatId) {
            if (envio.content !== '📎') setMessageInput((atual) => atual || envio.content);
            if (envio.files?.length) setAttachedFiles((atuais) => (atuais.length ? atuais : envio.files!));
          }
          return;
        }
        // Já foi: perde o relógio enquanto a conversa é atualizada.
        setPendentes((atuais) => atuais.map((m) => (m.id === provisorio ? enviada.message : m)));
        queryClient.invalidateQueries({ queryKey: ['directChats'] });
        queryClient.invalidateQueries({ queryKey: ['chatTopics', envio.chatId] });
        void queryClient
          .invalidateQueries({ queryKey: ['directChat', envio.chatId] })
          .finally(() => {
            tirar(enviada.message.id);
            arquivos.forEach((a) => URL.revokeObjectURL(a.fileUrl));
          });
        if (enviada.gennecyProcessing) {
          toast(
            enviada.gennecyMode === 'task' ? 'Gennecy está criando o card no Tasks…' : 'Gennecy está respondendo…',
            { icon: '🤖', duration: 5000 },
          );
          window.setTimeout(() => {
            queryClient.invalidateQueries({ queryKey: ['directChat', envio.chatId] });
          }, 3500);
        }
      });
    },
    [currentUser, queryClient],
  );

  const { escrevendo, avisar: avisarEscrevendo } = useChatAoVivo(Boolean(currentUser?.id));
  useEffect(() => {
    if (!voiceRecordingActive || !selectedChatId) return;
    avisarEscrevendo(selectedChatId, 'recording');
    const t = window.setInterval(() => avisarEscrevendo(selectedChatId, 'recording'), 3500);
    return () => {
      window.clearInterval(t);
      avisarEscrevendo(selectedChatId, 'stop');
    };
  }, [voiceRecordingActive, selectedChatId, avisarEscrevendo]);

  // Enquete, contato, evento e localização: não mexem no que está escrito no campo.
  const sendExtraMutation = useMutation({
    mutationFn: sendDirectMessage,
    onSuccess: (_result, enviado) => {
      queryClient.invalidateQueries({ queryKey: ['directChat', enviado.chatId] });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      queryClient.invalidateQueries({ queryKey: ['chatTopics', enviado.chatId] });
      setCriandoExtra(null);
      setComunicando(false);
      setReplyingTo(null);
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Erro ao enviar'),
  });

  /** Mostra o voto na hora e depois confirma com o servidor. */
  const responderExtra = (msg: Message, values: string[]) => {
    if (!currentUser?.id) return;
    const eu = { id: currentUser.id, name: currentUser.name ?? 'Você' };
    const chave = ['directChat', msg.chatId];
    queryClient.setQueryData(chave, (old: DirectChat | undefined) =>
      old
        ? {
            ...old,
            messages: old.messages.map((m) =>
              m.id === msg.id
                ? {
                    ...m,
                    responses: [
                      ...(m.responses ?? []).filter((r) => r.userId !== eu.id),
                      ...values.map((value) => ({ userId: eu.id, value, user: eu })),
                    ],
                  }
                : m,
            ),
          }
        : old,
    );
    api
      .post(`/chats/direct/messages/${msg.id}/responses`, { values })
      .catch((e: any) => toast.error(e?.response?.data?.message || 'Não foi possível responder'))
      .finally(() => queryClient.invalidateQueries({ queryKey: chave }));
  };

  const mergeUpdatedMessage = useCallback((base: Message, updated: Message): Message => {
    return {
      ...base,
      ...updated,
      senderId: updated.senderId ?? base.senderId,
      chatId: updated.chatId ?? base.chatId,
      sender: updated.sender ?? base.sender,
      attachments: updated.attachments ?? base.attachments,
      replyTo: updated.replyTo !== undefined ? updated.replyTo : base.replyTo,
    };
  }, []);

  const messageContextMenuRef = useRef<HTMLDivElement | null>(null);

  const messageFavoriteMutation = useMutation({
    mutationFn: async ({ messageId, favorited }: { messageId: string; favorited: boolean }) => {
      return favorited ? favoriteMessageApi(messageId) : unfavoriteMessageApi(messageId);
    },
    onSuccess: (updated) => {
      if (!selectedChatId) return;
      setMessageContextMenu(null);
      queryClient.setQueryData(['directChat', selectedChatId], (old: DirectChat | undefined) => {
        if (!old) return old;
        return {
          ...old,
          messages: old.messages.map((m) =>
            m.id === updated.id ? mergeUpdatedMessage(m, updated) : m
          ),
        };
      });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
    },
    onError: () => {
      toast.error('Não foi possível atualizar o favorito');
    },
  });

  const pinMessageMutation = useMutation({
    mutationFn: async ({ chatId, messageId, unpin }: { chatId: string; messageId?: string; unpin?: boolean }) => {
      return unpin ? unpinMessageApi(chatId, messageId!) : pinMessageApi(chatId, messageId!);
    },
    onSuccess: (updatedChat, { unpin }) => {
      if (!updatedChat?.id) {
        toast.error('Resposta inválida do servidor');
        return;
      }
      setMessageContextMenu(null);
      queryClient.setQueryData(['directChat', updatedChat.id], updatedChat);
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success(unpin ? 'Desafixada' : 'Fixada');
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.error || err?.response?.data?.message || 'Não foi possível atualizar a mensagem fixada';
      toast.error(msg);
    },
  });

  const editMessageMutation = useMutation({
    mutationFn: ({ messageId, content }: { messageId: string; content: string }) => editMessageApi(messageId, content),
    onSuccess: (updated) => {
      if (!selectedChatId) return;
      setMessageContextMenu(null);
      closeEditModal();
      queryClient.setQueryData(['directChat', selectedChatId], (old: DirectChat | undefined) => {
        if (!old) return old;
        const messages = old.messages.map((m) => (m.id === updated.id ? mergeUpdatedMessage(m, updated) : m));
        const pinThis = old.pinnedMessageId === updated.id && old.pinnedMessage;
        return {
          ...old,
          messages,
          pinnedMessage: pinThis ? mergeUpdatedMessage(old.pinnedMessage!, updated) : old.pinnedMessage,
          pinnedMessages: old.pinnedMessages?.map((p) =>
            p.messageId === updated.id ? { ...p, message: mergeUpdatedMessage(p.message, updated) } : p
          ),
        };
      });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Não foi possível editar a mensagem'
      );
    },
  });

  /** Mensagem com a janela "Dados da mensagem" aberta. */
  const [mensagemParaDados, setMensagemParaDados] = useState<string | null>(null);

  /** Mensagem aguardando a escolha entre apagar para todos ou só para mim. */
  const [mensagemParaApagar, setMensagemParaApagar] = useState<Message | null>(null);

  const deleteMessageMutation = useMutation({
    mutationFn: (messageId: string) => deleteMessageApi(messageId),
    onSuccess: (updated) => {
      if (!selectedChatId) return;
      setMessageContextMenu(null);
      setMensagemParaApagar(null);
      closeEditModal();
      queryClient.setQueryData(['directChat', selectedChatId], (old: DirectChat | undefined) => {
        if (!old) return old;
        const messages = old.messages.map((m) =>
          m.id === updated.id
            ? {
                ...m,
                content: updated.content ?? '',
                deletedAt: updated.deletedAt ?? m.deletedAt ?? new Date().toISOString(),
                attachments: updated.attachments ?? m.attachments,
                favorites: updated.favorites ?? m.favorites,
              }
            : m
        );
        const clearPin = old.pinnedMessageId === updated.id;
        return {
          ...old,
          messages,
          pinnedMessageId: clearPin ? null : old.pinnedMessageId,
          pinnedMessage: clearPin ? null : old.pinnedMessage,
          pinnedMessages: old.pinnedMessages?.filter((p) => p.messageId !== updated.id),
        };
      });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Mensagem apagada');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Não foi possível apagar a mensagem'
      );
    },
  });

  const hideMessageForMeMutation = useMutation({
    mutationFn: hideMessageForMeApi,
    onSuccess: () => {
      setMessageContextMenu(null);
      setMensagemParaApagar(null);
      if (selectedChatId) queryClient.invalidateQueries({ queryKey: ['directChat', selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      queryClient.invalidateQueries({ queryKey: ['chat-unread-count', currentUser?.id] });
      toast.success('Mensagem apagada para você');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Não foi possível ocultar a mensagem'
      );
    },
  });

  const clearConversationForMeMutation = useMutation({
    mutationFn: clearConversationForMeApi,
    onSuccess: () => {
      setChatHeaderMenuOpen(false);
      if (selectedChatId) queryClient.invalidateQueries({ queryKey: ['directChat', selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ['directChats'] });
      queryClient.invalidateQueries({ queryKey: ['chat-unread-count', currentUser?.id] });
      toast.success('Histórico limpo para você. Novas mensagens continuarão aparecendo.');
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error || err?.response?.data?.message || 'Não foi possível limpar a conversa'
      );
    },
  });

  useEffect(() => {
    if (!chatHeaderMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (chatHeaderMenuRef.current?.contains(e.target as Node)) return;
      setChatHeaderMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [chatHeaderMenuOpen]);

  const contextMenuMessage = useMemo(() => {
    if (!messageContextMenu || !activeChat) return null;
    return activeChat.messages.find((m) => m.id === messageContextMenu.messageId) ?? null;
  }, [messageContextMenu, activeChat]);

  const canEditDeleteContext = useMemo(() => {
    return contextMenuMessage ? canEditOrDeleteMessage(contextMenuMessage, currentUser?.id) : false;
  }, [contextMenuMessage, currentUser?.id]);

  const editingMessageModal = useMemo(() => {
    if (!editingMessageId || !activeChat) return null;
    return activeChat.messages.find((m) => m.id === editingMessageId) ?? null;
  }, [editingMessageId, activeChat]);

  useEffect(() => {
    if (editingMessageId && activeChat && !editingMessageModal) {
      closeEditModal();
    }
  }, [editingMessageId, activeChat, editingMessageModal, closeEditModal]);

  useEffect(() => {
    if (!editingMessageId) return;
    document.body.classList.add('modal-open');
    return () => document.body.classList.remove('modal-open');
  }, [editingMessageId]);

  useEffect(() => {
    if (!editingMessageId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showEditModalEmojiPicker) {
        setShowEditModalEmojiPicker(false);
      } else {
        closeEditModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingMessageId, closeEditModal, showEditModalEmojiPicker]);

  useEffect(() => {
    if (!showEditModalEmojiPicker) return;
    const onDown = (e: MouseEvent) => {
      if (editModalEmojiWrapRef.current?.contains(e.target as Node)) return;
      setShowEditModalEmojiPicker(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [showEditModalEmojiPicker]);

  useEffect(() => {
    if (!editingMessageId) return;
    const tid = window.setTimeout(() => editModalTextareaRef.current?.focus(), 80);
    return () => clearTimeout(tid);
  }, [editingMessageId]);

  // Mantém o menu de contexto dentro da viewport (evita corte no canto direito / inferior)
  useLayoutEffect(() => {
    if (!messageContextMenu) return;
    if (typeof window === 'undefined') return;
    const el = messageContextMenuRef.current;
    if (!el) return;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { width: w, height: h } = el.getBoundingClientRect();
    if (!w && !h) return;
    let { x, y } = messageContextMenu;
    if (x + w + margin > vw) x = Math.max(margin, vw - w - margin);
    if (x < margin) x = margin;
    if (y + h + margin > vh) y = Math.max(margin, vh - h - margin);
    if (y < margin) y = margin;
    if (x !== messageContextMenu.x || y !== messageContextMenu.y) {
      setMessageContextMenu((prev) => (prev ? { ...prev, x, y } : null));
    }
  }, [messageContextMenu, canEditDeleteContext]);

  // Fechar menu de contexto da mensagem (fora do painel, scroll, Escape)
  useEffect(() => {
    if (!messageContextMenu) return;
    const close = () => setMessageContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onMouseDown = (e: MouseEvent) => {
      if (messageContextMenuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const t = setTimeout(() => {
      document.addEventListener('mousedown', onMouseDown, true);
    }, 0);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [messageContextMenu]);

  useEffect(() => {
    setMessageContextMenu(null);
  }, [selectedChatId]);

  useEffect(() => {
    setReplyingTo(null);
  }, [selectedChatId]);

  useEffect(() => {
    setMentionMenu(null);
  }, [selectedChatId]);

  useEffect(() => {
    setAttachedFiles([]);
    setComposeImageIndex(0);
  }, [selectedChatId]);

  useEffect(() => {
    if (composeImageIndex >= attachedFiles.length) {
      setComposeImageIndex(Math.max(0, attachedFiles.length - 1));
    }
  }, [composeImageIndex, attachedFiles.length]);

  const mentionableUsers = useMemo((): UserBasic[] => {
    if (!activeChat || !currentUser) return [];
    if (activeChat.chatType === 'GROUP' || activeChat.chatType === 'GROUP_CALL') {
      return (activeChat.participants ?? [])
        .map((p) => p.user)
        .filter(
          (u): u is UserBasic =>
            Boolean(u?.id) && u.id !== currentUser.id && !isGennecyBotUser(u),
        );
    }
    const other =
      activeChat.initiatorId === currentUser.id ? activeChat.recipient : activeChat.initiator;
    if (!other || other.id === currentUser.id || isGennecyBotUser(other)) return [];
    return [other];
  }, [activeChat, currentUser]);

  /** Pessoa citada por "@Nome", para abrir os dados dela. */
  const pessoaDaMencao = (mencao: string): UserBasic | null => {
    const apelido = mencao.replace(/^@/, '').toLowerCase();
    const pessoas = [
      ...(activeChat?.participants?.map((p) => p.user) ?? []),
      activeChat?.initiator,
      activeChat?.recipient,
      ...(activeChat?.messages.map((m) => m.sender) ?? []),
    ];
    return (
      pessoas.find((u): u is UserBasic => Boolean(u?.name) && mentionHandleFromName(u!.name).toLowerCase() === apelido) ??
      null
    );
  };

  const mentionOptions = useMemo(() => {
    if (!mentionMenu) return [];
    const inGennecyDm = isGennecyDirectChat(activeChat, currentUser?.id);
    return buildChatMentionOptions(mentionableUsers, mentionMenu.query, {
      includeGennecyAssistant: !inGennecyDm,
    });
  }, [mentionMenu, mentionableUsers, activeChat, currentUser?.id]);

  useEffect(() => {
    setReactionPickerForMessageId(null);
    setReactionPickerShowMore(false);
  }, [selectedChatId]);

  useEffect(() => {
    if (!reactionPickerForMessageId) return;
    const close = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('[data-reaction-picker-root]')) return;
      setReactionPickerForMessageId(null);
      setReactionPickerShowMore(false);
    };
    document.addEventListener('mousedown', close, true);
    return () => document.removeEventListener('mousedown', close, true);
  }, [reactionPickerForMessageId]);

  const applyMessageReaction = useCallback((messageId: string, emoji: string | null) => {
    if (!selectedChatId || !currentUser?.id) return;
    setReactionPickerForMessageId(null);
    setReactionPickerShowMore(false);
    const chave = ['directChat', selectedChatId];
    const atual = queryClient.getQueryData<DirectChat>(chave)?.messages?.find((m) => m.id === messageId);
    const minha = atual?.reactions?.find((r) => r.userId === currentUser.id)?.emoji;
    // Tocar na reação que já é minha tira.
    const nova = emoji === minha ? null : emoji;
    queryClient.setQueryData<DirectChat>(chave, (chat) =>
      chat && {
        ...chat,
        messages: chat.messages?.map((m) =>
          m.id !== messageId
            ? m
            : {
                ...m,
                reactions: [
                  ...(m.reactions ?? []).filter((r) => r.userId !== currentUser.id),
                  ...(nova ? [{ userId: currentUser.id, emoji: nova }] : []),
                ],
              },
        ),
      },
    );
    void recursosApi.reagir(messageId, nova).catch(() => {
      toast.error('Não foi possível reagir');
      void queryClient.invalidateQueries({ queryKey: chave });
    });
  }, [selectedChatId, currentUser?.id, queryClient]);

  const downloadAttachmentFile = useCallback(async (url: string, fileName: string) => {
    const triggerLinkDownload = (targetUrl: string, targetName: string) => {
      const link = document.createElement('a');
      link.href = targetUrl;
      link.download = targetName || 'anexo';
      link.rel = 'noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };

    try {
      const response = await api.get('/chats/direct/attachments/download', {
        params: { url, fileName },
        responseType: 'blob',
        timeout: 30000,
      });
      const blob = response.data as Blob;
      if (!(blob instanceof Blob)) throw new Error('Resposta de download inválida');
      const objectUrl = URL.createObjectURL(blob);
      triggerLinkDownload(objectUrl, fileName);
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      console.error('Falha ao baixar anexo:', error);
      toast.error('Não foi possível baixar o anexo.');
    }
  }, []);

  /** Copia a imagem para a área de transferência (o navegador só aceita PNG). */
  const copyImageToClipboard = useCallback(async (url: string, fileName: string) => {
    const png = async (): Promise<Blob> => {
      const response = await api.get('/chats/direct/attachments/download', {
        params: { url, fileName },
        responseType: 'blob',
        timeout: 30000,
      });
      const bitmap = await createImageBitmap(response.data as Blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png')
      );
    };
    try {
      // A promessa vai dentro do ClipboardItem para não perder o clique enquanto baixa.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
      toast.success('Imagem copiada');
    } catch (error) {
      console.error('Falha ao copiar imagem:', error);
      toast.error('Não foi possível copiar a imagem.');
    }
  }, []);

  const handleSend = useCallback(() => {
    if (!selectedChatId) return;
    const text = messageInput.trim();
    if (!text && attachedFiles.length === 0) return;
    enviarNaHora(
      {
        chatId: selectedChatId,
        content: text || '📎',
        files: attachedFiles,
        ...(replyingTo ? { replyToId: replyingTo.id } : {}),
        ...(selectedTopicId ? { topicId: selectedTopicId } : {}),
      },
      replyingTo,
    );
    avisarEscrevendo(selectedChatId, 'stop');
    setMessageInput('');
    setAttachedFiles([]);
    setReplyingTo(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = '44px';
    }
  }, [selectedChatId, selectedTopicId, messageInput, attachedFiles, replyingTo, enviarNaHora]);

  const abortVoiceRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      recorder.onstop = () => {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        recordingChunksRef.current = [];
        mediaRecorderRef.current = null;
        mediaStreamRef.current = null;
      };
      try {
        recorder.stop();
      } catch {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        recordingChunksRef.current = [];
        mediaRecorderRef.current = null;
        mediaStreamRef.current = null;
      }
    } else {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaRecorderRef.current = null;
      mediaStreamRef.current = null;
    }
    if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
    if (recordingMaxTimerRef.current) clearTimeout(recordingMaxTimerRef.current);
    recordingIntervalRef.current = null;
    recordingMaxTimerRef.current = null;
    voiceRecordingActiveRef.current = false;
    setVoiceRecordingActive(false);
    setVoiceRecordingMs(0);
  }, []);

  const stopVoiceRecordingAndSend = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    recorder.onstop = () => {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      const mime = recorder.mimeType || 'audio/webm';
      const blob = new Blob(recordingChunksRef.current, { type: mime });
      recordingChunksRef.current = [];
      mediaRecorderRef.current = null;
      mediaStreamRef.current = null;
      if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
      if (recordingMaxTimerRef.current) clearTimeout(recordingMaxTimerRef.current);
      recordingIntervalRef.current = null;
      recordingMaxTimerRef.current = null;
      voiceRecordingActiveRef.current = false;
      setVoiceRecordingActive(false);
      setVoiceRecordingMs(0);
      if (blob.size < 900) {
        toast.error('Áudio muito curto');
        return;
      }
      const ext = mime.includes('webm') ? 'webm' : mime.includes('mp4') ? 'm4a' : 'webm';
      const file = new File([blob], `mensagem-de-voz-${Date.now()}.${ext}`, { type: mime });
      if (!selectedChatId) return;
      enviarNaHora(
        {
          chatId: selectedChatId,
          content: '📎',
          files: [file],
          ...(replyingTo ? { replyToId: replyingTo.id } : {}),
          ...(selectedTopicId ? { topicId: selectedTopicId } : {}),
        },
        replyingTo,
      );
      setReplyingTo(null);
    };
    try {
      recorder.stop();
    } catch {
      abortVoiceRecording();
    }
  }, [selectedChatId, selectedTopicId, replyingTo, enviarNaHora, abortVoiceRecording]);

  const startVoiceRecording = useCallback(async () => {
    if (!selectedChatId || voiceRecordingActiveRef.current) return;
    if (messageInput.trim() || attachedFiles.length > 0) {
      toast.error('Envie ou apague o texto e os anexos antes de gravar áudio');
      return;
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Seu navegador não suporta gravação de áudio');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mime = pickAudioRecorderMimeType();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recordingChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordingChunksRef.current.push(e.data);
      };
      recorder.start(200);
      voiceRecordingActiveRef.current = true;
      setVoiceRecordingActive(true);
      setVoiceRecordingMs(0);
      const t0 = Date.now();
      recordingIntervalRef.current = setInterval(() => setVoiceRecordingMs(Date.now() - t0), 200);
      recordingMaxTimerRef.current = setTimeout(() => {
        if (voiceRecordingActiveRef.current) {
          toast('Limite de 2 minutos de gravação');
          stopVoiceRecordingAndSend();
        }
      }, 120_000);
    } catch {
      toast.error('Não foi possível acessar o microfone');
    }
  }, [selectedChatId, messageInput, attachedFiles, stopVoiceRecordingAndSend]);

  useEffect(() => {
    abortVoiceRecording();
  }, [selectedChatId, abortVoiceRecording]);

  const resizeComposerTextarea = useCallback((ta: HTMLTextAreaElement) => {
    ta.style.height = 'auto';
    const h = Math.round(Math.min(Math.max(ta.scrollHeight, 44), 120));
    ta.style.height = `${h}px`;
  }, []);

  const insertMention = useCallback(
    (opt: ChatMentionOption) => {
      const ta = textareaRef.current;
      if (!ta || !mentionMenu) return;
      const { value, cursor } = applyMentionInsert(
        messageInput,
        ta.selectionStart,
        ta.selectionEnd,
        mentionMenu.start,
        opt.insertText,
      );
      setMessageInput(value);
      setMentionMenu(null);
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(cursor, cursor);
        resizeComposerTextarea(ta);
      });
    },
    [mentionMenu, messageInput, resizeComposerTextarea],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionMenu) {
      if (e.key === 'ArrowDown' && mentionOptions.length > 0) {
        e.preventDefault();
        setMentionMenu((m) =>
          m
            ? { ...m, activeIndex: (m.activeIndex + 1) % mentionOptions.length }
            : null,
        );
        return;
      }
      if (e.key === 'ArrowUp' && mentionOptions.length > 0) {
        e.preventDefault();
        setMentionMenu((m) =>
          m
            ? {
                ...m,
                activeIndex: (m.activeIndex - 1 + mentionOptions.length) % mentionOptions.length,
              }
            : null,
        );
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && mentionOptions.length > 0) {
        e.preventDefault();
        const opt = mentionOptions[mentionMenu.activeIndex];
        if (opt) insertMention(opt);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionMenu(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart ?? value.length;
    setMessageInput(value);
    const detected = detectMentionQuery(value, cursor);
    if (!detected) {
      setMentionMenu(null);
    } else {
      setMentionMenu((prev) =>
        prev && prev.start === detected.start && prev.query === detected.query
          ? prev
          : { ...detected, activeIndex: 0 },
      );
    }
    resizeComposerTextarea(e.target);
  };

  const insertEmoji = (emoji: string) => {
    const ta = textareaRef.current;
    if (!ta) {
      setMessageInput(v => v + emoji);
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const v = messageInput;
    const newV = v.slice(0, start) + emoji + v.slice(end);
    setMessageInput(newV);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + emoji.length;
      ta.setSelectionRange(pos, pos);
      ta.style.height = 'auto';
      const h = Math.round(Math.min(Math.max(ta.scrollHeight, 44), 120));
      ta.style.height = `${h}px`;
    });
  };

  const insertEmojiInEditModal = useCallback((emoji: string) => {
    const ta = editModalTextareaRef.current;
    if (!ta) {
      setEditDraft((v) => v + emoji);
      return;
    }
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    setEditDraft((v) => v.slice(0, start) + emoji + v.slice(end));
    queueMicrotask(() => {
      const el = editModalTextareaRef.current;
      if (!el) return;
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  }, []);

  const commitEditMessage = useCallback(() => {
    if (!editingMessageId) return;
    const t = editDraft.trim();
    if (!t) {
      toast.error('A mensagem não pode ficar vazia');
      return;
    }
    if (t.length > 5000) return;
    editMessageMutation.mutate({ messageId: editingMessageId, content: t });
  }, [editingMessageId, editDraft, editMessageMutation]);

  const appendFilesToComposer = useCallback((files: File[]) => {
    if (!files.length) return;
    setAttachedFiles((prev) => dedupeFiles([...prev, ...files]).slice(0, MAXIMO_DE_ANEXOS));
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    appendFilesToComposer(files);
    e.target.value = '';
  };

  const removeFile = (idx: number) => {
    setAttachedFiles(prev => prev.filter((_, i) => i !== idx));
  };

  const handleComposerDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingFiles) setIsDraggingFiles(true);
  }, [isDraggingFiles]);

  const handleComposerDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    setIsDraggingFiles(false);
  }, []);

  const handleComposerDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    const files = Array.from(e.dataTransfer.files || []);
    appendFilesToComposer(files);
  }, [appendFilesToComposer]);

  const handleComposerPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const files = getFilesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      appendFilesToComposer(files);
    },
    [appendFilesToComposer],
  );

  // Ctrl+V com a conversa aberta vale mesmo sem o cursor no campo de mensagem.
  useEffect(() => {
    if (!selectedChatId) return;
    const colar = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !e.clipboardData) return;
      // Em outro campo (busca, edição, o próprio composer) o colar segue o normal.
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      // Com uma janela por cima da conversa, o que foi colado não é para ela.
      const painel = painelConversaRef.current;
      if (!painel) return;
      const area = painel.getBoundingClientRect();
      const noMeio = document.elementFromPoint(area.left + area.width / 2, area.top + area.height / 2);
      if (!painel.contains(noMeio)) return;

      const files = getFilesFromClipboard(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        appendFilesToComposer(files);
        return;
      }
      const texto = e.clipboardData.getData('text/plain');
      if (!texto) return;
      e.preventDefault();
      const campo = textareaRef.current;
      const inicio = campo?.selectionStart ?? campo?.value.length ?? 0;
      const fim = campo?.selectionEnd ?? inicio;
      setMessageInput((v) => (v.slice(0, inicio) + texto + v.slice(fim)).slice(0, 5000));
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(inicio + texto.length, inicio + texto.length);
        ta.style.height = 'auto';
        ta.style.height = `${Math.round(Math.min(Math.max(ta.scrollHeight, 44), 120))}px`;
      });
    };
    document.addEventListener('paste', colar);
    return () => document.removeEventListener('paste', colar);
  }, [selectedChatId, appendFilesToComposer]);

  // Helpers
  const getOtherUser = (chat: DirectChat): UserBasic | null => {
    if (chat.chatType === 'GROUP' || chat.chatType === 'GROUP_CALL') return null;
    if (!currentUser) return null;
    return chat.initiatorId === currentUser.id ? chat.recipient : chat.initiator;
  };

  const getChatDisplayName = (chat: DirectChat) => {
    if (chat.chatType === 'GROUP' || chat.chatType === 'GROUP_CALL') {
      return chat.groupName || (chat.chatType === 'GROUP_CALL' ? 'Chamada' : 'Grupo');
    }
    return getOtherUser(chat)?.name || 'Conversa';
  };

  const getChatSubtitle = (chat: DirectChat) => {
    if (chat.chatType === 'GROUP_CALL') {
      return 'Sala temporária desta ligação';
    }
    if (chat.chatType === 'GROUP') {
      const participants = chat.participants ?? [];
      const hasCurrentUser = participants.some((p) => p.userId === currentUser?.id);
      const otherNames = participants
        .filter((p) => p.user?.name)
        .filter((p) => p.userId !== currentUser?.id)
        .map((p) => p.user.name.trim())
        .filter(Boolean);
      const names = hasCurrentUser ? ['Você', ...otherNames] : otherNames;

      if (names.length > 0) {
        return names.join(', ');
      }

      const count = chat.participants?.length || 0;
      return `${count} participante${count === 1 ? '' : 's'}`;
    }
    return getOtherUser(chat)?.employee?.department ?? 'Conversa direta';
  };

  const souAdmin = Boolean(activeChat?.participants?.find((p) => p.userId === currentUser?.id)?.isAdmin);
  const somenteAdmins = activeChat?.chatType === 'GROUP' && !!activeChat.onlyAdminsSend && !souAdmin;
  const silenciada = !!chats.find((c) => c.id === activeChat?.id)?.mute;
  const nomeDoParticipante = (chat: DirectChat) => (userId: string) =>
    chat.participants?.find((p) => p.userId === userId)?.user?.name;
  const escrevendoNaAberta = activeChat
    ? textoDeEscrevendo(escrevendo[activeChat.id], nomeDoParticipante(activeChat), activeChat.chatType !== 'DIRECT')
    : null;

  const getUnreadCount = (chat: DirectChat): number => {
    if (chat.unreadCount !== undefined) return chat.unreadCount;
    if (!currentUser) return 0;
    return chat.messages.filter(
      (m) => !messageIsSystemLike(m) && !m.isRead && m.senderId !== currentUser.id
    ).length;
  };

  const getLastMessage = (chat: DirectChat) => {
    return chat.messages[chat.messages.length - 1] ?? null;
  };

  // Fechar e limpar busca ao trocar de conversa
  useEffect(() => {
    setShowMsgSearch(false);
    setMsgSearchQuery('');
    setShowStarredMsgSidebar(false);
    setStarredMsgSearchQuery('');
    setReplyingTo(null);
    setAttachedFiles([]);
    setSelectedTopicId(null);
    setShowTopics(false);
    closeEditModal();
  }, [selectedChatId, closeEditModal]);

  // Focar input quando o painel abre
  useEffect(() => {
    if (showMsgSearch) {
      setTimeout(() => msgSearchInputRef.current?.focus(), 50);
    } else {
      setMsgSearchQuery('');
    }
  }, [showMsgSearch]);

  const msgSearchResults = useMemo(() => {
    const query = msgSearchQuery.trim();
    if (!query || !activeChat) return [];
    return activeChat.messages
      .filter(
        (m) =>
          !m.deletedAt && m.content && m.content !== '📎' && textMatchesSearch(m.content, query)
      )
      .slice()
      .reverse();
  }, [msgSearchQuery, activeChat]);

  const scrollToMessage = useCallback((msgId: string) => {
    const el = msgRefs.current.get(msgId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('msg-highlight');
      setTimeout(() => el.classList.remove('msg-highlight'), 2000);
    }
  }, []);

  const favoritedMessagesInChat = useMemo(() => {
    if (!activeChat) return [];
    return activeChat.messages
      .filter((m) => isMessageFavorited(m) && !m.deletedAt)
      .slice()
      .reverse();
  }, [activeChat]);

  const topicsEnabled =
    activeChat?.chatType === 'DIRECT' || activeChat?.chatType === 'GROUP';

  const { data: chatTopicsData } = useQuery({
    queryKey: ['chatTopics', selectedChatId],
    queryFn: () => fetchChatTopics(selectedChatId!),
    enabled: !!selectedChatId && topicsEnabled,
    refetchInterval: () => visibleTabRefetchInterval(15_000),
  });

  const chatTopics = chatTopicsData?.topics ?? [];

  const topicFilteredMessages = useMemo(() => {
    if (!activeChat) return [];
    const jaVieram = new Set(activeChat.messages.map((m) => m.id));
    const aCaminho = pendentes.filter((m) => m.chatId === activeChat.id && !jaVieram.has(m.id));
    return [...activeChat.messages, ...aCaminho].filter((m) => {
      const msgTopic = m.topicId ?? null;
      if (selectedTopicId) return msgTopic === selectedTopicId;
      return !msgTopic;
    });
  }, [activeChat, selectedTopicId, pendentes]);

  // Com o resultado da ligação na tela, o aviso de "iniciada" fica de fora.
  const mensagensNaTela = useMemo(() => {
    const encerradas = new Set(
      topicFilteredMessages.map((m) => {
        const call = parseCallContent(m.content);
        return call && !call.started ? call.callId : undefined;
      })
    );
    return topicFilteredMessages.filter((m) => {
      const call = parseCallContent(m.content);
      return !(call?.started && call.callId && encerradas.has(call.callId));
    });
  }, [topicFilteredMessages]);

  const selectedTopicTitle =
    selectedTopicId != null
      ? chatTopics.find((t) => t.id === selectedTopicId)?.title ?? null
      : null;

  const starredMsgSearchResults = useMemo(() => {
    const q = starredMsgSearchQuery.trim();
    if (!q) return favoritedMessagesInChat;
    return favoritedMessagesInChat.filter((m) => {
      if (m.content && m.content !== '📎' && textMatchesSearch(m.content, q)) return true;
      return m.attachments?.some((a) => textMatchesSearch(a.fileName, q)) ?? false;
    });
  }, [favoritedMessagesInChat, starredMsgSearchQuery]);

  const filteredGroupParticipants = useMemo(() => {
    if (!activeChat || activeChat.chatType !== 'GROUP') return [];
    const search = groupMemberSearch.trim();
    const participants = activeChat.participants ?? [];
    if (!search) return participants;
    return participants.filter((p) => textMatchesSearch(p.user?.name, search));
  }, [activeChat, groupMemberSearch]);

  /** Membro do grupo: pode editar nome e descrição (igual à API). */
  const isCurrentUserGroupMember = useMemo(() => {
    if (!activeChat || !currentUser?.id) return false;
    if (activeChat.chatType !== 'GROUP' && activeChat.chatType !== 'GROUP_CALL') return false;
    const uid = String(currentUser.id);
    return activeChat.participants?.some((x) => String(x.userId) === uid) ?? false;
  }, [activeChat, currentUser]);

  const participantIdSet = useMemo(() => {
    if (!activeChat?.participants) return new Set<string>();
    return new Set(activeChat.participants.map((p) => String(p.userId)));
  }, [activeChat?.participants]);

  const usersAvailableToAdd = useMemo(() => {
    return users.filter((u) => !participantIdSet.has(String(u.id)));
  }, [users, participantIdSet]);

  const filteredUsersToAdd = useMemo(() => {
    const q = addMemberPickSearch.trim();
    if (!q) return usersAvailableToAdd;
    return usersAvailableToAdd.filter(
      (u) =>
        textMatchesSearch(u.name, q) ||
        textMatchesSearch(u.employee?.department, q)
    );
  }, [usersAvailableToAdd, addMemberPickSearch]);

  const addMemberUsersByLetter = useMemo(() => {
    const grouped = new Map<string, UserBasic[]>();
    for (const u of filteredUsersToAdd) {
      const letter = (u.name?.trim()?.[0] || '#').toUpperCase();
      const key = /[A-ZÀ-Ú]/i.test(letter) ? letter : '#';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(u);
    }
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
  }, [filteredUsersToAdd]);

  /** Contato aberto a partir da sidebar do grupo → mostrar voltar em vez de fechar. */
  const contactDetailsOpenedFromGroup = useMemo(
    () =>
      Boolean(
        contactDetailsUser && showGroupDetails && activeChat?.chatType === 'GROUP'
      ),
    [contactDetailsUser, showGroupDetails, activeChat?.chatType]
  );

  // A pesquisa fica por cima dos dados; abrir os dados depois fecha a pesquisa.
  useEffect(() => {
    if (showGroupDetails || contactDetailsUser) setShowMsgSearch(false);
  }, [showGroupDetails, contactDetailsUser]);

  useEffect(() => {
    if (!showGroupDetails && !contactDetailsUser) setMidiaAberta(false);
  }, [showGroupDetails, contactDetailsUser]);

  const limparConversa = () => {
    if (
      !window.confirm(
        'Limpar o histórico só para você? Os outros continuam vendo as mensagens. Novas mensagens continuarão aparecendo.'
      )
    )
      return;
    if (selectedChatId) clearConversationForMeMutation.mutate(selectedChatId);
  };

  const painelLateralAberto = Boolean(
    selectedChatId &&
      (showMsgSearch || contactDetailsUser || (activeChat?.chatType === 'GROUP' && showGroupDetails))
  );

  // Filtros da lista. As conversas favoritas ficam guardadas neste navegador.
  const [filtroLista, setFiltroLista] = useState<FiltroConversas>('tudo');
  const { listas, salvarLista, excluirLista } = useListasConversas(currentUser?.id);
  const {
    geral: temaGeral,
    proprio: temaProprio,
    salvar: salvarTema,
    usarGeral: usarTemaGeral,
    atributosTema,
  } = useTemaChat(currentUser?.id, selectedChatId);
  const [temaAberto, setTemaAberto] = useState<'conversa' | 'geral' | null>(null);
  const [menuListaAberto, setMenuListaAberto] = useState(false);
  /** A lista da esquerda mostra as ligações no lugar das conversas. */
  const [verLigacoes, setVerLigacoes] = useState(false);
  const [buscaLigacoes, setBuscaLigacoes] = useState('');
  const [favoritas, setFavoritas] = useState<string[]>([]);
  const chaveFavoritas = currentUser?.id ? 'chat-favoritas:' + currentUser.id : null;

  useEffect(() => {
    if (!chaveFavoritas) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chaveFavoritas) || '[]');
      setFavoritas(Array.isArray(salvas) ? salvas : []);
    } catch {
      setFavoritas([]);
    }
  }, [chaveFavoritas]);

  // Arquivadas saem da lista principal (salvo neste navegador, como as favoritas).
  const [arquivadas, setArquivadas] = useState<string[]>([]);
  const chaveArquivadas = currentUser?.id ? 'chat-arquivadas:' + currentUser.id : null;
  const [verArquivadas, setVerArquivadas] = useState(false);
  /** Conversas marcadas; `null` fora do modo de seleção. */
  const [marcadas, setMarcadas] = useState<string[] | null>(null);
  const [maisDaSelecao, setMaisDaSelecao] = useState(false);
  const selecionando = marcadas !== null;

  useEffect(() => {
    if (!chaveArquivadas) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chaveArquivadas) || '[]');
      setArquivadas(Array.isArray(salvas) ? salvas : []);
    } catch {
      setArquivadas([]);
    }
  }, [chaveArquivadas]);

  const gravarArquivadas = (novas: string[]) => {
    setArquivadas(novas);
    try {
      if (chaveArquivadas) localStorage.setItem(chaveArquivadas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };

  // Apagadas da lista, com a data da última mensagem daquele momento: chegando outra, a conversa
  // volta (mesma regra do app do celular). Fica salvo neste navegador.
  const [apagadas, setApagadas] = useState<Record<string, string>>({});
  const chaveApagadas = currentUser?.id ? 'chat-apagadas:' + currentUser.id : null;

  useEffect(() => {
    if (!chaveApagadas) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chaveApagadas) || '{}');
      setApagadas(salvas && typeof salvas === 'object' ? salvas : {});
    } catch {
      setApagadas({});
    }
  }, [chaveApagadas]);

  const apagarConversa = async (chatId: string) => {
    if (!window.confirm('Apagar conversa? As mensagens somem só para você e a conversa sai da sua lista até chegar mensagem nova.'))
      return;
    const ultima = chats.find((c) => c.id === chatId)?.lastMessageAt ?? '';
    try {
      await clearConversationForMeApi(chatId);
    } catch {
      toast.error('Erro ao apagar a conversa');
      return;
    }
    const novas = { ...apagadas, [chatId]: ultima };
    setApagadas(novas);
    try {
      if (chaveApagadas) localStorage.setItem(chaveApagadas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
    if (fixadas.includes(chatId)) alternarFixada(chatId);
    setContactDetailsUser(null);
    setSelectedChatId(null);
    queryClient.removeQueries({ queryKey: ['directChat', chatId] });
    queryClient.invalidateQueries({ queryKey: ['directChats'] });
    queryClient.invalidateQueries({ queryKey: ['chat-unread-count', currentUser?.id] });
  };

  const concluirSelecao = () => {
    setMarcadas(null);
    setMaisDaSelecao(false);
  };

  const marcar = (chatId: string) =>
    setMarcadas((atuais) =>
      atuais?.includes(chatId) ? atuais.filter((id) => id !== chatId) : [...(atuais ?? []), chatId],
    );

  const alternarFavorita = (chatId: string) => {
    const novas = favoritas.includes(chatId) ? favoritas.filter((id) => id !== chatId) : [...favoritas, chatId];
    setFavoritas(novas);
    try {
      if (chaveFavoritas) localStorage.setItem(chaveFavoritas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };

  // Conversas presas no topo da lista (fica salvo neste navegador, como as favoritas).
  const [fixadas, setFixadas] = useState<string[]>([]);
  const chaveFixadas = currentUser?.id ? 'chat-fixadas:' + currentUser.id : null;
  /** Menu aberto numa conversa da lista, na posição do clique. */
  const [menuConversa, setMenuConversa] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!chaveFixadas) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chaveFixadas) || '[]');
      setFixadas(Array.isArray(salvas) ? salvas : []);
    } catch {
      setFixadas([]);
    }
  }, [chaveFixadas]);

  // "Marcar como não lida": fica salvo neste navegador e sai quando a conversa é aberta, como no app.
  const [marcadasNaoLidas, setMarcadasNaoLidas] = useState<string[]>([]);
  const chaveNaoLidas = currentUser?.id ? 'chat-nao-lidas:' + currentUser.id : null;
  useEffect(() => {
    if (!chaveNaoLidas) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chaveNaoLidas) || '[]');
      setMarcadasNaoLidas(Array.isArray(salvas) ? salvas : []);
    } catch {
      setMarcadasNaoLidas([]);
    }
  }, [chaveNaoLidas]);
  const gravarNaoLidas = (novas: string[]) => {
    setMarcadasNaoLidas(novas);
    try {
      if (chaveNaoLidas) localStorage.setItem(chaveNaoLidas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };
  useEffect(() => {
    if (selectedChatId && marcadasNaoLidas.includes(selectedChatId)) {
      gravarNaoLidas(marcadasNaoLidas.filter((id) => id !== selectedChatId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChatId, marcadasNaoLidas]);

  // Iguais no site e no celular.
  const guardarNoNavegador = (chave: string | null, valor: unknown) => {
    try {
      if (chave) localStorage.setItem(chave, JSON.stringify(valor));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };
  usePreferenciaSincronizada<string>('favorites', favoritas, (v) => {
    setFavoritas(v);
    guardarNoNavegador(chaveFavoritas, v);
  }, !!currentUser?.id);
  usePreferenciaSincronizada<string>('archived', arquivadas, (v) => {
    setArquivadas(v);
    guardarNoNavegador(chaveArquivadas, v);
  }, !!currentUser?.id);
  usePreferenciaSincronizada<string>('pinned', fixadas, (v) => {
    setFixadas(v);
    guardarNoNavegador(chaveFixadas, v);
  }, !!currentUser?.id);

  const alternarFixada = (chatId: string) => {
    let novas: string[];
    if (fixadas.includes(chatId)) {
      novas = fixadas.filter((id) => id !== chatId);
    } else {
      // Conversa que sumiu da lista não ocupa vaga.
      const atuais = fixadas.filter((id) => chats.some((c) => c.id === id));
      if (atuais.length >= 3) {
        toast.error('Só dá para fixar 3 conversas.');
        return;
      }
      novas = [...atuais, chatId];
    }
    setFixadas(novas);
    try {
      if (chaveFixadas) localStorage.setItem(chaveFixadas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };

  const arquivar = (chatIds: string[]) => {
    gravarArquivadas([...new Set([...arquivadas, ...chatIds])]);
    // Arquivada não fica presa no topo.
    if (!chatIds.some((id) => fixadas.includes(id))) return;
    const novas = fixadas.filter((id) => !chatIds.includes(id));
    setFixadas(novas);
    try {
      if (chaveFixadas) localStorage.setItem(chaveFixadas, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };

  const desarquivar = (chatIds: string[]) => {
    gravarArquivadas(arquivadas.filter((id) => !chatIds.includes(id)));
    // Sem mais nenhuma arquivada, volta para a lista.
    if (!chats.some((c) => arquivadas.includes(c.id) && !chatIds.includes(c.id))) setVerArquivadas(false);
  };

  const marcarComoLidas = async (ids: string[]) => {
    if (marcadasNaoLidas.some((id) => ids.includes(id))) gravarNaoLidas(marcadasNaoLidas.filter((id) => !ids.includes(id)));
    const alvo = chats.filter((c) => ids.includes(c.id) && getUnreadCount(c) > 0);
    try {
      await Promise.all(alvo.map((c) => markAsRead(c.id)));
    } catch {
      toast.error('Erro ao marcar como lidas');
    }
    void refetchChats();
  };

  const abrirMenuConversa = (id: string, x: number, y: number) =>
    setMenuConversa({
      id,
      x: Math.max(8, Math.min(x, window.innerWidth - 240)),
      y: Math.max(8, Math.min(y, window.innerHeight - 220)),
    });

  // Conversa com a IA não aparece nesta página.
  const conversasVisiveis = chats.filter(
    (chat) => !isGennecyDirectChat(chat, currentUser?.id) && apagadas[chat.id] !== (chat.lastMessageAt ?? ''),
  );
  const naLista = conversasVisiveis.filter((chat) => !arquivadas.includes(chat.id));
  const guardadas = conversasVisiveis.filter((chat) => arquivadas.includes(chat.id));
  // Quantas conversas cada filtro mostra, como no app.
  const totaisDosFiltros: Record<string, number> = {
    tudo: naLista.length,
    naoLidas: naLista.filter((chat) => getUnreadCount(chat) > 0 || marcadasNaoLidas.includes(chat.id)).length,
    favoritas: naLista.filter((chat) => favoritas.includes(chat.id)).length,
    grupos: naLista.filter((chat) => chat.chatType === 'GROUP').length,
    ...Object.fromEntries(
      listas.map((l) => [`lista:${l.id}`, naLista.filter((chat) => l.chatIds.includes(chat.id)).length]),
    ),
  };
  const filteredChats = (verArquivadas ? guardadas : naLista).filter(chat => {
    if (verArquivadas) return textMatchesSearch(getChatDisplayName(chat), searchTerm);
    if (filtroLista === 'naoLidas' && getUnreadCount(chat) === 0 && !marcadasNaoLidas.includes(chat.id)) return false;
    if (filtroLista === 'favoritas' && !favoritas.includes(chat.id)) return false;
    if (filtroLista === 'grupos' && chat.chatType !== 'GROUP') return false;
    if (filtroLista.startsWith('lista:') && !listas.find((l) => 'lista:' + l.id === filtroLista)?.chatIds.includes(chat.id)) {
      return false;
    }
    return textMatchesSearch(getChatDisplayName(chat), searchTerm);
  });
  // As fixadas sobem; o resto continua na ordem da última mensagem.
  filteredChats.sort((a, b) => Number(fixadas.includes(b.id)) - Number(fixadas.includes(a.id)));

  const filteredUsers = users.filter(
    u =>
      !isGennecyBotUser(u) &&
      (textMatchesSearch(u.name, userSearch) || textMatchesSearch(u.employee?.department, userSearch))
  );

  const usersByLetter = useMemo(() => {
    const grouped = new Map<string, UserBasic[]>();
    for (const u of filteredUsers) {
      const letter = (u.name?.trim()?.[0] || '#').toUpperCase();
      const key = /[A-ZÀ-Ú]/i.test(letter) ? letter : '#';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(u);
    }
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
  }, [filteredUsers]);

  const toggleGroupMember = (userId: string) => {
    setGroupMembers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const toggleAddMemberPick = (userId: string) => {
    setAddMemberPickSelection((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleCreateGroup = () => {
    if (!newGroupName.trim()) {
      toast.error('Informe o nome do grupo');
      return;
    }
    if (groupMembers.length === 0) {
      toast.error('Selecione ao menos 1 participante');
      return;
    }
    createGroupMutation.mutate({
      groupName: newGroupName.trim(),
      groupDescription: newGroupDescription.trim() || undefined,
      groupAvatarFile: newGroupPhotoFile,
      participantIds: groupMembers,
    });
  };

  const handleResizeStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMobileView) return;
    e.preventDefault();
    setIsResizing(true);
  };

  const showLeftPanel = !isMobileView || !selectedChatId;
  const showRightPanel = !isMobileView || !!selectedChatId;

  return (
    <>
    <div className="h-full w-full overflow-hidden">
      <div
        ref={layoutRef}
        className={clsx(
          'flex h-full overflow-hidden bg-gray-50 dark:bg-gray-950',
          isResizing && 'cursor-col-resize'
        )}
      >
      {/* ── Left Panel ─────────────────────────────────────────── */}
      {showLeftPanel && (
        <div
          style={!isMobileView ? { width: `${leftPanelWidth}px` } : undefined}
          className={clsx(
            'flex flex-col bg-white dark:bg-gray-900',
            isMobileView ? 'border-r border-gray-200 dark:border-gray-800' : 'border-r-0',
            isMobileView ? 'w-full' : 'flex-shrink-0'
          )}
        >
          {/* Header */}
          <div className="px-4 py-3 bg-white dark:bg-gray-900">
            {/* Título e nova conversa; a busca vem embaixo. */}
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {selecionando ? (
                  <button
                    type="button"
                    onClick={concluirSelecao}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700"
                    title="Concluir seleção"
                    aria-label="Concluir seleção"
                  >
                    <Check size={18} strokeWidth={2.6} />
                  </button>
                ) : verArquivadas ? (
                  <button
                    type="button"
                    onClick={() => setVerArquivadas(false)}
                    className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                    title="Voltar às conversas"
                    aria-label="Voltar às conversas"
                  >
                    <ChevronLeft size={20} />
                  </button>
                ) : null}
                <h2 className="truncate text-xl font-semibold text-gray-900 dark:text-gray-100">
                  {showUsers
                    ? 'Nova conversa'
                    : verLigacoes
                      ? 'Ligações'
                      : marcadas?.length
                        ? `${marcadas.length} ${marcadas.length === 1 ? 'selecionada' : 'selecionadas'}`
                        : verArquivadas
                          ? 'Arquivadas'
                          : 'Conversas'}
                </h2>
              </div>
              <div className={clsx('flex shrink-0 items-center gap-1', selecionando && 'hidden')}>
              <button
                type="button"
                onClick={() => {
                  setShowUsers(false);
                  setVerArquivadas(false);
                  setVerLigacoes((v) => !v);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 outline-none transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800"
                title={verLigacoes ? 'Voltar às conversas' : 'Ligações'}
                aria-label={verLigacoes ? 'Voltar às conversas' : 'Ligações'}
              >
                {verLigacoes ? <MessageSquare size={19} /> : <Phone size={19} />}
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuListaAberto((v) => !v)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 outline-none transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 dark:focus-visible:bg-gray-800"
                  title="Mais opções"
                  aria-label="Mais opções"
                  aria-expanded={menuListaAberto}
                >
                  <MoreVertical size={20} />
                </button>
                {menuListaAberto && (
                  <>
                    <div className="fixed inset-0 z-[60]" onClick={() => setMenuListaAberto(false)} />
                    <div
                      role="menu"
                      className="absolute right-0 top-[calc(100%+6px)] z-[61] w-60 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-600 dark:bg-gray-800"
                    >
                      {!showUsers && !verLigacoes &&
                        (
                          [
                            ['Selecionar conversas', CircleCheck, () => setMarcadas([])],
                            ['Marcar tudo como lido', CheckCheck, () => void marcarComoLidas(conversasVisiveis.map((c) => c.id))],
                          ] as const
                        ).map(([rotulo, Icone, acao]) => (
                          <button
                            key={rotulo}
                            type="button"
                            role="menuitem"
                            className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                            onClick={() => {
                              setMenuListaAberto(false);
                              acao();
                            }}
                          >
                            <Icone size={16} className="shrink-0 text-slate-400 transition-colors group-hover:text-red-400" aria-hidden />
                            <span>{rotulo}</span>
                          </button>
                        ))}
                      <button
                        type="button"
                        role="menuitem"
                        className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                        onClick={() => {
                          setMenuListaAberto(false);
                          setTemaAberto('geral');
                        }}
                      >
                        <Palette
                          size={16}
                          className="shrink-0 text-slate-400 transition-colors group-hover:text-red-400"
                          aria-hidden
                        />
                        <span>Tema do chat</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setVerLigacoes(false);
                  setVerArquivadas(false);
                  setShowUsers(v => !v);
                }}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-500/40 dark:bg-red-900/40 dark:text-red-300 dark:hover:bg-red-900/60"
                title={showUsers ? 'Voltar às conversas' : 'Nova conversa'}
                aria-label={showUsers ? 'Voltar às conversas' : 'Nova conversa'}
              >
                {/* O + gira e vira X quando a lista de usuários está aberta. */}
                <Plus size={22} className={clsx('transition-transform duration-200', showUsers && 'rotate-45')} />
              </button>
              </div>
            </div>
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                placeholder={showUsers ? 'Buscar usuário...' : verLigacoes ? 'Buscar ligação...' : 'Buscar conversa...'}
                value={showUsers ? userSearch : verLigacoes ? buscaLigacoes : searchTerm}
                onChange={e =>
                  (showUsers ? setUserSearch : verLigacoes ? setBuscaLigacoes : setSearchTerm)(e.target.value)
                }
                className="h-10 w-full rounded-lg border border-transparent bg-gray-100 pl-11 pr-4 text-sm text-gray-900 outline-none transition-colors placeholder:text-gray-500 focus:border-red-500/50 focus:bg-white focus:ring-2 focus:ring-red-500/20 dark:bg-gray-800 dark:text-gray-100 dark:focus:bg-gray-800"
              />
            </div>
            {!showUsers && !verLigacoes && !verArquivadas && (
              <div className={clsx(selecionando && 'pointer-events-none opacity-40')}>
              <FiltrosConversas
                filtro={filtroLista}
                onFiltro={setFiltroLista}
                totais={totaisDosFiltros}
                listas={listas}
                onSalvarLista={salvarLista}
                onExcluirLista={excluirLista}
                conversas={conversasVisiveis.map((c) => ({ id: c.id, nome: getChatDisplayName(c) }))}
              />
              </div>
            )}
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto">
            {showUsers ? (
              /* ── User picker ── */
              <>
                <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => {
                      setGroupMembers([]);
                      setNewGroupModalStep(1);
                      setNewGroupName('');
                      setNewGroupDescription('');
                      setNewGroupPhotoFile(null);
                      setNewGroupPhotoPreview((prev) => {
                        if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
                        return null;
                      });
                      setNewGroupMemberSearch('');
                      setShowNewGroupModal(true);
                    }}
                    className="w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full bg-green-500 text-white flex items-center justify-center shrink-0">
                      <Users size={18} />
                    </div>
                    <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">Novo grupo</span>
                  </button>
                </div>

                {usersLoading ? (
                  <div className="flex flex-col items-center justify-center h-40 text-gray-500 dark:text-gray-400 text-sm">
                    <Loader2 size={28} className="mb-2 animate-spin opacity-60" />
                    Carregando pessoas...
                  </div>
                ) : usersByLetter.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-40 text-gray-500 dark:text-gray-400 text-sm">
                    <Users size={32} className="mb-2 opacity-40" />
                    Nenhum usuário encontrado
                  </div>
                ) : (
                  usersByLetter.map(([letter, groupUsers]) => (
                    <div key={letter}>
                      <div className="px-4 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                        {letter}
                      </div>
                      {groupUsers.map((u) => (
                        <button
                          key={u.id}
                          onClick={() => openChatMutation.mutate(u.id)}
                          disabled={openChatMutation.isPending}
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left"
                        >
                          <Avatar user={u} size="list" online={estaOnline(u)} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{u.name}</p>
                            {u.employee && (
                              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{u.employee.department}</p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </>
            ) : verLigacoes ? (
              <ListaLigacoes
                userId={currentUser?.id ?? ''}
                busca={buscaLigacoes}
                formatarData={formatListTime}
                onAbrir={setSelectedChatId}
                resolver={(chatId) => {
                  const chat = chats.find((c) => c.id === chatId);
                  if (!chat) return null;
                  const outro = getOtherUser(chat);
                  return {
                    nome: getChatDisplayName(chat),
                    avatar: outro ? (
                      <Avatar user={outro} size="list" />
                    ) : (
                      <GroupChatAvatar avatarUrl={chat.groupAvatarUrl} size="list" />
                    ),
                    ligar: outro
                      ? (video) => {
                          setSelectedChatId(chat.id);
                          void nativeCall.startOutgoing(chat.id, outro.id, outro.name || 'Contato', video);
                        }
                      : undefined,
                  };
                }}
              />
            ) : (
              /* ── Chat list ── */
              <>
                {verArquivadas ? (
                  <p className="border-y border-gray-100 px-6 py-3 text-center text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                    Estas conversas continuam arquivadas quando chegam mensagens novas.
                  </p>
                ) : filtroLista === 'tudo' && !searchTerm.trim() ? (
                  <button
                    type="button"
                    disabled={selecionando}
                    onClick={() => setVerArquivadas(true)}
                    className="flex w-full items-center gap-3 border-l-4 border-l-transparent pl-3 text-left text-gray-500 hover:bg-gray-50 disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <span className="flex w-12 justify-center">
                      <Archive size={19} />
                    </span>
                    <span className="flex flex-1 items-center justify-between gap-2 border-b border-gray-200 py-3 pr-3 dark:border-gray-800">
                      <span className="text-sm font-semibold">Arquivadas</span>
                      {guardadas.length > 0 && <span className="text-xs">{guardadas.length}</span>}
                    </span>
                  </button>
                ) : null}
                {chatsListLoading ? (
                  <ConversasListSkeleton />
                ) : chatsError ? (
                  <div className="flex flex-col items-center justify-center h-40 px-4 text-center text-sm text-gray-500 dark:text-gray-400">
                    <p>Não foi possível carregar as conversas.</p>
                    <button
                      type="button"
                      onClick={() => void refetchChats()}
                      className="mt-2 text-blue-600 dark:text-blue-400 hover:underline text-xs"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : filteredChats.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-40 text-gray-500 dark:text-gray-400 text-sm px-4 text-center">
                    {verArquivadas ? (
                      <Archive size={32} className="mb-2 opacity-40" />
                    ) : (
                      <MessageSquare size={32} className="mb-2 opacity-40" />
                    )}
                    <p>
                      {verArquivadas
                        ? 'Nenhuma conversa arquivada.'
                        : filtroLista === 'naoLidas'
                        ? 'Nenhuma conversa não lida.'
                        : filtroLista === 'favoritas'
                          ? 'Nenhuma conversa favorita'
                          : filtroLista === 'grupos'
                            ? 'Nenhum grupo.'
                            : filtroLista.startsWith('lista:')
                              ? 'Nenhuma conversa nesta lista.'
                              : 'Nenhuma conversa ainda.'}
                    </p>
                    {verArquivadas && (
                      <p className="mt-1 text-xs opacity-80">Clique com o botão direito numa conversa para arquivar.</p>
                    )}
                    {filtroLista === 'tudo' && !verArquivadas && (
                      <button
                      onClick={() => setShowUsers(true)}
                      className="mt-2 text-blue-600 dark:text-blue-400 hover:underline text-xs"
                    >
                      Iniciar uma conversa
                    </button>
                    )}
                  </div>
                ) : (
                  filteredChats.map(chat => {
                    const lastMsg = getLastMessage(chat);
                    const unread = getUnreadCount(chat);
                    const isSelected = chat.id === selectedChatId;
                    /** Tem novas ou foi marcada como não lida: hora vermelha e bolinha embaixo dela. */
                    const pendente = unread > 0 || marcadasNaoLidas.includes(chat.id);
                    const other = getOtherUser(chat);
                    const isChatInCall =
                      nativeCall.activeChatId === chat.id &&
                      (nativeCall.phase === 'calling' ||
                        nativeCall.phase === 'connected' ||
                        nativeCall.phase === 'ringing');

                    const fixada = fixadas.includes(chat.id);

                    return (
                      <div
                        key={chat.id}
                        className="group/conversa relative"
                        onContextMenu={(e) => {
                          e.preventDefault();
                          abrirMenuConversa(chat.id, e.clientX, e.clientY);
                        }}
                      >
                      <button
                        onClick={() => (selecionando ? marcar(chat.id) : setSelectedChatId(chat.id))}
                        aria-pressed={selecionando ? marcadas.includes(chat.id) : undefined}
                        className={clsx(
                          'w-full flex items-center gap-3 border-l-4 pl-3 transition-colors text-left outline-none',
                          isSelected
                            ? 'border-l-red-600 bg-red-50 dark:bg-red-900/20'
                            : 'border-l-transparent hover:bg-gray-50 dark:hover:bg-gray-800'
                        )}
                      >
                        {selecionando && (
                          <span
                            className={clsx(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
                              marcadas.includes(chat.id)
                                ? 'border-red-600 bg-red-600 text-white'
                                : 'border-gray-300 dark:border-gray-600',
                            )}
                            aria-hidden
                          >
                            {marcadas.includes(chat.id) && <Check size={12} strokeWidth={4} />}
                          </span>
                        )}
                        <div className="relative">
                          {chat.chatType === 'GROUP' ? (
                            <GroupChatAvatar avatarUrl={chat.groupAvatarUrl} size="list" />
                          ) : (
                            other && <Avatar user={other} size="list" online={estaOnline(other)} />
                          )}
                        </div>
                        {/* A linha começa no texto, como no app. */}
                        <div className="flex-1 min-w-0 flex flex-col gap-0.5 border-b border-gray-200 py-4 pr-3 dark:border-gray-800">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-2">
                              <p className={clsx('text-sm truncate', unread > 0 ? 'font-semibold text-gray-900 dark:text-gray-100' : 'font-medium text-gray-900 dark:text-gray-100')}>
                                {getChatDisplayName(chat)}
                              </p>
                            </div>
                            <span className={clsx('ml-1 flex-shrink-0 text-xs leading-5', pendente ? 'font-semibold text-red-600 dark:text-red-400' : 'text-gray-400')}>
                              {chat.lastMessageAt ? formatListTime(chat.lastMessageAt) : ''}
                            </span>
                          </div>
                          {isChatInCall ? (
                            <p className="flex h-5 items-center gap-1.5 text-xs">
                              {nativeCall.callIsVideo ? (
                                <Video size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                              ) : (
                                <PhoneOutgoing size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                              )}
                              <span className="truncate font-medium text-emerald-600 dark:text-emerald-400">
                                {nativeCall.phase === 'connected' ? (
                                  'Em chamada'
                                ) : (
                                  <>
                                    {nativeCall.callIsVideo ? 'Videochamada' : 'Ligação de voz'}
                                    <Pontinhos />
                                  </>
                                )}
                              </span>
                            </p>
                          ) : (
                          // Altura fixa da bolinha: aparecer o contador não muda o tamanho da linha.
                          <div className="flex h-5 items-center gap-1">
                            {lastMsg && lastMsg.senderId === currentUser?.id && (
                              <CheckCheck size={14} strokeWidth={2.4} className={clsx('flex-shrink-0', lastMsg.isRead ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500 dark:text-gray-300')} />
                            )}
                            {escrevendo[chat.id] && Object.keys(escrevendo[chat.id]).length > 0 ? (
                              <p className="truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                {textoDeEscrevendo(escrevendo[chat.id], nomeDoParticipante(chat), chat.chatType !== 'DIRECT')}
                              </p>
                            ) : (
                              <p className={clsx('text-xs truncate', unread > 0 ? 'font-medium text-gray-900 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400')}>
                                {/* Em grupo, diz quem mandou. */}
                                {lastMsg && chat.chatType !== 'DIRECT' && !lastMsg.isSystem && !lastMsg.deletedAt &&
                                  `${lastMsg.senderId === currentUser?.id ? 'Você' : (lastMsg.sender?.name?.trim().split(' ')[0] ?? 'Alguém')}: `}
                                {/* Sem mensagem fica vazio (o setor ali parecia algo que a pessoa escreveu). */}
                                {lastMsg
                                  ? previewComIcone(getMessageSearchPreview(lastMsg))
                                  : chat.chatType === 'GROUP_CALL' ? getChatSubtitle(chat) : ' '}
                              </p>
                            )}
                            {chat.mute && <BellOff size={13} className="flex-shrink-0 text-gray-400" aria-label="Silenciada" />}
                            {/* Fixada e o contador ficam à direita, embaixo da hora (a seta do menu ocupa o lugar ao passar o mouse). */}
                            {(fixada || pendente) && (
                              <span className="ml-auto flex flex-shrink-0 items-center gap-1.5 group-hover/conversa:invisible">
                                {fixada && (
                                  <Pin size={14} className="fill-gray-400 text-gray-400" aria-label="Conversa fixada" />
                                )}
                                {pendente && (
                                  <span
                                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-none text-white"
                                    aria-label={unread > 0 ? `${unread} não lidas` : 'Marcada como não lida'}
                                  >
                                    {unread > 0 ? (unread > 99 ? '99+' : unread) : ''}
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="Opções da conversa"
                        hidden={selecionando}
                        onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          abrirMenuConversa(chat.id, r.left, r.bottom + 4);
                        }}
                        className="absolute bottom-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-gray-500 opacity-0 hover:bg-gray-200 focus-visible:opacity-100 group-hover/conversa:opacity-100 dark:text-gray-300 dark:hover:bg-gray-700"
                      >
                        <ChevronDown size={16} />
                      </button>
                      </div>
                    );
                  })
                )}
                {!verArquivadas && !selecionando && (
                  <ResultadosDaBusca
                    termo={searchTerm}
                    nomeDaConversa={(id) => {
                      const chat = chats.find((c) => c.id === id);
                      return chat ? getChatDisplayName(chat) : 'Chamada em grupo';
                    }}
                    onAbrir={setSelectedChatId}
                  />
                )}
              </>
            )}
          </div>
          {selecionando && (
            <div className="flex items-center justify-between gap-3 border-t border-gray-200 px-4 py-3 dark:border-gray-800">
              <button
                type="button"
                disabled={!marcadas.length}
                onClick={() => {
                  (verArquivadas ? desarquivar : arquivar)(marcadas);
                  concluirSelecao();
                }}
                className="h-10 rounded-full border border-gray-200 px-5 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800"
              >
                {verArquivadas ? 'Desarquivar' : 'Arquivar'}
              </button>
              <div className="relative">
                <button
                  type="button"
                  disabled={!marcadas.length}
                  onClick={() => setMaisDaSelecao((v) => !v)}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 text-gray-900 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800"
                  title="Mais ações"
                  aria-label="Mais ações"
                  aria-expanded={maisDaSelecao}
                >
                  <MoreHorizontal size={20} />
                </button>
                {maisDaSelecao && marcadas.length > 0 && (
                  <>
                    <div className="fixed inset-0 z-[60]" onClick={() => setMaisDaSelecao(false)} />
                    <div
                      role="menu"
                      className="absolute bottom-[calc(100%+6px)] right-0 z-[61] w-52 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-600 dark:bg-gray-800"
                    >
                      {(
                        [
                          ['Marcar como lidas', CheckCheck, () => void marcarComoLidas(marcadas)],
                          [
                            'Favoritar',
                            Star,
                            () => {
                              const novas = [...new Set([...favoritas, ...marcadas])];
                              setFavoritas(novas);
                              try {
                                if (chaveFavoritas) localStorage.setItem(chaveFavoritas, JSON.stringify(novas));
                              } catch {
                                // Sem armazenamento disponível, vale só até recarregar.
                              }
                            },
                          ],
                        ] as const
                      ).map(([rotulo, Icone, acao]) => (
                        <button
                          key={rotulo}
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                          onClick={() => {
                            acao();
                            concluirSelecao();
                          }}
                        >
                          <Icone size={16} className="shrink-0 text-slate-400" aria-hidden />
                          <span>{rotulo}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {showLeftPanel && showRightPanel && !isMobileView && (
        <div
          role="separator"
          aria-orientation="vertical"
          onMouseDown={handleResizeStart}
          className="group relative z-10 w-px flex-shrink-0 cursor-col-resize bg-gray-200 dark:bg-gray-800"
          title="Arrastar para redimensionar"
        >
          {/* mesma divisória da Central de Atendimentos: área de captura maior que a linha */}
          <div className="absolute inset-y-0 -left-1.5 w-3" />
          <div
            className={clsx(
              'pointer-events-none absolute inset-y-0 -left-px w-[3px] bg-gray-300 dark:bg-gray-600 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-100',
              isResizing ? 'opacity-100' : 'opacity-0'
            )}
          />
        </div>
      )}

      {/* ── Right Panel ────────────────────────────────────────── */}
      {showRightPanel && (
        <div
          ref={painelConversaRef}
          className={clsx(
            'relative flex min-w-0 flex-1 flex-col overflow-hidden',
            // Sem conversa aberta o fundo é liso; o papel de parede é só da conversa.
            selectedChatId ? 'app-theme-bg' : 'bg-gray-100 dark:bg-[#0c111d]',
          )}
          {...atributosTema}
          onDragOver={attachedFiles.length > 0 ? handleComposerDragOver : undefined}
          onDragLeave={attachedFiles.length > 0 ? handleComposerDragLeave : undefined}
          onDrop={attachedFiles.length > 0 ? handleComposerDrop : undefined}
        >
          {selectedChatId && attachedFiles.length > 0 && (
            <AnexosPreview
              files={attachedFiles}
              index={composeImageIndex}
              onIndex={setComposeImageIndex}
              caption={messageInput}
              onCaption={setMessageInput}
              onSend={() => {
                handleSend();
              }}
              onAdd={() => fileInputRef.current?.click()}
              onRemove={(i) => {
                removeFile(i);
                setComposeImageIndex((v) => Math.max(0, v >= i ? v - 1 : v));
              }}
              onDiscard={() => {
                setAttachedFiles([]);
                setComposeImageIndex(0);
              }}
              onPaste={handleComposerPaste}
              sending={false}
            />
          )}
          {!selectedChatId ? (
            /* Empty state */
            <div className="flex flex-1 select-none flex-col items-center justify-center px-6">
              <CadastroListEmpty
                icon={MessageSquare}
                title="Nenhuma conversa selecionada"
                hint="Escolha uma conversa na lista ou clique em + para começar uma nova."
              />
            </div>
          ) : (
            // Com um painel aberto o chat encolhe. O espaço fica neste div porque os
            // painéis se posicionam por ele (.app-theme-bg > * é relative).
            <div
              className={clsx(
                'flex min-h-0 flex-1 flex-col overflow-hidden',
                painelLateralAberto && 'lg:pr-[420px] xl:pr-[500px] 2xl:pr-[600px]'
              )}
            >
              {/* Chat Header */}
              {(() => {
                const other = activeChat ? getOtherUser(activeChat) : null;
                const isGennecyChatOpen = isGennecyDirectChat(activeChat, currentUser?.id);
                return (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-h-[62px] px-4 py-1.5 bg-white dark:bg-gray-900 flex-shrink-0 border-b border-gray-200 dark:border-gray-800">
                    {isMobileView && (
                      <button onClick={() => setSelectedChatId(null)} className="text-gray-800 dark:text-gray-200 mr-1">
                        <ChevronLeft size={20} />
                      </button>
                    )}
                    {activeChat ? (
                      <>
                        {activeChat.chatType === 'GROUP' ? (
                          <button
                            type="button"
                            onClick={() => setShowGroupDetails(true)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-lg px-1 outline-none transition-colors focus-visible:bg-gray-100 dark:focus-visible:bg-gray-800"
                            title="Abrir dados do grupo"
                          >
                            <GroupChatAvatar avatarUrl={activeChat.groupAvatarUrl} />
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-900 dark:text-gray-100 text-sm">{getChatDisplayName(activeChat)}</p>
                              <p
                                className={clsx(
                                  'truncate text-xs',
                                  escrevendoNaAberta ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-gray-400',
                                )}
                              >
                                {escrevendoNaAberta ?? getChatSubtitle(activeChat)}
                              </p>
                            </div>
                          </button>
                        ) : activeChat.chatType === 'GROUP_CALL' ? (
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            {activeChat.parentGroupChatId ? (
                              <button
                                type="button"
                                onClick={() => setSelectedChatId(activeChat.parentGroupChatId!)}
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                                title="Voltar ao grupo"
                                aria-label="Voltar ao grupo"
                              >
                                <ChevronLeft size={20} />
                              </button>
                            ) : null}
                            <div className="min-w-0 flex-1 text-left">
                              <p className="font-semibold text-gray-900 dark:text-gray-100 text-sm">
                                {getChatDisplayName(activeChat)}
                              </p>
                              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                {getChatSubtitle(activeChat)}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => other && setContactDetailsUser(other)}
                            disabled={!other}
                            className="flex flex-1 min-w-0 items-center gap-3 rounded-lg px-1 text-left outline-none focus-visible:bg-gray-100 disabled:cursor-default disabled:opacity-60 dark:focus-visible:bg-gray-800"
                            title={other ? 'Ver dados do usuário' : undefined}
                          >
                            {other && <Avatar user={other} online={estaOnline(other)} />}
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-gray-900 dark:text-gray-100 text-sm">
                                {getChatDisplayName(activeChat)}
                              </p>
                              <p
                                className={clsx(
                                  'truncate text-xs',
                                  escrevendoNaAberta ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-gray-400',
                                )}
                              >
                                {escrevendoNaAberta ?? getChatSubtitle(activeChat)}
                              </p>
                            </div>
                          </button>
                        )}
                        {(activeChat.chatType === 'GROUP' || activeChat.chatType === 'GROUP_CALL') &&
                          showGroupCallRejoinBanner &&
                          activeNativeGroupCall?.callId && (
                            <div
                              className="flex min-w-0 shrink-0 items-center gap-1.5"
                              role="status"
                              aria-live="polite"
                            >
                              <span
                                className="inline-flex max-w-[9rem] items-center gap-1 truncate rounded-lg border border-amber-200/80 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100 sm:max-w-none"
                                title={
                                  activeNativeGroupCall.video
                                    ? 'Há uma videochamada em andamento neste grupo.'
                                    : 'Há uma ligação de voz em andamento neste grupo.'
                                }
                              >
                                {activeNativeGroupCall.video ? (
                                  <Video size={12} className="shrink-0" aria-hidden />
                                ) : (
                                  <Phone size={12} className="shrink-0" aria-hidden />
                                )}
                                <span className="truncate sm:whitespace-nowrap">
                                  {activeNativeGroupCall.video ? 'Videochamada ativa' : 'Chamada ativa'}
                                </span>
                              </span>
                              <button
                                type="button"
                                className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[10px] font-semibold text-white shadow-sm hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500 sm:px-3 sm:text-xs"
                                onClick={() => {
                                  const gid =
                                    activeChat.chatType === 'GROUP_CALL' && activeChat.parentGroupChatId
                                      ? activeChat.parentGroupChatId
                                      : selectedChatId;
                                  if (!gid || !activeNativeGroupCall.callId) return;
                                  void nativeCall.rejoinActiveGroupCall(
                                    activeNativeGroupCall.callId,
                                    gid,
                                    activeNativeGroupCall.video ?? true
                                  );
                                }}
                              >
                                Entrar
                              </button>
                            </div>
                          )}
                        <div ref={chatHeaderMenuRef} className="relative ml-auto flex shrink-0 items-center gap-1.5">
                          {!isGennecyChatOpen && (
                            <>
                              <button
                                type="button"
                                title={
                                  activeChat?.chatType === 'GROUP' || activeChat?.chatType === 'GROUP_CALL'
                                    ? 'Videochamada com todo o grupo'
                                    : 'Videochamada no sistema'
                                }
                                aria-label="Iniciar videochamada"
                                onClick={() => {
                                  if (!activeChat?.id) return;
                                  if (activeChat.chatType === 'GROUP' || activeChat.chatType === 'GROUP_CALL') {
                                    inviteGroupConference('video');
                                    return;
                                  }
                                  if (!other) {
                                    toast.error('Abra uma conversa direta para ligar.');
                                    return;
                                  }
                                  void nativeCall.startOutgoing(activeChat.id, other.id, other.name || 'Contato', true);
                                }}
                                className="h-10 w-10 inline-flex flex-shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                              >
                                <Video size={20} />
                              </button>
                              <button
                                type="button"
                                title={
                                  activeChat?.chatType === 'GROUP' || activeChat?.chatType === 'GROUP_CALL'
                                    ? 'Ligação de voz com todo o grupo'
                                    : 'Ligação de voz no sistema'
                                }
                                aria-label="Iniciar ligação de voz"
                                onClick={() => {
                                  if (!activeChat?.id) return;
                                  if (activeChat.chatType === 'GROUP' || activeChat.chatType === 'GROUP_CALL') {
                                    inviteGroupConference('audio');
                                    return;
                                  }
                                  if (!other) {
                                    toast.error('Abra uma conversa direta para ligar.');
                                    return;
                                  }
                                  void nativeCall.startOutgoing(activeChat.id, other.id, other.name || 'Contato', false);
                                }}
                                className="h-10 w-10 inline-flex flex-shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                              >
                                <Phone size={20} />
                              </button>
                            </>
                          )}
                          {topicsEnabled && !isMobileView && (
                            <button
                              type="button"
                              title={showTopics ? 'Fechar tópicos' : 'Abrir tópicos'}
                              aria-label={showTopics ? 'Fechar tópicos' : 'Abrir tópicos'}
                              aria-pressed={showTopics}
                              onClick={() => {
                                // Ao fechar, volta para a conversa geral.
                                if (showTopics) setSelectedTopicId(null);
                                setShowTopics(!showTopics);
                              }}
                              className={clsx(
                                'h-10 w-10 inline-flex flex-shrink-0 items-center justify-center rounded-lg transition-colors',
                                showTopics
                                  ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300'
                                  : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
                              )}
                            >
                              <Hash size={20} />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Pesquisar mensagens"
                            onClick={() => setShowMsgSearch(v => !v)}
                            className={clsx(
                              'h-10 w-10 inline-flex items-center justify-center rounded-lg transition-colors flex-shrink-0',
                              showMsgSearch
                                ? 'bg-red-600 text-white'
                                : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
                            )}
                          >
                            <Search size={20} />
                          </button>
                          <button
                            type="button"
                            title="Menu da conversa"
                            aria-expanded={chatHeaderMenuOpen}
                            aria-haspopup="menu"
                            onClick={() => setChatHeaderMenuOpen((v) => !v)}
                            className="h-10 w-10 inline-flex items-center justify-center rounded-lg outline-none focus-visible:bg-gray-100 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                          >
                            <MoreVertical size={20} />
                          </button>
                          {chatHeaderMenuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 top-[calc(100%+4px)] z-[70] flex min-w-[260px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-600 dark:bg-gray-800"
                            >
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                  onClick={() => {
                                    setChatHeaderMenuOpen(false);
                                    alternarFavorita(activeChat.id);
                                  }}
                                >
                                  <Star
                                    size={16}
                                    strokeWidth={2}
                                    className={clsx(
                                      'shrink-0 transition-colors group-hover:text-amber-400',
                                      favoritas.includes(activeChat.id) ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                                    )}
                                    aria-hidden
                                  />
                                  <span>
                                    {favoritas.includes(activeChat.id) ? 'Remover das favoritas' : 'Adicionar às favoritas'}
                                  </span>
                                </button>
                                {activeChat.chatType !== 'GROUP_CALL' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="group flex w-full items-center gap-3 border-t border-gray-100 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                    onClick={() => {
                                      setChatHeaderMenuOpen(false);
                                      if (!silenciada) setSilenciando(activeChat.id);
                                      else
                                        void recursosApi
                                          .silenciar(activeChat.id, false)
                                          .then(() => queryClient.invalidateQueries({ queryKey: ['directChats'] }));
                                    }}
                                  >
                                    {silenciada ? <Bell size={16} className="shrink-0 text-slate-400" /> : <BellOff size={16} className="shrink-0 text-slate-400" />}
                                    <span>{silenciada ? 'Reativar avisos' : 'Silenciar conversa'}</span>
                                  </button>
                                )}
                                {activeChat.chatType === 'GROUP' && souAdmin && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="group flex w-full items-center gap-3 border-t border-gray-100 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                    onClick={() => {
                                      setChatHeaderMenuOpen(false);
                                      void api
                                        .patch(`/chats/direct/groups/${activeChat.id}`, { onlyAdminsSend: !activeChat.onlyAdminsSend })
                                        .then(() => queryClient.invalidateQueries({ queryKey: ['directChat', activeChat.id] }))
                                        .catch(() => toast.error('Não foi possível mudar o grupo'));
                                    }}
                                  >
                                    <IconeAvisos size={16} className="shrink-0 text-slate-400" />
                                    <span>{activeChat.onlyAdminsSend ? 'Todos podem enviar' : 'Só administradores enviam'}</span>
                                  </button>
                                )}
                                <div className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700" aria-hidden role="presentation" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                  onClick={() => {
                                    setChatHeaderMenuOpen(false);
                                    setTemaAberto('conversa');
                                  }}
                                >
                                  <Palette
                                    size={16}
                                    strokeWidth={2}
                                    className="shrink-0 text-slate-400 transition-colors group-hover:text-red-400"
                                    aria-hidden
                                  />
                                  <span>Tema da conversa</span>
                                </button>
                                <div className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700" aria-hidden role="presentation" />
                                {activeChat.chatType === 'GROUP' && isCurrentUserGroupMember && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                      onClick={() => {
                                        setChatHeaderMenuOpen(false);
                                        setShowGroupDetails(true);
                                        setAddMemberPickSearch('');
                                        setAddMemberPickSelection([]);
                                        setShowAddGroupMembers(true);
                                      }}
                                    >
                                      <UserPlus
                                        size={16}
                                        strokeWidth={2}
                                        className="shrink-0 text-slate-400 transition-colors group-hover:text-emerald-400"
                                        aria-hidden
                                      />
                                      <span>Adicionar membro</span>
                                    </button>
                                    <div
                                      className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700"
                                      aria-hidden
                                      role="presentation"
                                    />
                                  </>
                                )}
                                {activeChat.chatType === 'GROUP' && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                      onClick={() => {
                                        setChatHeaderMenuOpen(false);
                                        setShowGroupDetails(true);
                                      }}
                                    >
                                      <Info
                                        size={16}
                                        strokeWidth={2}
                                        className="shrink-0 text-slate-400 transition-colors group-hover:text-sky-400"
                                        aria-hidden
                                      />
                                      <span>Dados do grupo</span>
                                    </button>
                                    <div
                                      className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700"
                                      aria-hidden
                                      role="presentation"
                                    />
                                  </>
                                )}
                                {activeChat.chatType === 'DIRECT' && other && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                      onClick={() => {
                                        setChatHeaderMenuOpen(false);
                                        setContactDetailsUser(other);
                                      }}
                                    >
                                      <Info
                                        size={16}
                                        strokeWidth={2}
                                        className="shrink-0 text-slate-400 transition-colors group-hover:text-sky-400"
                                        aria-hidden
                                      />
                                      <span>Dados do usuário</span>
                                    </button>
                                    <div
                                      className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700"
                                      aria-hidden
                                      role="presentation"
                                    />
                                  </>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                  onClick={() => {
                                    setChatHeaderMenuOpen(false);
                                    setShowMsgSearch(true);
                                    setMsgSearchQuery('');
                                  }}
                                >
                                  <Search
                                    size={16}
                                    strokeWidth={2}
                                    className="shrink-0 text-slate-400 transition-colors group-hover:text-violet-400"
                                    aria-hidden
                                  />
                                  <span>Pesquisar</span>
                                </button>
                              </div>

                              <div
                                className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700"
                                aria-hidden
                                role="separator"
                              />
                              <button
                                type="button"
                                role="menuitem"
                                className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                onClick={() => {
                                  setChatHeaderMenuOpen(false);
                                  setShowMsgSearch(false);
                                  setShowGroupDetails(false);
                                  setShowAddGroupMembers(false);
                                  setContactDetailsUser(null);
                                  setSelectedChatId(null);
                                }}
                              >
                                <XCircle
                                  size={16}
                                  strokeWidth={2}
                                  className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-300"
                                  aria-hidden
                                />
                                <span>Fechar conversa</span>
                              </button>

                              <div
                                className="mx-4 h-px shrink-0 bg-gray-100 dark:bg-gray-700"
                                aria-hidden
                                role="separator"
                              />
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={clearConversationForMeMutation.isPending}
                                  className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                                  onClick={() => {
                                    setChatHeaderMenuOpen(false);
                                    limparConversa();
                                  }}
                                >
                                  <MinusCircle
                                    size={16}
                                    strokeWidth={2}
                                    className="shrink-0 text-slate-400 transition-colors group-hover:text-zinc-300"
                                    aria-hidden
                                  />
                                  <span>Limpar conversa</span>
                                </button>
                                {activeChat.chatType === 'GROUP' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={leaveGroupMutation.isPending}
                                    className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-red-50 disabled:opacity-50 dark:text-gray-100 dark:hover:bg-red-900/20"
                                    onClick={() => {
                                      setChatHeaderMenuOpen(false);
                                      if (!activeChat?.id) return;
                                      if (!confirm('Sair deste grupo?')) return;
                                      leaveGroupMutation.mutate(activeChat.id);
                                    }}
                                  >
                                    <LogOut
                                      size={16}
                                      strokeWidth={2}
                                      className="shrink-0 text-slate-400 transition-colors group-hover:text-red-500"
                                      aria-hidden
                                    />
                                    <span>Sair do grupo</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="h-10 w-32 bg-gray-100 dark:bg-gray-800 animate-pulse rounded" />
                    )}
                  </div>
                );
              })()}

              <div className="flex min-h-0 flex-1 overflow-hidden">
                {showTopics && topicsEnabled && selectedChatId ? (
                  <ChatTopicsSidebar
                    chatId={selectedChatId}
                    selectedTopicId={selectedTopicId}
                    onSelectTopic={setSelectedTopicId}
                    className={isMobileView ? 'hidden' : undefined}
                  />
                ) : null}

              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              {selectedTopicTitle ? (
                <div className="flex-shrink-0 border-b border-gray-200/80 bg-transparent px-4 py-2 dark:border-gray-800/80">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Tópico
                  </p>
                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {selectedTopicTitle}
                  </p>
                </div>
              ) : null}
              {/* ── Banner mensagem fixada ── */}
              {fixadaAtual && (
                <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 group relative overflow-hidden">
                  {/* Com 2 ou 3 fixadas: trilho fino na borda esquerda, um pedaço por fixada; o forte é a que está aparecendo. */}
                  {mensagensFixadas.length > 1 && (
                    <div className="absolute inset-y-1.5 left-1 flex w-[3px] flex-col gap-0.5" aria-hidden>
                      {mensagensFixadas.map((m) => (
                        <span
                          key={m.id}
                          className={clsx(
                            'flex-1 rounded-full',
                            m.id === fixadaAtual.id ? 'bg-red-600 dark:bg-red-500' : 'bg-red-600/25 dark:bg-red-500/30'
                          )}
                        />
                      ))}
                    </div>
                  )}
                  <span
                    className="ml-2 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-red-50 dark:bg-red-500/15"
                    aria-hidden
                  >
                    <Pin size={15} strokeWidth={2.2} className="text-red-600 dark:text-red-400" />
                  </span>
                  <button
                    type="button"
                    title="Ir para a fixada"
                    onClick={() => {
                      scrollToMessage(fixadaAtual.id);
                      if (mensagensFixadas.length > 1) {
                        setFixadaVista((i) => (Math.min(i, mensagensFixadas.length - 1) - 1 + mensagensFixadas.length) % mensagensFixadas.length);
                      }
                    }}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-sm text-gray-900 dark:text-gray-100 truncate leading-snug">
                      {fixadaAtual.sender?.name?.trim() ? (
                        <span className="font-semibold">{fixadaAtual.sender.name.trim()}: </span>
                      ) : null}
                      {previewComIcone(getMessageSearchPreview(fixadaAtual))}
                    </p>
                  </button>
                  <button
                    type="button"
                    title="Desafixar"
                    onClick={() => {
                      if (!selectedChatId) return;
                      pinMessageMutation.mutate({ chatId: selectedChatId, messageId: fixadaAtual.id, unpin: true });
                    }}
                    className="flex-shrink-0 h-7 w-7 inline-flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-200 opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-label="Desafixar"
                  >
                    <PinOff size={14} />
                  </button>
                </div>
              )}

              {/* Mensagens ou pré-visualização de imagem (abaixo do header) */}
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                className="flex-1 overflow-y-auto px-4 py-4 space-y-1"
                onScroll={(e) => {
                  const c = e.currentTarget;
                  const distancia = c.scrollHeight - c.scrollTop - c.clientHeight;
                  grudadoNoFimRef.current = distancia < 80;
                  setLongeDoFim(distancia > 400);
                  // Voltou para o fim: as novas já foram vistas.
                  if (distancia < 80 && (novasAbaixo.length || mencaoAbaixo)) {
                    setNovasAbaixo([]);
                    setMencaoAbaixo(null);
                  }
                }}
                // Fotos carregam depois e empurram o fim para baixo.
                onLoadCapture={(e) => {
                  const c = e.currentTarget;
                  if (grudadoNoFimRef.current) c.scrollTo({ top: c.scrollHeight, behavior: 'instant' });
                }}
              >
                {chatLoading && !activeChat ? (
                  <div className="flex items-center justify-center h-full">
                    <Loader2 size={28} className="animate-spin text-gray-500 dark:text-gray-400" />
                  </div>
                ) : topicFilteredMessages.length === 0 ? null : (
                  agruparPorDia(mensagensNaTela, mensagensNaTela.map((msg, idx) => {
                    const isOwn = Boolean(
                      currentUser?.id &&
                        (msg.senderId === currentUser.id || msg.sender?.id === currentUser.id)
                    );
                    const isGennecyMsg = !isOwn && isGennecyBotUser(msg.sender);
                    // Só a última pergunta da Gennecy vira botão; as antigas ficam como texto.
                    const opcoesGennecy =
                      isGennecyMsg && idx === mensagensNaTela.length - 1 && !msg.deletedAt
                        ? separarOpcoesGennecy(formatGennecyMessageContent(msg.content))
                        : null;
                    const isGroupChat =
                      activeChat?.chatType === 'GROUP' || activeChat?.chatType === 'GROUP_CALL';
                    const showSenderColumn =
                      !isOwn && (isGroupChat || isGennecyMsg);
                    const prevMsg = mensagensNaTela[idx - 1];
                    const showDate = !prevMsg || new Date(msg.createdAt).toDateString() !== new Date(prevMsg.createdAt).toDateString();
                    const isClusterStart =
                      !prevMsg ||
                      showDate ||
                      // Ligação é balão como os outros; só avisos centralizados quebram o grupo.
                      (messageIsSystemLike(prevMsg) && !parseCallContent(prevMsg.content)) ||
                      prevMsg.senderId !== msg.senderId;
                    const hasAttachments = msg.attachments.length > 0;
                    const hasVisibleText = !msg.extra && !!textoVisivel(msg.content);
                    const hasImageAttachment = msg.attachments.some(
                      (att) => isImageMime(att.mimeType) && !!resolveApiMediaUrl(att.fileUrl ?? null)
                    );
                    // Qualquer arquivo que não seja foto nem áudio usa o mesmo cartão.
                    const hasFileAttachment = msg.attachments.some(
                      (att) =>
                        !isImageMime(att.mimeType) &&
                        !isAudioMime(att.mimeType) &&
                        !!resolveApiMediaUrl(att.fileUrl ?? null)
                    );
                    const shouldOverlayMeta = !msg.deletedAt && hasAttachments && !hasVisibleText;
                    const useTightMediaPadding =
                      hasImageAttachment || hasFileAttachment || shouldOverlayMeta;
                    // Mesmo desenho da Central: foto de ponta a ponta, áudio com a hora dentro do player.
                    const isImageBubble =
                      !msg.deletedAt &&
                      hasAttachments &&
                      msg.attachments.every(
                        (att) => isImageMime(att.mimeType) && !!resolveApiMediaUrl(att.fileUrl ?? null)
                      );
                    const isImageOnly = isImageBubble && !hasVisibleText;
                    const fotos = msg.attachments.flatMap((att) => {
                      const src = isImageMime(att.mimeType) ? resolveApiMediaUrl(att.fileUrl ?? null) : null;
                      return src ? [{ src, name: normalizeAttachmentName(att.fileName) }] : [];
                    });
                    // Várias fotos viram uma grade só.
                    const emGrade = fotos.length > 1;
                    // Contato, evento e localização vão num balão de borda fina.
                    const extraFino = !msg.deletedAt && !!msg.extra && msg.extra.type !== 'poll';
                    // No contato e na localização a hora fica dentro do bloco.
                    const horaNoCartao =
                      !msg.deletedAt &&
                      (msg.extra?.type === 'contact' ||
                        msg.extra?.type === 'location' ||
                        msg.extra?.type === 'poll' ||
                        msg.extra?.type === 'event' ||
                        msg.extra?.type === 'orcamento' ||
                        msg.extra?.type === 'ficha');
                    const isAudioOnly =
                      shouldOverlayMeta &&
                      msg.attachments.every(
                        (att) => isAudioMime(att.mimeType) && !!resolveApiMediaUrl(att.fileUrl ?? null)
                      );
                    const isFileOnly =
                      shouldOverlayMeta &&
                      msg.attachments.length === 1 &&
                      hasFileAttachment;
                    const metaClass = isOwn ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400';
                    const metaItems = (
                      <>
                        {idsFixadas.has(msg.id) && !msg.deletedAt && (
                          <Pin
                            size={11}
                            className={clsx('flex-shrink-0 rotate-45', isOwn ? ownChatPinClass : 'text-blue-400 dark:text-blue-300')}
                            aria-label="Fixada"
                          />
                        )}
                        {isMessageFavorited(msg) && !msg.deletedAt && (
                          <Star
                            size={12}
                            className={clsx('flex-shrink-0', isOwn ? ownChatStarClass : 'text-amber-500 fill-amber-500 dark:text-amber-400')}
                            aria-label="Favoritada"
                          />
                        )}
                        {msg.editedAt && !msg.deletedAt && <span>(editada)</span>}
                        <span>{formatMessageTime(msg.createdAt)}</span>
                        {msg.id.startsWith(PENDENTE) && <Clock size={12} className="flex-shrink-0" aria-label="Enviando" />}
                        {isOwn && !msg.deletedAt && !msg.id.startsWith(PENDENTE) && (
                          <CheckCheck
                            size={14}
                            strokeWidth={2.4}
                            className={
                              // Sobre a foto os tiques ficam brancos, como a hora.
                              isImageOnly
                                ? msg.isRead ? 'text-sky-300' : 'text-white'
                                : msg.isRead ? ownChatReadCheckClass : ownChatUnreadCheckClass
                            }
                          />
                        )}
                      </>
                    );

                    // Texto e nome ficam à mesma distância do topo e da esquerda (uns 10px aos olhos),
                    // em qualquer tipo de balão. O topo tem menos padding porque a linha já dá folga.
                    const mostraNome =
                      showSenderColumn && isClusterStart && (isGennecyMsg || isGroupChat);
                    const nomeClass = clsx(
                      'mb-1 block w-full text-left text-[13px] font-semibold leading-[18px] underline-offset-2 hover:underline',
                      isImageBubble || extraFino
                        ? 'px-1.5 pt-0.5'
                        : isFileOnly
                          ? 'px-2.5 pt-1.5'
                          : useTightMediaPadding && !isAudioOnly && '-mt-0.5 px-0.5'
                    );

                    return (
                      <React.Fragment key={msg.id}>
                        {/* A data fica presa no topo até a do dia seguinte empurrar. */}
                        {showDate && (
                          <div className="pointer-events-none sticky top-0 z-20 my-3 flex justify-center">
                            <span className="rounded-md bg-white px-2.5 py-1 text-xs text-gray-600 shadow-sm dark:bg-gray-800 dark:text-gray-300">
                              {new Date(msg.createdAt).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
                            </span>
                          </div>
                        )}
                        {parseCallContent(msg.content) ? (
                          (() => {
                            const call = parseCallContent(msg.content)!;
                            return (
                              <div
                                ref={(el) => {
                                  if (el) msgRefs.current.set(msg.id, el);
                                  else msgRefs.current.delete(msg.id);
                                }}
                                className={clsx(
                                  'flex msg-item',
                                  isOwn ? 'justify-end' : 'justify-start',
                                  isClusterStart && !showDate && idx > 0 && '!mt-3'
                                )}
                              >
                                {showSenderColumn && <span className="mr-2 block w-8 shrink-0" aria-hidden />}
                                <div
                                  className={clsx(
                                    'max-w-[75%] overflow-hidden rounded-xl shadow-sm',
                                    isOwn
                                      ? clsx(ownChatBubbleClass, isClusterStart && 'rounded-tr-[4px]')
                                      : clsx(incomingChatBubbleClass, isClusterStart && 'rounded-tl-[4px]')
                                  )}
                                >
                                  <ChatCallCard
                                    call={call}
                                    isOwn={isOwn}
                                    meta={metaItems}
                                    semResposta={
                                      // Ligações antigas que ficaram sem registro de encerramento.
                                      call.started &&
                                      call.mode !== 'group' &&
                                      Date.now() - new Date(msg.createdAt).getTime() > 60_000
                                    }
                                    agora={
                                      call.started && nativeCall.phase !== 'idle' && call.callId === nativeCall.activeCallId
                                        ? nativeCall.phase === 'connected'
                                          ? `Em chamada · ${String(Math.floor(nativeCall.callDurationSec / 60)).padStart(2, '0')}:${String(nativeCall.callDurationSec % 60).padStart(2, '0')}`
                                          : <>Chamando<Pontinhos /></>
                                        : undefined
                                    }
                                  />
                                </div>
                              </div>
                            );
                          })()
                        ) : messageIsSystemLike(msg) ? (
                          <div
                            ref={(el) => {
                              if (el) msgRefs.current.set(msg.id, el);
                              else msgRefs.current.delete(msg.id);
                            }}
                            className="flex justify-center px-2 py-1.5"
                          >
                            <AvisoDeSistema texto={formatSystemChatContent(msg.content || '')} criadoEm={msg.createdAt} />
                          </div>
                        ) : (
                        <div
                          ref={el => { if (el) msgRefs.current.set(msg.id, el); else msgRefs.current.delete(msg.id); }}
                          className={clsx(
                            'group flex msg-item items-start',
                            isOwn ? 'justify-end' : 'justify-start',
                            isClusterStart && !showDate && idx > 0 && '!mt-3'
                          )}
                          onContextMenu={e => {
                            if (msg.deletedAt || msg.id.startsWith(PENDENTE)) return;
                            e.preventDefault();
                            setMessageContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              messageId: msg.id,
                              isFavorited: isMessageFavorited(msg),
                              isPinned: idsFixadas.has(msg.id),
                            });
                          }}
                          onDoubleClick={() => {
                            if (msg.deletedAt || msg.id.startsWith(PENDENTE)) return;
                            setReplyingTo(msg);
                            textareaRef.current?.focus();
                          }}
                        >
                          {showSenderColumn && (
                            <div className="mr-2 mt-1.5 flex w-8 flex-shrink-0 justify-center self-start">
                              {isClusterStart ? (
                                <Avatar user={msg.sender} size="sm" />
                              ) : (
                                <span className="block w-8 shrink-0" aria-hidden />
                              )}
                            </div>
                          )}
                          <div
                            className={clsx(
                              'flex min-w-0 max-w-[75%] flex-col',
                              isOwn ? 'items-end' : 'items-start'
                            )}
                          >
                            <div
                              className={clsx(
                                'flex min-w-0 max-w-full items-end gap-1',
                                isOwn ? 'flex-row-reverse' : 'flex-row'
                              )}
                            >
                              <div
                                className={clsx(
                                  'relative inline-flex w-max min-w-0 max-w-full flex-col items-start overflow-hidden rounded-xl shadow-sm sm:max-w-[min(100%,28rem)]',
                                  extraFino ? 'p-[3px]' : isImageBubble ? 'w-80 p-1' : isFileOnly ? '!w-[20rem] !max-w-full p-0' : hasFileAttachment ? '!w-[21rem] !max-w-full p-2' : useTightMediaPadding && !isAudioOnly ? 'p-2' : 'px-2.5 py-1.5',
                                  msg.deletedAt
                                    ? isOwn
                                      ? ownChatBubbleDeletedClass
                                      : 'bg-white/70 dark:bg-gray-800/75 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
                                    : isOwn
                                      ? clsx(ownChatBubbleClass, isClusterStart && 'rounded-tr-[4px]')
                                      : clsx(incomingChatBubbleClass, isClusterStart && 'rounded-tl-[4px]')
                                )}
                              >
                            {showSenderColumn && isClusterStart && (
                              isGennecyMsg ? (
                                <button
                                  type="button"
                                  onClick={() => setContactDetailsUser(msg.sender)}
                                  className={clsx(nomeClass, 'text-red-600 dark:text-red-400')}
                                  title="Ver dados do usuário"
                                >
                                  Gennecy
                                </button>
                              ) : isGroupChat ? (
                                <button
                                  type="button"
                                  onClick={() => setContactDetailsUser(msg.sender)}
                                  className={clsx(
                                    nomeClass,
                                    getNameColorClass(
                                      String(msg.senderId || msg.sender?.id || msg.sender?.name || 'sender'),
                                    ),
                                  )}
                                  title="Ver dados do usuário"
                                >
                                  {msg.sender?.name || 'Usuário'}
                                </button>
                              ) : null
                            )}
                            {msg.deletedAt ? (
                              <p className="text-sm italic opacity-80">
                                <Ban size={15} className="mr-1.5 inline-block shrink-0 align-[-3px]" aria-hidden />
                                Mensagem apagada
                              </p>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                                    setMessageContextMenu({
                                      x: rect.right - 220,
                                      y: rect.bottom + 6,
                                      messageId: msg.id,
                                      isFavorited: isMessageFavorited(msg),
                                      isPinned: idsFixadas.has(msg.id),
                                    });
                                  }}
                                  className={clsx(
                                    'absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md transition-opacity',
                                    'opacity-0 group-hover:opacity-100 focus:opacity-100',
                                    msg.id.startsWith(PENDENTE) && 'hidden',
                                    // Sem fundo: sobre foto/PDF, branca com sombra (como a hora).
                                      isImageBubble || (extraFino && msg.extra?.type === 'location')
                                        ? 'text-white [filter:drop-shadow(0_1px_3px_rgba(0,0,0,0.8))]'
                                        : isOwn
                                          ? ownChatBubbleMenuBtnClass
                                          : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100'
                                  )}
                                  title="Abrir ações da mensagem"
                                  aria-label="Abrir ações da mensagem"
                                >
                                  <ChevronDown size={14} />
                                </button>
                                {msg.replyTo && (
                                  <button
                                    type="button"
                                    onClick={() => scrollToMessage(msg.replyTo!.id)}
                                    className={clsx(
                                      'relative z-0 mb-1.5 flex min-w-[14rem] items-stretch self-stretch overflow-hidden rounded-lg text-left transition-opacity hover:opacity-90',
                                      // Quase encostado na borda do balão, qualquer que seja o respiro dele.
                                      isImageBubble || extraFino
                                        ? ''
                                        : isFileOnly
                                          ? 'mx-1 mt-1'
                                          : useTightMediaPadding && !isAudioOnly
                                            ? '-mx-1'
                                            : '-mx-1.5',
                                      // Sem nome em cima, a citação sobe até a borda; com nome, fica um respiro.
                                      !isImageBubble && !extraFino && !isFileOnly && !mostraNome
                                        ? '-mt-0.5'
                                        : 'mt-0.5',
                                      isOwn ? ownChatReplyBoxClass : coresDaCitacao(msg.replyTo.sender, currentUser?.id).fundo
                                    )}
                                    title="Ir à mensagem original"
                                  >
                                    <span
                                      className={clsx(
                                        'w-1 shrink-0 self-stretch',
                                        coresDaCitacao(msg.replyTo.sender, currentUser?.id).barra
                                      )}
                                      aria-hidden
                                    />
                                    <span className="min-w-0 flex-1 px-2.5 py-1.5">
                                      <p
                                        className={clsx(
                                          'text-[13px] font-semibold leading-tight',
                                          coresDaCitacao(msg.replyTo.sender, currentUser?.id).nome
                                        )}
                                      >
                                        {msg.replyTo.sender?.name || 'Usuário'}
                                      </p>
                                      <p
                                        className={clsx(
                                          'mt-0.5 line-clamp-2 text-[13px] leading-snug [overflow-wrap:anywhere]',
                                          isOwn ? ownChatMetaTextClass : 'text-gray-600 dark:text-gray-400'
                                        )}
                                      >
                                        {previewComIcone(getReplyQuoteSnippet(msg.replyTo))}
                                      </p>
                                    </span>
                                  </button>
                                )}
                                {/* Attachments */}
                                {emGrade && (
                                  <div
                                    className={clsx(
                                      'grid aspect-square w-[312px] max-w-full grid-cols-2 grid-rows-2 gap-[3px] overflow-hidden rounded-lg',
                                      hasVisibleText && !isImageBubble && 'mb-2'
                                    )}
                                  >
                                    {fotos.slice(0, 4).map((foto, i) => (
                                      <button
                                        key={foto.src}
                                        type="button"
                                        onClick={() => setMessageImageViewer({ ...foto, lista: fotos })}
                                        className={clsx(
                                          'relative block min-h-0 overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-400',
                                          // Duas ficam em pé; com três, só a primeira.
                                          (fotos.length === 2 || (fotos.length === 3 && i === 0)) && 'row-span-2'
                                        )}
                                        title="Abrir imagem"
                                      >
                                        <img src={foto.src} alt={foto.name} className="absolute inset-0 h-full w-full cursor-zoom-in object-cover" />
                                        {i === 3 && fotos.length > 4 && (
                                          <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-2xl font-semibold text-white">
                                            +{fotos.length - 3}
                                          </span>
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {msg.attachments.map(att => {
                                  if (emGrade && isImageMime(att.mimeType) && resolveApiMediaUrl(att.fileUrl ?? null)) return null;
                                  const resolvedFileUrl = resolveApiMediaUrl(att.fileUrl ?? null);
                                  const normalizedFileName = normalizeAttachmentName(att.fileName);
                                  const isImageAttachment = isImageMime(att.mimeType) && !!resolvedFileUrl;
                                  const isAudioAttachment = isAudioMime(att.mimeType) && !!resolvedFileUrl;
                                  const isPdfAttachment = isPdfMime(att.mimeType, normalizedFileName) && !!resolvedFileUrl;
                                  const isFileAttachment =
                                    !isImageMime(att.mimeType) && !isAudioMime(att.mimeType) && !!resolvedFileUrl;
                                  const typeLabel = getAttachmentTypeLabel(normalizedFileName, att.mimeType);
                                  return (
                                    <div key={att.id} className={isImageBubble || isFileOnly ? 'w-full min-w-0' : hasVisibleText ? 'mb-2' : ''}>
                                      {isImageAttachment ? (
                                        <button
                                          type="button"
                                          onClick={() => setMessageImageViewer({ src: resolvedFileUrl!, name: normalizedFileName })}
                                          className={clsx(isImageBubble && 'w-full', 'rounded-lg block max-w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400')}
                                          title="Abrir imagem"
                                        >
                                          <img
                                            src={resolvedFileUrl!}
                                            alt={normalizedFileName}
                                            className={clsx(isImageBubble ? 'block max-h-96 w-full rounded-lg' : 'max-h-64 max-w-full rounded-lg', 'object-cover cursor-zoom-in')}
                                          />
                                        </button>
                                      ) : isAudioAttachment ? (
                                        <AudioMensagem
                                          src={resolvedFileUrl!}
                                          doCliente={!isOwn}
                                          fundoClaro={isOwn}
                                          foto={<Avatar user={msg.sender} size="list" />}
                                          hora={formatMessageTime(msg.createdAt)}
                                          status={msg.isRead ? 'read' : 'delivered'}
                                        />
                                      ) : isFileAttachment ? (
                                        <ChatPdfAttachmentCard
                                          fileName={normalizedFileName}
                                          fileSize={att.fileSize}
                                          typeLabel={typeLabel}
                                          isOwn={isOwn}
                                          preencher={isFileOnly}
                                          acoesFora={hasVisibleText && !isFileOnly}
                                          previaUrl={resolvedFileUrl!}
                                          meta={isFileOnly ? metaItems : undefined}
                                          onOpen={
                                            isPdfAttachment
                                              ? () => setPdfViewer({ url: resolvedFileUrl!, name: normalizedFileName })
                                              : undefined
                                          }
                                          onSave={() => void downloadAttachmentFile(resolvedFileUrl!, normalizedFileName)}
                                        />
                                      ) : (
                                        <div
                                          className={clsx(
                                            'max-w-[min(100%,320px)] overflow-hidden rounded-xl border',
                                            isOwn
                                              ? ownChatAttachmentCardClass
                                              : 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/70'
                                          )}
                                        >
                                          <div className="flex items-center gap-3 p-3">
                                            <div
                                              className={clsx(
                                                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                                                isOwn
                                                  ? ownChatAttachmentIconClass
                                                  : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-300'
                                              )}
                                            >
                                              <FileText size={18} />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                              <p className="truncate text-sm font-semibold">{normalizedFileName}</p>
                                              <p
                                                className={clsx(
                                                  'mt-0.5 text-xs',
                                                  isOwn ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400'
                                                )}
                                              >
                                                {typeLabel}
                                                {att.fileSize ? ` - ${formatFileSize(att.fileSize)}` : ''}
                                              </p>
                                            </div>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {msg.extra && (
                                  <CartaoExtra
                                    extra={msg.extra}
                                    respostas={msg.responses ?? []}
                                    meuId={currentUser?.id}
                                    foto={fotoDoContato(msg.extra)}
                                    onResponder={(values) => responderExtra(msg, values)}
                                    membros={activeChat?.participants?.map((p) => ({ id: p.userId, name: p.user.name }))}
                                    autorId={msg.senderId}
                                    onConversar={(userId) => openChatMutation.mutate(userId)}
                                    isOwn={isOwn}
                                    meta={
                                      horaNoCartao ? (
                                        <span className={clsx('inline-flex items-center gap-1', metaClass)}>{metaItems}</span>
                                      ) : null
                                    }
                                  />
                                )}
                                {hasVisibleText && !msg.deletedAt && <PreviaDeLink texto={msg.content} />}
                                {/* Conteúdo */}
                                {hasVisibleText && (
                                    <p className={clsx('w-full text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]', isImageBubble && 'px-1.5 pb-0.5 pt-1.5')}>
                                      <MentionHighlightedText
                                        onMentionClick={(mencao) => {
                                          const pessoa = pessoaDaMencao(mencao);
                                          if (pessoa) setContactDetailsUser(pessoa);
                                        }}
                                        text={
                                          isGennecyMsg
                                            ? (opcoesGennecy?.texto ?? formatGennecyMessageContent(msg.content))
                                            : msg.content
                                        }
                                        mentionClassName={
                                          isOwn
                                            ? ownChatMentionClass
                                            : 'font-semibold text-red-600 dark:text-red-400'
                                        }
                                        myHandle={currentUser?.name ? mentionHandleFromName(currentUser.name) : undefined}
                                      />
                                      {opcoesGennecy?.opcoes.length ? (
                                        <OpcoesGennecy
                                          opcoes={opcoesGennecy.opcoes}
                                          onEscolher={(valor) => enviarNaHora({ chatId: msg.chatId, content: valor }, null)}
                                        />
                                      ) : null}
                                      <span className={clsx('float-right ml-3 mt-2 inline-flex items-center gap-1 text-[11px] leading-none', metaClass)}>
                                        {metaItems}
                                      </span>
                                    </p>
                                  )}
                                {hasVisibleText && !isFileOnly && msg.attachments.map(att => {
                                  const url = resolveApiMediaUrl(att.fileUrl ?? null);
                                  if (!url || isImageMime(att.mimeType) || isAudioMime(att.mimeType)) return null;
                                  const nome = normalizeAttachmentName(att.fileName);
                                  return (
                                    <ChatArquivoAcoes
                                      key={`acoes-${att.id}`}
                                      isOwn={isOwn}
                                      className="-mx-2 -mb-2 mt-1.5 !w-[calc(100%+1rem)]"
                                      onOpen={isPdfMime(att.mimeType, nome) ? () => setPdfViewer({ url, name: nome }) : undefined}
                                      onSave={() => void downloadAttachmentFile(url, nome)}
                                    />
                                  );
                                })}
                              </>
                            )}
                            {/* Time + read status + ícones de estado (com texto, ficam na linha dele) */}
                            {isAudioOnly || isFileOnly || horaNoCartao || (hasVisibleText && !msg.deletedAt) ? null : shouldOverlayMeta ? (
                              <>
                                {isImageOnly && (
                                  <div className="pointer-events-none absolute inset-x-1 bottom-1 h-14 rounded-b-lg bg-gradient-to-t from-black/55 to-transparent" />
                                )}
                                <div
                                  className={clsx(
                                    'pointer-events-none absolute flex items-center gap-1 text-[11px] leading-none',
                                    isImageOnly ? 'bottom-2.5 right-3' : 'bottom-1.5 right-2.5',
                                    isImageOnly ? 'text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.8)]' : metaClass
                                  )}
                                >
                                  {metaItems}
                                </div>
                              </>
                            ) : (
                              <div
                                className={clsx(
                                  'mt-0.5 inline-flex items-center gap-1 self-end text-[11px] leading-none',
                                  extraFino && 'pb-1 pr-1.5',
                                  metaClass
                                )}
                              >
                                {metaItems}
                              </div>
                            )}
                              </div>
                              {!msg.deletedAt && !msg.id.startsWith(PENDENTE) && (
                                <div
                                  className="relative flex shrink-0 flex-col items-center justify-center self-center"
                                  data-reaction-picker-root
                                  onDoubleClick={(e) => e.stopPropagation()}
                                >
                                  {reactionPickerForMessageId === msg.id &&
                                    (() => {
                                      // Abre para o lado em que há espaço, sem cortar no topo nem na borda.
                                      const alturaCheia = Math.min(360, Math.max(espacoReacao.acima, espacoReacao.abaixo) - 12);
                                      const paraBaixo = reactionPickerShowMore
                                        ? espacoReacao.acima < alturaCheia + 12
                                        : espacoReacao.acima < 56;
                                      const posicao = clsx(
                                        'absolute z-[85]',
                                        paraBaixo ? 'top-full mt-1.5' : 'bottom-full mb-1.5',
                                        isOwn ? 'right-0' : 'left-0'
                                      );
                                      return reactionPickerShowMore ? (
                                        <div ref={encaixarNaConversa} className={posicao} style={{ height: alturaCheia }}>
                                          <SeletorEmojis
                                            onEscolher={(em) => applyMessageReaction(msg.id, em)}
                                            className="!h-full w-[min(320px,calc(100vw-4rem))]"
                                          />
                                        </div>
                                      ) : (
                                        <div
                                          ref={encaixarNaConversa}
                                          className={clsx(
                                            posicao,
                                            'flex w-max items-center gap-0.5 rounded-full border border-gray-200 bg-white px-2 py-1.5 shadow-xl dark:border-gray-600 dark:bg-gray-800'
                                          )}
                                          role="listbox"
                                          aria-label="Escolher reação"
                                        >
                                          {QUICK_REACTION_EMOJIS.map((em) => (
                                            <button
                                              key={em}
                                              type="button"
                                              className="rounded-full p-1 text-[1.35rem] leading-none transition-colors hover:bg-gray-100 dark:hover:bg-white/10"
                                              onClick={() => applyMessageReaction(msg.id, em)}
                                            >
                                              {em}
                                            </button>
                                          ))}
                                          <button
                                            type="button"
                                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10"
                                            title="Mais reações"
                                            aria-label="Mais reações"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setReactionPickerShowMore(true);
                                            }}
                                          >
                                            <Plus size={18} />
                                          </button>
                                        </div>
                                      );
                                    })()}
                                  <button
                                    type="button"
                                    className={clsx(
                                      'flex h-7 w-7 shrink-0 items-center justify-center outline-none transition-[opacity,color]',
                                      'max-md:opacity-100 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100',
                                      reactionPickerForMessageId === msg.id
                                        ? 'text-gray-800 md:!opacity-100 dark:text-white'
                                        : 'text-gray-400 hover:text-gray-800 focus-visible:text-gray-800 dark:text-gray-500 dark:hover:text-white dark:focus-visible:text-white'
                                    )}
                                    title="Reagir"
                                    aria-label="Reagir à mensagem"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const botao = e.currentTarget.getBoundingClientRect();
                                      const area = e.currentTarget.closest('.overflow-y-auto')?.getBoundingClientRect();
                                      setEspacoReacao({
                                        acima: botao.top - (area?.top ?? 0),
                                        abaixo: (area?.bottom ?? window.innerHeight) - botao.bottom,
                                      });
                                      setReactionPickerShowMore(false);
                                      setReactionPickerForMessageId((id) => (id === msg.id ? null : msg.id));
                                    }}
                                    onDoubleClick={(e) => e.stopPropagation()}
                                  >
                                    <Smile size={18} strokeWidth={2} />
                                  </button>
                                </div>
                              )}
                            </div>
                            {!msg.deletedAt && !!msg.reactions?.length && (
                              <div className={clsx('relative z-10 -mt-1.5 mb-0.5', isOwn ? 'mr-2 self-end' : 'ml-2 self-start')}>
                                <ReacoesDaMensagem
                                  reacoes={msg.reactions}
                                  meuId={currentUser?.id}
                                  onReagir={(emoji) => applyMessageReaction(msg.id, emoji)}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                        )}
                      </React.Fragment>
                    );
                  }))
                )}
                <div ref={messagesEndRef} />
              </div>
              {/* Descer até o fim: com o número de mensagens novas e o "@" quando me marcaram, como no WhatsApp. */}
              {longeDoFim || mencaoAbaixo ? (
                <div className="pointer-events-none absolute bottom-4 right-5 z-10 flex flex-col items-center gap-2.5">
                  {mencaoAbaixo ? (
                    <button
                      type="button"
                      onClick={() => {
                        const id = mencaoAbaixo;
                        setMencaoAbaixo(null);
                        scrollToMessage(id);
                      }}
                      className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-lg font-extrabold text-red-600 shadow-md transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-red-400 dark:hover:bg-gray-700"
                      aria-label="Ir para a mensagem em que você foi mencionado"
                      title="Você foi mencionado"
                    >
                      @
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setNovasAbaixo([]);
                      setMencaoAbaixo(null);
                      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="pointer-events-auto relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 shadow-md transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                    aria-label={
                      novasAbaixo.length
                        ? `${novasAbaixo.length} ${novasAbaixo.length === 1 ? 'mensagem nova' : 'mensagens novas'}. Ir para o fim`
                        : 'Ir para o fim da conversa'
                    }
                    title={novasAbaixo.length ? 'Mensagens novas' : 'Ir para o fim'}
                  >
                    <ChevronDown size={22} />
                    {novasAbaixo.length ? (
                      <span className="absolute -right-1 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">
                        {novasAbaixo.length > 99 ? '99+' : novasAbaixo.length}
                      </span>
                    ) : null}
                  </button>
                </div>
              ) : null}
              </div>

              {typeof document !== 'undefined' && messageContextMenu
                ? createPortal(
                    <div
                      ref={messageContextMenuRef}
                      data-message-context-menu
                      className="fixed z-[200] min-w-[230px] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-600 dark:bg-gray-800"
                      style={{ left: messageContextMenu.x, top: messageContextMenu.y }}
                      role="menu"
                    >
                      {/* Fixar / Desafixar */}
                      <button
                        type="button"
                        role="menuitem"
                        className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                        disabled={pinMessageMutation.isPending}
                        onClick={() => {
                          if (!selectedChatId) return;
                          const { messageId, isPinned } = messageContextMenu;
                          if (isPinned) {
                            pinMessageMutation.mutate({ chatId: selectedChatId, messageId, unpin: true });
                            return;
                          }
                          if (
                            mensagensFixadas.length >= MAXIMO_DE_FIXADAS &&
                            !window.confirm(
                              `Dá para fixar até ${MAXIMO_DE_FIXADAS} mensagens. A nova entra no lugar da que foi fixada há mais tempo. Fixar?`
                            )
                          ) {
                            return;
                          }
                          pinMessageMutation.mutate({ chatId: selectedChatId, messageId });
                        }}
                      >
                        {messageContextMenu.isPinned ? (
                          <PinOff
                            size={16}
                            className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-blue-500"
                          />
                        ) : (
                          <Pin
                            size={16}
                            className="flex-shrink-0 rotate-45 text-slate-400 transition-colors group-hover:text-blue-500"
                          />
                        )}
                        <span className="font-medium">
                          {messageContextMenu.isPinned ? 'Desafixar' : 'Fixar'}
                        </span>
                      </button>

                      {/* Separador */}
                      <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />

                      {/* Favoritar */}
                      <button
                        type="button"
                        role="menuitem"
                        className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                        disabled={messageFavoriteMutation.isPending}
                        onClick={() => {
                          const { messageId, isFavorited } = messageContextMenu;
                          messageFavoriteMutation.mutate({ messageId, favorited: !isFavorited });
                        }}
                      >
                        <Star
                          size={16}
                          className={clsx(
                            'flex-shrink-0 transition-colors',
                            messageContextMenu.isFavorited
                              ? 'text-amber-500'
                              : 'text-slate-400 group-hover:text-amber-500'
                          )}
                          fill={messageContextMenu.isFavorited ? 'currentColor' : 'none'}
                        />
                        <span className="font-medium">
                          {messageContextMenu.isFavorited ? 'Desfavoritar' : 'Favoritar'}
                        </span>
                      </button>

                      {contextMenuMessage &&
                        !contextMenuMessage.deletedAt &&
                        !messageIsSystemLike(contextMenuMessage) && (
                        <>
                          <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                          <button
                            type="button"
                            role="menuitem"
                            className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                            onClick={() => {
                              setReplyingTo(contextMenuMessage);
                              setMessageContextMenu(null);
                              textareaRef.current?.focus();
                            }}
                          >
                            <CornerUpLeft
                              size={16}
                              className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-sky-500"
                            />
                            <span className="font-medium">Responder</span>
                          </button>
                          {(
                            [
                              ['encaminhar', 'Encaminhar', Forward],
                              ['lembrar', 'Lembrar depois', AlarmClock],
                              ['tarefa', 'Criar tarefa', ListTodo],
                            ] as const
                          ).map(([tipo, rotulo, Icone]) => (
                            <button
                              key={tipo}
                              type="button"
                              role="menuitem"
                              className="group flex w-full items-center gap-3 border-t border-gray-100 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-700/70"
                              onClick={() => {
                                setAcaoNaMensagem({ tipo, mensagem: contextMenuMessage });
                                setMessageContextMenu(null);
                              }}
                            >
                              <Icone size={16} className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-sky-500" />
                              <span className="font-medium">{rotulo}</span>
                            </button>
                          ))}
                        </>
                      )}

                      {(() => {
                        const imagem = contextMenuMessage?.attachments?.find(
                          (att) => isImageMime(att.mimeType) && !!resolveApiMediaUrl(att.fileUrl ?? null)
                        );
                        if (!imagem) return null;
                        return (
                          <>
                            <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                            <button
                              type="button"
                              role="menuitem"
                              className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                              onClick={() => {
                                void copyImageToClipboard(resolveApiMediaUrl(imagem.fileUrl ?? null)!, imagem.fileName || 'imagem.png');
                                setMessageContextMenu(null);
                              }}
                            >
                              <Copy size={16} className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-sky-500" />
                              <span className="font-medium">Copiar imagem</span>
                            </button>
                          </>
                        );
                      })()}

                      {contextMenuMessage?.attachments?.some((att) => !!resolveApiMediaUrl(att.fileUrl ?? null)) && (
                        <>
                          <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                          <button
                            type="button"
                            role="menuitem"
                            className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                            onClick={() => {
                              if (!contextMenuMessage) return;
                              const filesToDownload = contextMenuMessage.attachments
                                .map((att) => ({
                                  url: resolveApiMediaUrl(att.fileUrl ?? null),
                                  fileName: att.fileName || 'anexo',
                                }))
                                .filter((item): item is { url: string; fileName: string } => !!item.url);
                              if (filesToDownload.length === 0) return;

                              void Promise.all(
                                filesToDownload.map((item) => downloadAttachmentFile(item.url, item.fileName))
                              );

                              setMessageContextMenu(null);
                            }}
                          >
                            <Download
                              size={16}
                              className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-emerald-500"
                            />
                            <span className="font-medium">
                              {contextMenuMessage.attachments.length > 1 ? 'Baixar' : 'Baixar'}
                            </span>
                          </button>
                        </>
                      )}

                      {canEditDeleteContext && contextMenuMessage && !contextMenuMessage.extra && (
                        <>
                          <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                          <button
                            type="button"
                            role="menuitem"
                            className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                            disabled={editMessageMutation.isPending || deleteMessageMutation.isPending}
                            onClick={() => {
                              setMessageContextMenu(null);
                              setEditingMessageId(contextMenuMessage.id);
                              setEditDraft(
                                textoVisivel(contextMenuMessage.content)
                              );
                            }}
                          >
                            <Pencil
                              size={16}
                              className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-sky-500"
                            />
                            <span className="font-medium">Editar</span>
                          </button>
                        </>
                      )}

                      {contextMenuMessage &&
                        !contextMenuMessage.deletedAt &&
                        !messageIsSystemLike(contextMenuMessage) &&
                        contextMenuMessage.senderId === currentUser?.id && (
                          <>
                            <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                            <button
                              type="button"
                              role="menuitem"
                              className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                              onClick={() => {
                                setMensagemParaDados(contextMenuMessage.id);
                                setMessageContextMenu(null);
                              }}
                            >
                              <Info size={16} className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-sky-500" />
                              <span className="font-medium">Dados da mensagem</span>
                            </button>
                          </>
                        )}

                      {contextMenuMessage && !contextMenuMessage.deletedAt && (
                        <>
                          <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700" role="separator" aria-hidden />
                          <button
                            type="button"
                            role="menuitem"
                            className="group flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-red-50 dark:text-gray-100 dark:hover:bg-red-900/20"
                            onClick={() => {
                              setMensagemParaApagar(contextMenuMessage);
                              setMessageContextMenu(null);
                            }}
                          >
                            <Trash2
                              size={16}
                              className="flex-shrink-0 text-slate-400 transition-colors group-hover:text-red-500"
                            />
                            <span className="font-medium group-hover:text-red-600 dark:group-hover:text-red-400">
                              Apagar
                            </span>
                          </button>
                        </>
                      )}
                    </div>,
                    document.body
                  )
                : null}

              {typeof document !== 'undefined' &&
                editingMessageId &&
                editingMessageModal &&
                createPortal(
                  <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center px-4 py-6 sm:px-6">
                    <button
                      type="button"
                      className="absolute inset-0 bg-black/50 transition-opacity dark:bg-black/60"
                      aria-label="Fechar edição"
                      onClick={() => {
                        if (!editMessageMutation.isPending) closeEditModal();
                      }}
                    />
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="edit-message-modal-title"
                      className="relative z-10 flex w-full max-w-[480px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900"
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2 border-b border-gray-200 px-2 py-3 dark:border-gray-700 sm:gap-3 sm:px-3">
                        <button
                          type="button"
                          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                          onClick={() => {
                            if (!editMessageMutation.isPending) closeEditModal();
                          }}
                          aria-label="Fechar"
                        >
                          <X size={22} strokeWidth={2} />
                        </button>
                        <h2
                          id="edit-message-modal-title"
                          className="text-base font-semibold text-gray-900 dark:text-gray-100"
                        >
                          Editar mensagem
                        </h2>
                      </div>

                      <div className="relative min-h-[200px] bg-gray-50 px-4 pb-8 pt-8 dark:bg-gray-950">
                        <div
                          className={clsx(
                            'relative flex max-h-[min(40vh,260px)] items-end',
                            editingMessageModal.senderId === currentUser?.id ? 'justify-end' : 'justify-start'
                          )}
                        >
                          <div
                            className={clsx(
                              'max-w-[90%] rounded-2xl px-3 py-2 shadow-sm',
                              editingMessageModal.senderId === currentUser?.id
                                ? clsx(ownChatBubbleClass, 'rounded-br-sm')
                                : clsx(incomingChatBubbleClass, 'rounded-bl-sm')
                            )}
                          >
                            <p className="max-h-32 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {editDraft || '\u00a0'}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
                              <span
                                className={clsx(
                                  'text-[10px]',
                                  editingMessageModal.senderId === currentUser?.id
                                    ? ownChatMetaTextClass
                                    : 'text-gray-500 dark:text-gray-400'
                                )}
                              >
                                {formatMessageTime(editingMessageModal.createdAt)}
                              </span>
                              {editingMessageModal.senderId === currentUser?.id && (
                                <CheckCheck
                                  size={12}
                                  strokeWidth={2.4}
                                  className={
                                    editingMessageModal.isRead ? ownChatReadCheckClass : ownChatUnreadCheckClass
                                  }
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div
                        ref={editModalEmojiWrapRef}
                        className="border-t border-gray-200 bg-white px-3 pb-4 pt-3 dark:border-gray-800 dark:bg-gray-900 sm:px-4"
                      >
                        {showEditModalEmojiPicker && (
                          <SeletorEmojis onEscolher={insertEmojiInEditModal} className="mb-3 w-full !h-[300px] !shadow-none" />
                        )}
                        {/* Mesma “pílula” do composer principal: bordas circulares, campo + emoji + salvar */}
                        <div
                          className={clsx(
                            'flex min-h-[52px] min-w-0 w-full items-end gap-1 rounded-[26px]',
                            'border border-gray-200/80 dark:border-gray-600/50',
                            'bg-white px-1.5 py-1.5 dark:bg-gray-900'
                          )}
                        >
                          <textarea
                            ref={editModalTextareaRef}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            maxLength={5000}
                            // Cresce com o texto, até um limite.
                            rows={Math.min(6, editDraft.split('\n').length)}
                            onKeyDown={(e) => {
                              // Shift + Enter quebra a linha; Enter sozinho salva.
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                commitEditMessage();
                              }
                            }}
                            placeholder="Digite uma mensagem · @ para mencionar"
                            className="max-h-40 min-h-[44px] min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-base leading-6 text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-0 dark:text-gray-100 dark:placeholder:text-gray-400/90"
                          />
                          <div className="flex h-11 shrink-0 items-center gap-0.5">
                            <div className="flex h-11 shrink-0 items-center justify-center">
                              <button
                                type="button"
                                onClick={() => setShowEditModalEmojiPicker((v) => !v)}
                                className="flex size-11 shrink-0 items-center justify-center rounded-full border border-transparent text-gray-600 transition-colors outline-none focus-visible:bg-black/[0.06] dark:focus-visible:bg-white/10 hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10"
                                title="Emojis"
                                aria-label="Emojis"
                              >
                                <Smile size={22} strokeWidth={2} className="shrink-0" />
                              </button>
                            </div>
                            <button
                            type="button"
                            disabled={editMessageMutation.isPending}
                            onClick={commitEditMessage}
                            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-transparent bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                            title="Salvar"
                            aria-label="Salvar edição"
                          >
                            {editMessageMutation.isPending ? (
                              <Loader2 size={22} className="animate-spin text-white shrink-0" />
                            ) : (
                              <Check size={22} strokeWidth={2.5} className="shrink-0" />
                            )}
                          </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </AppModalOverlay>,
                  document.body
                )}

              {somenteAdmins && (
                <p className="app-theme-bg flex-shrink-0 px-4 py-4 text-center text-sm text-gray-500 dark:text-gray-400">
                  Só administradores podem enviar mensagens neste grupo.
                </p>
              )}
              {/* Barra de digitação, no mesmo estilo da Central */}
              <div
                className={clsx('app-theme-bg flex-shrink-0 px-3 pb-3 pt-2', somenteAdmins && 'hidden')}
                onDragOver={handleComposerDragOver}
                onDragLeave={handleComposerDragLeave}
                onDrop={handleComposerDrop}
              >
                {isDraggingFiles && (
                  <div className="mb-2 rounded-lg border border-dashed border-red-400/70 bg-red-50/70 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-500/60 dark:bg-red-900/20 dark:text-red-300">
                    Solte os arquivos aqui para anexar
                  </div>
                )}
                {/* A mensagem respondida fica dentro da própria barra. */}
                <div className="rounded-[26px] bg-white dark:bg-gray-800">
                {replyingTo && (
                  <div className="px-2 pt-2">
                    <div className="flex min-w-0 items-center overflow-hidden rounded-[18px] bg-gray-100 dark:bg-gray-900/60">
                      <span
                        className={clsx('w-1 shrink-0 self-stretch', coresDaCitacao(replyingTo.sender, currentUser?.id).barra)}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1 px-3 py-2">
                        <p
                          className={clsx('truncate text-[13px] font-semibold', coresDaCitacao(replyingTo.sender, currentUser?.id).nome)}
                        >
                          {replyingTo.sender?.name || 'Usuário'}
                        </p>
                        <p className="mt-0.5 truncate text-[13px] text-gray-500 dark:text-gray-400">
                          {previewComIcone(getMessageSearchPreview(replyingTo))}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="mr-1 flex size-10 shrink-0 items-center justify-center rounded-lg text-gray-600 transition-colors hover:text-red-600 dark:text-gray-200 dark:hover:text-red-400"
                        aria-label="Cancelar resposta"
                        onClick={() => setReplyingTo(null)}
                      >
                        <X size={20} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                )}
                {voiceRecordingActive && (
                  <div className="flex min-h-[52px] w-full min-w-0 items-center gap-2 px-1.5 py-1.5">
                    <button
                      type="button"
                      onClick={abortVoiceRecording}
                      className="flex size-11 shrink-0 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10"
                      title="Cancelar gravação"
                      aria-label="Cancelar gravação"
                    >
                      <Trash2 size={20} strokeWidth={2} />
                    </button>
                    <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                      </span>
                      <span className="text-sm font-medium tabular-nums text-gray-800 dark:text-gray-100">
                        {formatVoiceRecordingTime(voiceRecordingMs)}
                      </span>
                      <OndaGravacao stream={mediaStreamRef.current} />
                    </div>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecordingAndSend()}
                      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:opacity-70 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30"
                      title="Enviar áudio"
                      aria-label="Enviar áudio"
                    >
                      <Send className="h-5 w-5" />
                    </button>
                  </div>
                )}

                <div
                  className={clsx(
                    voiceRecordingActive ? 'hidden' : 'flex',
                    'min-h-[52px] w-full min-w-0 flex-nowrap items-center gap-1 px-1.5 py-1.5'
                  )}
                >
                  <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />

                  {/* Bloco fixo à esquerda: mesma altura visual que os botões direitos — centro optico alinhado à curva */}
                  <div className="flex h-11 shrink-0 items-center gap-0.5">
                    <div className="relative">
                    {menuAnexar && (
                      <MenuAnexar
                        onArquivo={() => fileInputRef.current?.click()}
                        onExtra={setCriandoExtra}
                        onAgendar={() => setAgendando(true)}
                        onComunicado={activeChat?.chatType === 'GROUP' ? () => setComunicando(true) : undefined}
                        onFechar={() => setMenuAnexar(false)}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setMenuAnexar((v) => !v)}
                      aria-expanded={menuAnexar}
                      className="flex size-11 shrink-0 items-center justify-center rounded-full border border-transparent text-gray-600 transition-colors outline-none focus-visible:bg-black/[0.06] dark:focus-visible:bg-white/10 [backface-visibility:hidden] hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40"
                      title="Anexar"
                      aria-label="Anexar arquivo"
                    >
                      <Plus size={22} strokeWidth={2} className="shrink-0" />
                    </button>
                    </div>
                    <div className="relative flex h-11 shrink-0 items-center justify-center" ref={emojiContainerRef}>
                      <button
                        type="button"
                        onClick={() => setShowEmojiPicker(s => !s)}
                        className="flex size-11 shrink-0 items-center justify-center rounded-full border border-transparent text-gray-600 transition-colors outline-none focus-visible:bg-black/[0.06] dark:focus-visible:bg-white/10 hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10"
                        title="Emojis"
                        aria-label="Emojis"
                      >
                        <Smile size={22} strokeWidth={2} className="shrink-0" />
                      </button>
                      {showEmojiPicker && (
                        <SeletorEmojis
                          onEscolher={insertEmoji}
                          className="absolute bottom-full left-0 z-50 mb-2 w-[min(380px,calc(100vw-6rem))]"
                        />
                      )}
                    </div>
                  </div>

                  <ChatComposerField
                    textareaRef={textareaRef}
                    value={messageInput}
                    onChange={(e) => {
                      handleTextareaChange(e);
                      if (selectedChatId) avisarEscrevendo(selectedChatId, e.target.value.trim() ? 'typing' : 'stop');
                    }}
                    onKeyDown={handleKeyDown}
                    onPaste={handleComposerPaste}
                    onResize={resizeComposerTextarea}
                    placeholder="Digite uma mensagem"
                    disabled={voiceRecordingActive}
                    mentionPicker={
                      mentionMenu ? (
                        <ChatMentionPicker
                          options={mentionOptions}
                          activeIndex={Math.min(
                            mentionMenu.activeIndex,
                            Math.max(0, mentionOptions.length - 1),
                          )}
                          onSelect={insertMention}
                          onHoverIndex={(index) =>
                            setMentionMenu((m) => (m ? { ...m, activeIndex: index } : null))
                          }
                        />
                      ) : null
                    }
                  />

                  {/* Bloco fixo à direita: sempre h-11 alinhado ao esquerdo */}
                  <div className="flex h-11 shrink-0 items-center justify-center">
                    {(() => {
                      const temTexto = !!messageInput.trim() || attachedFiles.length > 0;
                      return (
                        <button
                          type="button"
                          onClick={temTexto ? handleSend : () => void startVoiceRecording()}
                          disabled={!selectedChatId}
                          className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-70 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30"
                          title={temTexto ? 'Enviar (Enter)' : 'Gravar áudio'}
                          aria-label={temTexto ? 'Enviar mensagem' : 'Gravar áudio'}
                        >
                          <Mic
                            size={20}
                            strokeWidth={2}
                            className={clsx('absolute transition-all duration-200 ease-out', temTexto ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100')}
                          />
                          <Send
                            className={clsx('absolute h-5 w-5 transition-all duration-200 ease-out', temTexto ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0')}
                          />
                        </button>
                      );
                    })()}
                  </div>
                </div>
                </div>
              </div>

                </div>
              </div>

              {/* ── Sidebar de pesquisa de mensagens ── */}
              {showMsgSearch && (
                <aside className="absolute right-0 top-0 z-[56] flex h-full w-full flex-col border-l border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900 lg:w-[420px] xl:w-[500px] 2xl:w-[600px]">
                  {/* Header (sem borda: mesmo padrão visual do título "Dados do grupo") */}
                  <div className="flex flex-shrink-0 flex-row-reverse items-center justify-between gap-2 px-3 py-3 sm:px-4">
                    <button
                      type="button"
                      onClick={() => setShowMsgSearch(false)}
                      className="h-9 w-9 -mr-1 inline-flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 flex-shrink-0"
                      aria-label="Fechar busca"
                    >
                      <X size={22} strokeWidth={2} />
                    </button>
                    <h3 className="text-xl sm:text-lg font-semibold text-gray-900 dark:text-gray-100 leading-snug tracking-tight">
                      Pesquisar mensagens
                    </h3>
                  </div>

                  {/* Campo de busca */}
                  <div className="px-4 pt-3 pb-2 flex-shrink-0">
                    <div className="relative">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                      <input
                        ref={msgSearchInputRef}
                        type="text"
                        value={msgSearchQuery}
                        onChange={(e) => setMsgSearchQuery(e.target.value)}
                        placeholder="Pesquisar na conversa..."
                        className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-8 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-800 dark:text-gray-100"
                      />
                      {msgSearchQuery ? (
                        <button
                          type="button"
                          onClick={() => setMsgSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                          aria-label="Limpar"
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>
                    {msgSearchQuery.trim() && (
                      <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                        {msgSearchResults.length === 0
                          ? 'Nenhuma mensagem encontrada'
                          : `${msgSearchResults.length} resultado${msgSearchResults.length !== 1 ? 's' : ''}`}
                      </p>
                    )}
                  </div>

                  {/* Resultados */}
                  <div className="flex-1 overflow-y-auto px-3 pb-4">
                    {msgSearchResults.length === 0 && !msgSearchQuery.trim() && (
                      <CadastroListEmpty icon={Search} title="Digite algo para pesquisar dentro desta conversa." />
                    )}
                    {msgSearchResults.map(msg => {
                      const isOwn = msg.senderId === currentUser?.id;
                      const senderName = isOwn ? 'Você' : (activeChat?.participants?.find(p => p.userId === msg.senderId)?.user?.name ?? activeChat?.initiator?.id === msg.senderId ? activeChat?.initiator?.name : activeChat?.recipient?.name) ?? 'Contato';
                      const query = msgSearchQuery.trim().toLowerCase();
                      const content = msg.content ?? '';
                      const idx = content.toLowerCase().indexOf(query);
                      const before = idx >= 0 ? content.slice(0, idx) : content;
                      const match = idx >= 0 ? content.slice(idx, idx + query.length) : '';
                      const after = idx >= 0 ? content.slice(idx + query.length) : '';
                      return (
                        <button
                          key={msg.id}
                          type="button"
                          onClick={() => {
                            setShowMsgSearch(false);
                            setTimeout(() => scrollToMessage(msg.id), 150);
                          }}
                          className="w-full text-left rounded-xl px-3 py-3 mb-1 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">{senderName}</span>
                            <span className="text-[10px] text-gray-400">
                              {new Date(msg.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 dark:text-gray-300 line-clamp-2">
                            {before}
                            <mark className="bg-yellow-200 dark:bg-yellow-600 text-gray-900 dark:text-white rounded px-0.5">{match}</mark>
                            {after}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </aside>
              )}

              {midiaAberta && activeChat && (
                <MidiaLinksDocs
                  mensagens={activeChat.messages ?? []}
                  onVoltar={() => setMidiaAberta(false)}
                  onImagem={(src, name) => setMessageImageViewer({ src, name })}
                  onPdf={(url, name) => setPdfViewer({ url, name })}
                />
              )}

              {activeChat?.chatType === 'GROUP' && showGroupDetails && (
                <>
                  <aside className="absolute right-0 top-0 z-50 flex h-full w-full flex-col gap-3 overflow-y-auto [&>*]:shrink-0 border-l border-gray-200 px-3 pb-3 dark:border-gray-800 lg:w-[420px] xl:w-[500px] 2xl:w-[600px] bg-gray-100 dark:bg-gray-950">
                    <div className="sticky top-0 z-10 -mx-3 -mb-0 flex flex-row-reverse items-center justify-between gap-2 bg-gray-100 px-3 py-3 sm:px-4 dark:bg-gray-950">
                      <button
                        type="button"
                        onClick={() => setShowGroupDetails(false)}
                        className="h-9 w-9 -mr-1 inline-flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 flex-shrink-0"
                        aria-label="Fechar"
                      >
                        <X size={22} strokeWidth={2} />
                      </button>
                      <h3 className="text-xl sm:text-lg font-semibold text-gray-900 dark:text-gray-100 leading-snug tracking-tight">
                        Dados do grupo
                      </h3>
                    </div>

                    <CabecalhoDosDados
                      foto={
                        <div className="relative group/avatar" ref={groupAvatarMenuRef}>
                          {/* Círculo da foto — maior que antes */}
                          <button
                            type="button"
                            aria-label="Opções da foto do grupo"
                            onClick={() => setGroupAvatarMenu(v => !v)}
                            className="relative block w-32 h-32 rounded-full overflow-hidden focus:outline-none"
                          >
                            <div className="w-32 h-32 rounded-full overflow-hidden bg-green-500 text-white flex items-center justify-center">
                              {resolveApiMediaUrl(activeChat.groupAvatarUrl) ? (
                                <img
                                  src={resolveApiMediaUrl(activeChat.groupAvatarUrl)!}
                                  alt=""
                                  className="h-full w-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <Users size={52} />
                              )}
                            </div>
                            {/* Hover overlay */}
                            <div className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 pointer-events-none">
                              <ImageIcon size={20} className="text-white" />
                              <span className="text-white text-[10px] font-semibold leading-tight text-center px-2">
                                Mudar imagem do grupo
                              </span>
                            </div>
                          </button>

                          {/* Context menu */}
                          {groupAvatarMenu && (
                            <>
                              <div
                                className="fixed inset-0 z-[2000]"
                                onClick={() => setGroupAvatarMenu(false)}
                              />
                              <div className="absolute left-1/2 -translate-x-1/2 top-[calc(100%+8px)] z-[2001] min-w-[180px] rounded-xl bg-white dark:bg-gray-800 shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden py-1">
                                {resolveApiMediaUrl(activeChat.groupAvatarUrl) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGroupAvatarMenu(false);
                                      setShowGroupAvatarViewer(true);
                                    }}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                  >
                                    <ImageIcon size={15} className="text-gray-500 dark:text-gray-400" />
                                    Mostrar foto
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGroupAvatarMenu(false);
                                    groupAvatarInputRef.current?.click();
                                  }}
                                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                                >
                                  <Camera size={15} className="text-gray-500 dark:text-gray-400" />
                                  Carregar foto
                                </button>
                                {resolveApiMediaUrl(activeChat.groupAvatarUrl) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGroupAvatarMenu(false);
                                      removeGroupAvatarMutation.mutate(activeChat.id);
                                    }}
                                    disabled={removeGroupAvatarMutation.isPending}
                                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50"
                                  >
                                    <Trash2 size={15} />
                                    Remover foto
                                  </button>
                                )}
                              </div>
                            </>
                          )}

                          {/* Input file oculto */}
                          <input
                            ref={groupAvatarInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file || !activeChat) return;
                              setGroupPhotoCrop({
                                imageSrc: URL.createObjectURL(file),
                                intent: { kind: 'group-avatar', chatId: activeChat.id },
                              });
                              e.target.value = '';
                            }}
                          />

                          {/* Loading spinner sobre o avatar durante upload */}
                          {(uploadGroupAvatarMutation.isPending || removeGroupAvatarMutation.isPending) && (
                            <div className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center">
                              <Loader2 size={28} className="animate-spin text-white" />
                            </div>
                          )}
                        </div>
                      }
                    >
                        {editingGroupName ? (
                          <div className="w-full mt-3 space-y-2">
                            <input
                              type="text"
                              value={groupNameDraft}
                              onChange={(e) => setGroupNameDraft(e.target.value)}
                              maxLength={120}
                              className="w-full px-3 py-2 text-base font-semibold rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-200 dark:border-gray-700 outline-none focus:ring-2 focus:ring-red-500/30"
                              placeholder="Nome do grupo"
                              autoFocus
                            />
                            <div className="flex gap-2 justify-center flex-wrap">
                              <button
                                type="button"
                                disabled={updateGroupMutation.isPending}
                                onClick={() => {
                                  const t = groupNameDraft.trim();
                                  if (t.length < 2) {
                                    toast.error('Nome deve ter ao menos 2 caracteres');
                                    return;
                                  }
                                  updateGroupMutation.mutate({
                                    chatId: activeChat.id,
                                    groupName: t,
                                  });
                                }}
                                className="px-3 py-1.5 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                disabled={updateGroupMutation.isPending}
                                onClick={() => {
                                  setEditingGroupName(false);
                                  setGroupNameDraft(activeChat.groupName || '');
                                }}
                                className="px-3 py-1.5 text-sm font-medium rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:opacity-90 disabled:opacity-50"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="relative w-full mt-3 min-h-[2.25rem] flex justify-center items-center px-10">
                            <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100 text-center break-words max-w-full">
                              {activeChat.groupName || 'Grupo'}
                            </p>
                            {isCurrentUserGroupMember && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingGroupName(true);
                                  setGroupNameDraft(activeChat.groupName || '');
                                }}
                                className="absolute right-0 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-full flex-shrink-0 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                                title="Editar nome do grupo"
                                aria-label="Editar nome do grupo"
                              >
                                <Pencil size={16} />
                              </button>
                            )}
                          </div>
                        )}
                        <p className="mt-1 rounded-full bg-gray-100 px-3 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">
                          Grupo · {activeChat.participants?.length ?? 0}{' '}
                          {activeChat.participants?.length === 1 ? 'membro' : 'membros'}
                        </p>
                    </CabecalhoDosDados>

                    <BlocoDosDados className="!p-4">
                      <div className="w-full text-left">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            Descrição
                          </span>
                          {isCurrentUserGroupMember && !editingGroupDescription && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupDescription(true);
                                setGroupDescriptionDraft(activeChat.groupDescription || '');
                              }}
                              className="h-8 w-8 inline-flex items-center justify-center rounded-full flex-shrink-0 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                              title="Editar descrição"
                              aria-label="Editar descrição do grupo"
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                        </div>
                        {editingGroupDescription ? (
                          <div className="space-y-2">
                            <textarea
                              value={groupDescriptionDraft}
                              onChange={(e) => setGroupDescriptionDraft(e.target.value)}
                              maxLength={500}
                              rows={4}
                              className="w-full px-3 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-200 dark:border-gray-700 outline-none focus:ring-2 focus:ring-red-500/30 resize-y min-h-[88px]"
                              placeholder="Descrição do grupo (opcional)"
                              autoFocus
                            />
                            <div className="flex gap-2 flex-wrap">
                              <button
                                type="button"
                                disabled={updateGroupMutation.isPending}
                                onClick={() => {
                                  updateGroupMutation.mutate({
                                    chatId: activeChat.id,
                                    groupDescription:
                                      groupDescriptionDraft.trim() === ''
                                        ? null
                                        : groupDescriptionDraft.trim(),
                                  });
                                }}
                                className="px-3 py-1.5 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                disabled={updateGroupMutation.isPending}
                                onClick={() => {
                                  setEditingGroupDescription(false);
                                  setGroupDescriptionDraft(activeChat.groupDescription || '');
                                }}
                                className="px-3 py-1.5 text-sm font-medium rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 hover:opacity-90 disabled:opacity-50"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">
                            {activeChat.groupDescription?.trim()
                              ? activeChat.groupDescription
                              : 'Sem descrição. Use o lápis para adicionar.'}
                          </p>
                        )}
                      </div>


                      <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-white/5 dark:text-gray-400">
                        Grupo criado por {activeChat.initiator?.name || 'Usuário'}
                        {/* O chat não guarda a criação: vale a entrada do primeiro membro (lista em ordem). */}
                        {activeChat.participants?.[0]?.joinedAt
                          ? ` em ${new Date(activeChat.participants[0].joinedAt).toLocaleDateString('pt-BR')} às ${new Date(
                              activeChat.participants[0].joinedAt
                            ).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                      </p>
                    </BlocoDosDados>

                    <BlocoDosDados>
                        <BotaoMidia total={totalDeMidia(activeChat.messages ?? [])} onClick={() => setMidiaAberta(true)} />
                        <LinhaDosDados
                          icon={Star}
                          label="Mensagens favoritas"
                          valor={favoritedMessagesInChat.length}
                          onClick={() => setShowStarredMsgSidebar(true)}
                        />
                    </BlocoDosDados>

                    <BlocoDosDados>
                        <LinhaDosDados
                          icon={Search}
                          label="Pesquisar na conversa"
                          onClick={() => {
                            setShowMsgSearch(true);
                            setMsgSearchQuery('');
                          }}
                        />
                        <LinhaDosDados icon={Palette} label="Tema da conversa" onClick={() => setTemaAberto('conversa')} />
                    </BlocoDosDados>

                    <BlocoDosDados>
                    <div className="flex items-center justify-between gap-2 pl-2.5 pr-1">
                      <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                        {activeChat.participants?.length ?? 0}{' '}
                        {activeChat.participants?.length === 1 ? 'membro' : 'membros'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setGroupMemberSearch('');
                          setShowMemberSearch(true);
                        }}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                        title="Pesquisar membros"
                        aria-label="Pesquisar membros"
                      >
                        <Search size={18} />
                      </button>
                    </div>

                    <div>
                      {isCurrentUserGroupMember && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddGroupMembers(true);
                            setAddMemberPickSearch('');
                            setAddMemberPickSelection([]);
                          }}
                          className="mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
                        >
                          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-green-600 text-white dark:text-black">
                            <UserPlus size={20} strokeWidth={2.2} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                              Adicionar membro
                            </p>
                          </div>
                        </button>
                      )}
                      {(activeChat.participants ?? []).map((p) => (
                          <div
                            key={p.userId}
                            role="button"
                            tabIndex={0}
                            onClick={() => setContactDetailsUser(p.user)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setContactDetailsUser(p.user);
                              }
                            }}
                            className="group flex cursor-pointer items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
                          >
                            <Avatar user={p.user} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                                {p.userId === currentUser?.id ? 'Você' : p.user.name}
                              </p>
                              {p.user.employee?.department && (
                                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                  {p.user.employee.department}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {p.isAdmin && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                                  Admin
                                </span>
                              )}
                              {isCurrentUserGroupMember &&
                                currentUser?.id &&
                                String(p.userId) !== String(currentUser.id) && (
                                  <button
                                    type="button"
                                    title={`Remover ${p.user.name} do grupo`}
                                    disabled={removeGroupMemberMutation.isPending}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!activeChat?.id) return;
                                      if (
                                        !confirm(
                                          `Remover ${p.user.name} deste grupo?`
                                        )
                                      ) {
                                        return;
                                      }
                                      removeGroupMemberMutation.mutate({
                                        chatId: activeChat.id,
                                        userId: p.userId,
                                      });
                                    }}
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-gray-400 opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-600 focus-visible:opacity-100 dark:hover:text-rose-400 disabled:opacity-50"
                                    aria-label={`Remover ${p.user.name} do grupo`}
                                  >
                                    <X size={18} strokeWidth={2.2} />
                                  </button>
                                )}
                            </div>
                          </div>
                      ))}
                    </div>
                    </BlocoDosDados>

                    <BlocoDosDados>
                        <LinhaDosDados
                          icon={MinusCircle}
                          label="Limpar conversa"
                          perigo
                          disabled={clearConversationForMeMutation.isPending}
                          onClick={limparConversa}
                        />
                        <LinhaDosDados
                          icon={LogOut}
                          label="Sair do grupo"
                          perigo
                          disabled={leaveGroupMutation.isPending}
                          onClick={() => {
                            if (!activeChat?.id) return;
                            if (!confirm('Sair deste grupo?')) return;
                            leaveGroupMutation.mutate(activeChat.id);
                          }}
                        />
                    </BlocoDosDados>
                  </aside>

                  <Modal
                    isOpen={showMemberSearch}
                    onClose={() => {
                      setShowMemberSearch(false);
                      setGroupMemberSearch('');
                    }}
                    title="Pesquisar membros"
                    size="md"
                    elevated
                  >
                    <div className="relative mb-3">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                      <input
                        type="text"
                        autoFocus
                        value={groupMemberSearch}
                        onChange={(e) => setGroupMemberSearch(e.target.value)}
                        placeholder="Pesquisar membros..."
                        className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-800 dark:text-gray-100"
                      />
                    </div>
                    <div className="h-[50vh] overflow-y-auto">
                      {filteredGroupParticipants.length === 0 ? (
                        <CadastroListEmpty icon={Search} title="Nenhum membro encontrado." />
                      ) : (
                        [...filteredGroupParticipants]
                          .sort((x, y) => x.user.name.localeCompare(y.user.name, 'pt-BR'))
                          .map((p, i, lista) => {
                            const letra = p.user.name.trim().charAt(0).toUpperCase();
                            const anterior = lista[i - 1]?.user.name.trim().charAt(0).toUpperCase();
                            return (
                              <React.Fragment key={p.userId}>
                                {letra !== anterior && (
                                  <p className="px-3 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">{letra}</p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowMemberSearch(false);
                                    setGroupMemberSearch('');
                                    setContactDetailsUser(p.user);
                                  }}
                                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
                                >
                                  <Avatar user={p.user} />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                                      {p.userId === currentUser?.id ? 'Você' : p.user.name}
                                    </span>
                                    {p.user.employee?.department && (
                                      <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                                        {p.user.employee.department}
                                      </span>
                                    )}
                                  </span>
                                </button>
                              </React.Fragment>
                            );
                          })
                      )}
                    </div>
                  </Modal>

                  <Modal
                    isOpen={showAddGroupMembers && isCurrentUserGroupMember}
                    onClose={() => {
                      if (addGroupMembersMutation.isPending) return;
                      setShowAddGroupMembers(false);
                      setAddMemberPickSelection([]);
                      setAddMemberPickSearch('');
                    }}
                    title="Adicionar ao grupo"
                    size="md"
                    elevated
                    footer={
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={addGroupMembersMutation.isPending}
                          onClick={() => {
                            setShowAddGroupMembers(false);
                            setAddMemberPickSelection([]);
                            setAddMemberPickSearch('');
                          }}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          variant="error"
                          disabled={addGroupMembersMutation.isPending || addMemberPickSelection.length === 0}
                          onClick={() => {
                            if (!activeChat.id || addMemberPickSelection.length === 0) return;
                            addGroupMembersMutation.mutate({
                              chatId: activeChat.id,
                              participantIds: addMemberPickSelection,
                            });
                          }}
                        >
                          {addGroupMembersMutation.isPending
                            ? 'Adicionando...'
                            : `Adicionar (${addMemberPickSelection.length})`}
                        </Button>
                      </>
                    }
                  >
                    <div className="relative mb-3">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                      <input
                        type="text"
                        autoFocus
                        value={addMemberPickSearch}
                        onChange={(e) => setAddMemberPickSearch(e.target.value)}
                        placeholder="Buscar por nome ou setor..."
                        autoComplete="off"
                        className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-700/60 dark:text-gray-100"
                      />
                    </div>
                    <div className="h-[45vh] overflow-y-auto">
                      {addMemberUsersByLetter.length === 0 ? (
                          <p className="px-3 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                            {usersAvailableToAdd.length === 0
                              ? 'Todos os usuários já estão neste grupo.'
                              : 'Nenhum resultado para a busca.'}
                          </p>
                        ) : (
                          addMemberUsersByLetter.map(([letter, letterUsers]) => (
                            <div key={letter}>
                              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                                {letter}
                              </div>
                              {letterUsers.map((u) => {
                                const selected = addMemberPickSelection.includes(u.id);
                                return (
                                  <label
                                    key={u.id}
                                    className={clsx(
                                      'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 transition-colors',
                                      selected
                                        ? 'bg-red-50 dark:bg-red-900/20'
                                        : 'hover:bg-gray-50 dark:hover:bg-gray-800/80'
                                    )}
                                  >
                                    <div className="relative shrink-0">
                                      <input
                                        type="checkbox"
                                        checked={selected}
                                        onChange={() => toggleAddMemberPick(u.id)}
                                        disabled={addGroupMembersMutation.isPending}
                                        className="sr-only"
                                      />
                                      <div
                                        className={clsx(
                                          'h-5 w-5 rounded border-2 transition-all duration-200 flex items-center justify-center',
                                          selected
                                            ? 'bg-red-600 dark:bg-red-500 border-red-600 dark:border-red-500'
                                            : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600'
                                        )}
                                      >
                                        {selected && (
                                          <svg
                                            className="h-3 w-3 text-white"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                            aria-hidden
                                          >
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                          </svg>
                                        )}
                                      </div>
                                    </div>
                                    <Avatar user={u} size="sm" />
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                                        {u.name}
                                      </p>
                                      {u.employee?.department && (
                                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                          {u.employee.department}
                                        </p>
                                      )}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          ))
                        )}
                    </div>
                  </Modal>
                </>
              )}

              {showStarredMsgSidebar &&
                ((activeChat?.chatType === 'GROUP' && showGroupDetails) ||
                  (activeChat?.chatType === 'DIRECT' && contactDetailsUser)) && (
                <>
                  <aside className="absolute right-0 top-0 z-[55] flex h-full w-full flex-col border-l border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900 lg:w-[420px] xl:w-[500px] 2xl:w-[600px]">
                    <div className="flex flex-shrink-0 items-center gap-2 px-3 py-3 sm:px-4">
                      <button
                        type="button"
                        onClick={() => setShowStarredMsgSidebar(false)}
                        className="h-9 w-9 -ml-1 inline-flex flex-shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                        aria-label="Voltar aos dados"
                      >
                        <ChevronLeft size={22} strokeWidth={2} />
                      </button>
                      <h3 className="text-xl font-semibold leading-snug tracking-tight text-gray-900 dark:text-gray-100 sm:text-lg">
                        Mensagens favoritas
                      </h3>
                    </div>
                    <div className="flex-shrink-0 px-4 pt-1 pb-2">
                      <div className="relative">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                        <input
                          ref={starredMsgInputRef}
                          type="text"
                          value={starredMsgSearchQuery}
                          onChange={(e) => setStarredMsgSearchQuery(e.target.value)}
                          placeholder="Pesquisar nas favoritas..."
                          className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-8 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-800 dark:text-gray-100"
                        />
                        {starredMsgSearchQuery ? (
                          <button
                            type="button"
                            onClick={() => setStarredMsgSearchQuery('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                            aria-label="Limpar"
                          >
                            <X size={14} />
                          </button>
                        ) : null}
                      </div>
                      {starredMsgSearchQuery.trim() ? (
                        <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                          {starredMsgSearchResults.length === 0
                            ? 'Nenhuma mensagem encontrada'
                            : `${starredMsgSearchResults.length} resultado${starredMsgSearchResults.length === 1 ? '' : 's'}`}
                        </p>
                      ) : null}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
                      {favoritedMessagesInChat.length === 0 ? (
                        <CadastroListEmpty
                          icon={Star}
                          title="Nenhuma favorita ainda."
                          hint="Clique com o botão direito em uma mensagem e escolha Favoritar."
                        />
                      ) : starredMsgSearchQuery.trim() && starredMsgSearchResults.length === 0 ? (
                        <CadastroListEmpty icon={Search} title="Nenhuma favorita bate com a busca." />
                      ) : (
                        starredMsgSearchResults.map((msg) => {
                          const isOwn = msg.senderId === currentUser?.id;
                          const senderName = isOwn
                            ? 'Você'
                            : activeChat?.participants?.find((p) => p.userId === msg.senderId)?.user
                                ?.name || msg.sender?.name || 'Contato';
                          const q = starredMsgSearchQuery.trim().toLowerCase();
                          const raw = getMessageSearchPreview(msg);
                          const content = String(raw);
                          const idx = q ? content.toLowerCase().indexOf(q) : -1;
                          const before = idx >= 0 ? content.slice(0, idx) : content;
                          const match = idx >= 0 ? content.slice(idx, idx + q.length) : '';
                          const after = idx >= 0 ? content.slice(idx + q.length) : '';
                          return (
                            <button
                              key={msg.id}
                              type="button"
                              onClick={() => {
                                setShowStarredMsgSidebar(false);
                                setTimeout(() => scrollToMessage(msg.id), 150);
                              }}
                              className="mb-1 w-full rounded-xl px-3 py-3 text-left transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
                            >
                              <div className="mb-1 flex items-center justify-between">
                                <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                                  <span className={isOwn ? 'text-gray-700 dark:text-gray-200' : getNameColorClass(String(msg.senderId || senderName))}>
                                    {senderName}
                                  </span>
                                </span>
                                <span className="text-[10px] text-gray-400">
                                  {new Date(msg.createdAt).toLocaleDateString('pt-BR', {
                                    day: '2-digit',
                                    month: 'short',
                                  })}
                                </span>
                              </div>
                              <p className="line-clamp-2 text-sm text-gray-600 dark:text-gray-300">
                                {q && idx >= 0 ? (
                                  <>
                                    {before}
                                    <mark className="rounded bg-yellow-200 px-0.5 text-gray-900 dark:bg-yellow-600 dark:text-white">
                                      {match}
                                    </mark>
                                    {after}
                                  </>
                                ) : (
                                  content
                                )}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </aside>
                </>
              )}

              {contactDetailsUser && (
                <>
                  <aside className="absolute right-0 top-0 z-[53] flex h-full w-full flex-col border-l border-gray-200 bg-gray-100 dark:border-gray-800 dark:bg-gray-950 lg:w-[420px] xl:w-[500px] 2xl:w-[600px]">
                    <div
                      className={clsx(
                        'flex flex-shrink-0 items-center gap-2 px-3 py-3 sm:px-4',
                        !contactDetailsOpenedFromGroup && 'flex-row-reverse justify-between'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setContactDetailsUser(null)}
                        className="h-9 w-9 inline-flex flex-shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                        aria-label={
                          contactDetailsOpenedFromGroup
                            ? 'Voltar aos dados do grupo'
                            : 'Fechar dados do usuário'
                        }
                        title={
                          contactDetailsOpenedFromGroup
                            ? 'Voltar aos dados do grupo'
                            : 'Fechar'
                        }
                      >
                        {contactDetailsOpenedFromGroup ? (
                          <ChevronLeft size={22} strokeWidth={2} />
                        ) : (
                          <X size={22} strokeWidth={2} />
                        )}
                      </button>
                      <h3 className="text-xl font-semibold leading-snug tracking-tight text-gray-900 dark:text-gray-100 sm:text-lg">
                        Dados do usuário
                      </h3>
                    </div>

                    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3 [&>*]:shrink-0">
                      <CabecalhoDosDados foto={<Avatar user={contactDetailsUser} size="xl" />}>
                        <p className="mt-3 break-words text-2xl font-semibold text-gray-900 dark:text-gray-100">
                          {contactDetailsUser.name}
                        </p>
                        <p className="mt-1 rounded-full bg-gray-100 px-3 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">
                          {contactDetailsUser.employee?.department || 'Contato interno'}
                        </p>

                        {contactDetailsOpenedFromGroup &&
                          currentUser?.id &&
                          String(contactDetailsUser.id) !== String(currentUser.id) && (
                            <button
                              type="button"
                              disabled={openChatMutation.isPending}
                              onClick={() => {
                                openChatMutation.mutate(contactDetailsUser.id);
                                setContactDetailsUser(null);
                                setShowGroupDetails(false);
                              }}
                              className="mt-4 inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              <MessageSquare className="h-4 w-4" />
                              Conversar
                            </button>
                          )}
                      </CabecalhoDosDados>

                      <BlocoDosDados>
                        <InfoDosDados icon={Mail} label="E-mail">
                          <a
                            href={`mailto:${contactDetailsUser.email}`}
                            className="text-blue-600 hover:underline dark:text-blue-400"
                          >
                            {contactDetailsUser.email}
                          </a>
                        </InfoDosDados>
                        {contactDetailsUser.employee?.department && (
                          <InfoDosDados icon={Building2} label="Departamento">
                            {contactDetailsUser.employee.department}
                          </InfoDosDados>
                        )}
                        {contactDetailsUser.employee?.position && (
                          <InfoDosDados icon={Briefcase} label="Cargo">
                            {contactDetailsUser.employee.position}
                          </InfoDosDados>
                        )}
                        {contactDetailsUser.employee?.employeeId && (
                          <InfoDosDados icon={IdCard} label="Matrícula">
                            {contactDetailsUser.employee.employeeId}
                          </InfoDosDados>
                        )}
                      </BlocoDosDados>

                      {activeChat?.chatType === 'DIRECT' && (
                        <>
                          <BlocoDosDados>
                            <BotaoMidia total={totalDeMidia(activeChat.messages ?? [])} onClick={() => setMidiaAberta(true)} />
                            <LinhaDosDados
                              icon={Star}
                              label="Mensagens favoritas"
                              valor={favoritedMessagesInChat.length}
                              onClick={() => setShowStarredMsgSidebar(true)}
                            />
                          </BlocoDosDados>
                          <BlocoDosDados>
                            <LinhaDosDados
                              icon={Search}
                              label="Pesquisar na conversa"
                              onClick={() => {
                                setShowMsgSearch(true);
                                setMsgSearchQuery('');
                              }}
                            />
                            <LinhaDosDados
                              icon={Palette}
                              label="Tema da conversa"
                              onClick={() => setTemaAberto('conversa')}
                            />
                          </BlocoDosDados>
                          <BlocoDosDados>
                            <LinhaDosDados
                              icon={MinusCircle}
                              label="Limpar conversa"
                              perigo
                              disabled={clearConversationForMeMutation.isPending}
                              onClick={limparConversa}
                            />
                            <LinhaDosDados
                              icon={Trash2}
                              label="Apagar conversa"
                              perigo
                              onClick={() => void apagarConversa(activeChat.id)}
                            />
                          </BlocoDosDados>
                        </>
                      )}
                    </div>
                  </aside>
                </>
              )}
            </div>
          )}
        </div>
      )}
      </div>
    </div>

    {menuConversa &&
      createPortal(
        <div
          className="fixed inset-0 z-[200]"
          onClick={() => setMenuConversa(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuConversa(null);
          }}
        >
          <div
            role="menu"
            style={{ left: menuConversa.x, top: menuConversa.y }}
            className="absolute flex w-[232px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-600 dark:bg-gray-800"
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
              onClick={() => alternarFixada(menuConversa.id)}
            >
              {fixadas.includes(menuConversa.id) ? (
                <PinOff size={16} className="shrink-0 text-slate-400" aria-hidden />
              ) : (
                <Pin size={16} className="shrink-0 text-slate-400" aria-hidden />
              )}
              <span>{fixadas.includes(menuConversa.id) ? 'Desafixar conversa' : 'Fixar conversa'}</span>
            </button>
            {(() => {
              const conversa = chats.find((c) => c.id === menuConversa.id);
              const naoLida = Boolean(conversa && (getUnreadCount(conversa) > 0 || marcadasNaoLidas.includes(conversa.id)));
              return (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
                  onClick={() => {
                    if (naoLida) void marcarComoLidas([menuConversa.id]);
                    else {
                      gravarNaoLidas([...marcadasNaoLidas.filter((id) => id !== menuConversa.id), menuConversa.id]);
                      // Marcar a aberta como não lida fecha a conversa, senão ela já sairia de não lida.
                      if (selectedChatId === menuConversa.id) setSelectedChatId(null);
                    }
                  }}
                >
                  {naoLida ? (
                    <CheckCheck size={16} className="shrink-0 text-slate-400" aria-hidden />
                  ) : (
                    <Mail size={16} className="shrink-0 text-slate-400" aria-hidden />
                  )}
                  <span>{naoLida ? 'Marcar como lida' : 'Marcar como não lida'}</span>
                </button>
              );
            })()}
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
              onClick={() => alternarFavorita(menuConversa.id)}
            >
              <Star
                size={16}
                className={clsx(
                  'shrink-0',
                  favoritas.includes(menuConversa.id) ? 'fill-amber-400 text-amber-400' : 'text-slate-400',
                )}
                aria-hidden
              />
              <span>{favoritas.includes(menuConversa.id) ? 'Remover das favoritas' : 'Adicionar às favoritas'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
              onClick={() => (arquivadas.includes(menuConversa.id) ? desarquivar : arquivar)([menuConversa.id])}
            >
              {arquivadas.includes(menuConversa.id) ? (
                <ArchiveRestore size={16} className="shrink-0 text-slate-400" aria-hidden />
              ) : (
                <Archive size={16} className="shrink-0 text-slate-400" aria-hidden />
              )}
              <span>{arquivadas.includes(menuConversa.id) ? 'Desarquivar conversa' : 'Arquivar conversa'}</span>
            </button>
          </div>
        </div>,
        document.body,
      )}

    <Modal
      isOpen={mensagemParaApagar !== null}
      onClose={() => setMensagemParaApagar(null)}
      title="Apagar mensagem?"
      size="sm"
      elevated
    >
      <div className="flex flex-col gap-2">
        {mensagemParaApagar && canEditOrDeleteMessage(mensagemParaApagar, currentUser?.id) && (
          <Button
            type="button"
            variant="error"
            disabled={deleteMessageMutation.isPending || hideMessageForMeMutation.isPending}
            onClick={() => deleteMessageMutation.mutate(mensagemParaApagar.id)}
          >
            Apagar para todos
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={deleteMessageMutation.isPending || hideMessageForMeMutation.isPending}
          onClick={() => mensagemParaApagar && hideMessageForMeMutation.mutate(mensagemParaApagar.id)}
        >
          Apagar para mim
        </Button>
      </div>
    </Modal>

    {acaoNaMensagem?.tipo === 'encaminhar' && (
      <EncaminharModal
        messageId={acaoNaMensagem.mensagem.id}
        conversas={chats.map((c) => ({ id: c.id, nome: getChatDisplayName(c) }))}
        onClose={() => setAcaoNaMensagem(null)}
      />
    )}
    {acaoNaMensagem?.tipo === 'lembrar' && (
      <LembrarModal messageId={acaoNaMensagem.mensagem.id} onClose={() => setAcaoNaMensagem(null)} />
    )}
    {acaoNaMensagem?.tipo === 'tarefa' && (
      <TarefaDaMensagem
        conteudo={acaoNaMensagem.mensagem.content}
        autor={acaoNaMensagem.mensagem.sender?.name || 'Usuário'}
        conversa={activeChat ? getChatDisplayName(activeChat) : 'Conversa'}
        data={acaoNaMensagem.mensagem.createdAt}
        onClose={() => setAcaoNaMensagem(null)}
      />
    )}
    {silenciando && <SilenciarModal chatId={silenciando} onClose={() => setSilenciando(null)} />}
    {agendando && selectedChatId && (
      <AgendarModal
        chatId={selectedChatId}
        topicId={selectedTopicId}
        textoInicial={messageInput}
        onClose={() => setAgendando(false)}
        onAgendada={() => setMessageInput('')}
      />
    )}
    {comunicando && (
      <ComunicadoModal
        onClose={() => setComunicando(false)}
        onEnviar={(text) => {
          if (!selectedChatId) return;
          sendExtraMutation.mutate({
            chatId: selectedChatId,
            content: '',
            extra: { type: 'announcement', text },
            ...(selectedTopicId ? { topicId: selectedTopicId } : {}),
          });
        }}
      />
    )}
    <CriarExtraModal
      tipo={criandoExtra}
      pessoas={users
        .filter((u) => u.id !== currentUser?.id && !isGennecyBotUser(u))
        .map((u) => ({
          id: u.id,
          name: u.name,
          foto: resolveApiMediaUrl(u.profilePhotoUrl ?? null),
          setor: u.employee?.department,
        }))}
      enviando={sendExtraMutation.isPending}
      onClose={() => setCriandoExtra(null)}
      onEnviar={(extra) => {
        if (!selectedChatId) return;
        sendExtraMutation.mutate({
          chatId: selectedChatId,
          content: '',
          extra,
          ...(replyingTo ? { replyToId: replyingTo.id } : {}),
          ...(selectedTopicId ? { topicId: selectedTopicId } : {}),
        });
      }}
    />

    <DadosMensagemModal
      messageId={mensagemParaDados}
      onClose={() => setMensagemParaDados(null)}
      renderAvatar={(pessoa) => <Avatar user={pessoa as UserBasic} />}
    />

    <TemaConversaModal
      isOpen={temaAberto !== null}
      apenasGeral={temaAberto === 'geral'}
      onClose={() => setTemaAberto(null)}
      geral={temaGeral}
      proprio={temaProprio}
      onSalvar={salvarTema}
      onUsarGeral={usarTemaGeral}
    />

    {pdfViewer && (
      <PdfViewerModal
        url={pdfViewer.url}
        fileName={pdfViewer.name}
        onClose={fecharPdfViewer}
        onDownload={() => void downloadAttachmentFile(pdfViewer.url, pdfViewer.name)}
      />
    )}

    {/* ── Lightbox: foto do grupo ────────────────────────────────── */}
    {showGroupAvatarViewer && activeChat && resolveApiMediaUrl(activeChat.groupAvatarUrl) && typeof document !== 'undefined' && createPortal(
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
        onClick={() => setShowGroupAvatarViewer(false)}
      >
        <button
          type="button"
          onClick={() => setShowGroupAvatarViewer(false)}
          className="absolute top-4 right-4 p-2 rounded-full bg-black/50 text-white hover:bg-black/70 transition-colors"
        >
          <X size={22} />
        </button>
        <img
          src={resolveApiMediaUrl(activeChat.groupAvatarUrl)!}
          alt={activeChat.groupName || 'Foto do grupo'}
          className="max-w-[90vw] max-h-[90vh] rounded-2xl object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          referrerPolicy="no-referrer"
        />
      </div>,
      document.body
    )}

    {/* ── Lightbox: imagens das mensagens ─────────────────────────── */}
    {messageImageViewer && typeof document !== 'undefined' && createPortal(
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4"
        onClick={() => setMessageImageViewer(null)}
      >
        <button
          type="button"
          onClick={() => setMessageImageViewer(null)}
          className="absolute top-4 right-4 p-2 rounded-full bg-black/50 text-white hover:bg-black/70 transition-colors"
          title="Fechar"
        >
          <X size={22} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void downloadAttachmentFile(messageImageViewer.src, messageImageViewer.name);
          }}
          className="absolute top-4 right-16 p-2 rounded-full bg-black/50 text-white hover:bg-black/70 transition-colors"
          title="Baixar"
          aria-label="Baixar"
        >
          <Download size={22} />
        </button>
        <img
          src={messageImageViewer.src}
          alt={messageImageViewer.name}
          className="max-w-[92vw] max-h-[80vh] rounded-2xl object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          referrerPolicy="no-referrer"
        />
        {messageImageViewer.lista && (
          <>
            {(
              [
                [-1, ChevronLeft, 'left-4', 'Foto anterior'],
                [1, ChevronRight, 'right-4', 'Próxima foto'],
              ] as const
            ).map(([passo, Seta, lado, rotulo]) => (
              <button
                key={passo}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  passarFoto(passo);
                }}
                className={clsx('absolute top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70', lado)}
                title={rotulo}
              >
                <Seta size={24} />
              </button>
            ))}
            <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-sm text-white">
              {messageImageViewer.lista.findIndex((f) => f.src === messageImageViewer.src) + 1} de {messageImageViewer.lista.length}
            </span>
          </>
        )}
      </div>,
      document.body
    )}

    {/* ── Modal Novo Grupo ──────────────────────────────────────── */}
    {showNewGroupModal && typeof document !== 'undefined' && createPortal(
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
        style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
        onMouseDown={(e) => { if (e.target === e.currentTarget) closeNewGroupModal(); }}
      >
        <div className="relative w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[90dvh]">

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
            <div className="flex items-center gap-3">
              {newGroupModalStep === 2 && (
                <button
                  aria-label="Voltar"
                  onClick={() => setNewGroupModalStep(1)}
                  className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-colors"
                >
                  <ChevronLeft size={18} />
                </button>
              )}
              <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                {newGroupModalStep === 1 ? 'Adicionar participantes' : 'Novo grupo'}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {/* step indicator */}
              <span className="text-xs text-gray-400 dark:text-gray-500 font-medium">{newGroupModalStep}/2</span>
              <button
                onClick={closeNewGroupModal}
                className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* ── Etapa 2: foto, nome, descrição ── */}
          {newGroupModalStep === 2 && (
            <div className="flex-1 overflow-y-auto px-6 py-6 space-y-5">

              {/* Foto do grupo */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => newGroupPhotoInputRef.current?.click()}
                  className="relative group focus:outline-none"
                >
                  <div className="w-24 h-24 rounded-full bg-gray-100 dark:bg-gray-800 border-2 border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center overflow-hidden transition-colors group-hover:border-red-400">
                    {newGroupPhotoPreview ? (
                      <img src={newGroupPhotoPreview ?? undefined} alt="Foto do grupo" className="w-full h-full object-cover" />
                    ) : (
                      <Camera size={30} className="text-gray-400 dark:text-gray-500" />
                    )}
                  </div>
                  <div className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-red-600 flex items-center justify-center shadow border-2 border-white dark:border-gray-900 group-hover:bg-red-500 transition-colors">
                    <Camera size={14} className="text-white" />
                  </div>
                </button>
                <input
                  ref={newGroupPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setGroupPhotoCrop({
                      imageSrc: URL.createObjectURL(file),
                      intent: { kind: 'new-group' },
                    });
                    e.target.value = '';
                  }}
                />
              </div>
              {newGroupPhotoPreview && (
                <div className="flex justify-center -mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewGroupPhotoFile(null);
                      setNewGroupPhotoPreview((prev) => {
                        if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
                        return null;
                      });
                    }}
                    className="text-xs text-red-500 hover:underline"
                  >
                    Remover foto
                  </button>
                </div>
              )}

              {/* Nome */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1.5">
                  Nome do grupo <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Digite o nome do grupo"
                  maxLength={100}
                  className="w-full px-4 py-2.5 text-sm rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 border border-transparent focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500/50"
                />
              </div>

              {/* Descrição */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1.5">
                  Descrição
                </label>
                <textarea
                  value={newGroupDescription}
                  onChange={(e) => setNewGroupDescription(e.target.value)}
                  placeholder="Sobre o grupo..."
                  maxLength={500}
                  rows={3}
                  className="new-group-modal-field"
                />
              </div>
            </div>
          )}

          {/* ── Etapa 1: participantes ── */}
          {newGroupModalStep === 1 && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Chips dos selecionados */}
              {groupMembers.length > 0 && (
                <div className="px-4 pt-3 pb-2 flex flex-wrap gap-1.5 border-b border-gray-100 dark:border-gray-800 shrink-0">
                  {groupMembers.map((mid) => {
                    const u = users.find(x => x.id === mid);
                    if (!u) return null;
                    return (
                      <span key={mid} className="flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-xs font-medium border border-red-200 dark:border-red-700/50">
                        {u.name.split(' ')[0]}
                        <button onClick={() => toggleGroupMember(mid)} className="hover:text-red-900 dark:hover:text-red-100">
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Busca */}
              <div className="px-4 py-2 shrink-0">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Buscar pessoa..."
                    value={newGroupMemberSearch}
                    onChange={(e) => setNewGroupMemberSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 border border-transparent focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>
              </div>

              {/* Lista de usuários */}
              <div className="flex-1 overflow-y-auto">
                {users
                  .filter(u => {
                    if (!newGroupMemberSearch.trim()) return true;
                    return (
                      textMatchesSearch(u.name, newGroupMemberSearch) ||
                      textMatchesSearch(u.email, newGroupMemberSearch)
                    );
                  })
                  .map((u) => {
                    const selected = groupMembers.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleGroupMember(u.id)}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left"
                      >
                        <Avatar user={u} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{u.name}</p>
                          {u.employee && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{u.employee.department}</p>
                          )}
                        </div>
                        <div
                          className={clsx(
                            'shrink-0 h-[18px] w-[18px] rounded border flex items-center justify-center transition-colors',
                            selected
                              ? 'border-red-600 bg-red-600 dark:border-red-500 dark:bg-red-500'
                              : 'border-gray-300 bg-white dark:border-gray-500 dark:bg-gray-800'
                          )}
                        >
                          {selected && (
                            <svg className="h-2.5 w-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="px-5 py-4 border-t border-gray-200 dark:border-gray-700 shrink-0 flex items-center justify-between gap-3">
            {newGroupModalStep === 1 ? (
              <>
                <button
                  type="button"
                  onClick={closeNewGroupModal}
                  className="px-4 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                >
                  Cancelar
                </button>
                <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">{groupMembers.length} selecionado(s)</span>
                <button
                  type="button"
                  onClick={() => {
                    if (groupMembers.length === 0) {
                      toast.error('Selecione ao menos 1 participante');
                      return;
                    }
                    setNewGroupModalStep(2);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-xl bg-red-600 hover:bg-red-700 text-white font-medium transition-colors"
                >
                  Próximo
                  <ChevronRight size={16} />
                </button>
              </>
            ) : (
              <>
                <span className="text-xs text-gray-500 dark:text-gray-400">{groupMembers.length} selecionado(s)</span>
                <button
                  type="button"
                  onClick={handleCreateGroup}
                  disabled={createGroupMutation.isPending}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium transition-colors"
                >
                  {createGroupMutation.isPending ? (
                    <><Loader2 size={14} className="animate-spin" /> Criando...</>
                  ) : (
                    'Criar grupo'
                  )}
                </button>
              </>
            )}
          </div>

        </div>
      </div>,
      document.body
    )}

    {groupPhotoCrop && (
      <CircularPhotoCropModal
        open
        imageSrc={groupPhotoCrop.imageSrc}
        onClose={closeGroupPhotoCrop}
        onConfirm={handleGroupPhotoCropConfirm}
        onPickReplacement={handleGroupPhotoReplaceSource}
      />
    )}

    </>
  );
}
