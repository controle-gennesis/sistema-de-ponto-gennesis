'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { MainLayout } from '@/components/layout/MainLayout';
import {
  MessageSquare,
  Phone,
  Clock,
  Paperclip,
  Loader2,
  Mic,
  Check,
  Pause,
  Play,
  ArrowLeft,
  Trash2,
  PhoneOff,
  HelpCircle,
  Download,
  Eye,
  X,
  Search,
  Inbox,
  UserCheck,
  Undo2,
  CheckCheck,
  Send,
  Lock,
  Hand,
  Plus,
  Smile,
} from 'lucide-react';
import { Loading } from '@/components/ui/Loading';
import { useAudioRecorder } from '@/hooks/useAudioRecorder';
import { TabCountBadge } from '@/components/ui/TabCountBadge';
import api from '@/lib/api';
import { absoluteUploadUrl } from '@/lib/apiOrigin';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { format, isSameDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';

interface ConversationSummary {
  id: string;
  phone: string;
  name?: string | null;
  requesterCpf?: string | null;
  requesterPhotoUrl?: string | null;
  flowStatus: string;
  status: string;
  medicalCertificateStatus?: string | null;
  attendantRequested?: boolean;
  attendantInProgress?: boolean;
  /** True após encerrar atendimento humano (persistido no payload). */
  attendantHandoffEver?: boolean;
  /** Quem assumiu o atendimento (null enquanto está na fila). */
  attendantUserId?: string | null;
  attendantName?: string | null;
  attendantRequestedAt?: string | null;
  attendantInProgressAt?: string | null;
  attendantEndedAt?: string | null;
  supportTicketNumber?: number | null;
  /** 'user' = a pessoa falou por último (aguarda resposta); 'assistant' = respondemos. */
  lastMessageRole?: string | null;
  updatedAt: string;
  createdAt: string;
  messageCount: number;
  submissionCount: number;
  lastMessage: string | null;
  lastMessageAt: string | null;
}

interface Message {
  id: string;
  role: string;
  content: string;
  mediaUrl?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  deliveryStatus?: string | null;
  createdAt: string;
}

interface Submission {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  fileUrl?: string | null;
  fileName?: string | null;
  status: string;
  medicalCertificateId?: string | null;
  createdAt: string;
}

interface ConversationDetail {
  id: string;
  phone: string;
  flowStatus: string;
  currentStep: string | null;
  status: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
  submissions: Submission[];
}

interface SupportTicketSummary {
  id: string;
  displayNumber: number;
  category: string;
  status: string;
  channel: string;
  subject: string;
  description: string;
  moduleHint: string | null;
  requesterName: string | null;
  requesterPhone: string | null;
  requesterCpf: string | null;
  whatsAppConversationId: string | null;
  resolutionNote: string | null;
  createdAt: string;
  requester?: { name: string; email: string } | null;
}

type QueueItem =
  | { kind: 'whatsapp'; data: ConversationSummary }
  | { kind: 'support'; data: SupportTicketSummary };

type Aba = 'aguardando' | 'andamento' | 'encerradas';

const SUPPORT_CATEGORY_LABELS: Record<string, string> = {
  PASSWORD_RESET: 'Senha / acesso',
  SYSTEM_ERROR: 'Erro no sistema',
  PERMISSION: 'Permissão / menu',
  OTHER: 'Outro',
};

const SUPPORT_CHANNEL_LABELS: Record<string, string> = {
  GENNECY_CHAT: 'Gennecy (chat)',
  WHATSAPP: 'WhatsApp',
  WEB: 'Web',
};

const ATESTADO_FLOW_STEPS = [
  'ATESTADO_ASK_FOR_WHOM',
  'ATESTADO_ASK_PERSON_NAME',
  'ATESTADO_ASK_REQUESTER_SECTOR',
  'ATESTADO_ASK_COST_CENTER',
  'ATESTADO_ASK_TYPE',
  'ATESTADO_ASK_OTHER_TYPE',
  'ATESTADO_ASK_START_DATE',
  'ATESTADO_ASK_END_DATE',
  'ATESTADO_ASK_DAYS',
  'ATESTADO_ASK_FILE',
  'ATESTADO_COMPLETE',
];

const AVATAR_CORES = [
  'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
  'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
];

const RESPOSTAS_RAPIDAS = [
  'Olá! Já estou verificando e te retorno em instantes.',
  'Pode me enviar o atestado em foto ou PDF, por favor?',
  'Pode me confirmar seu nome completo e o contrato em que trabalha?',
  'Já encaminhei para o setor responsável.',
  'Consegui resolver. Posso te ajudar em mais alguma coisa?',
];

/** Assunto da conversa, para quem vai atender saber do que se trata antes de abrir. */
function motivoDaConversa(c: ConversationSummary | null | undefined): string | null {
  if (!c) return null;
  if (c.supportTicketNumber) return `Chamado Gennecy #${c.supportTicketNumber}`;
  if (
    c.submissionCount > 0 ||
    !!c.medicalCertificateStatus ||
    ATESTADO_FLOW_STEPS.includes((c.flowStatus || '').toUpperCase())
  ) {
    return 'Atestado';
  }
  if ((c.flowStatus || '').toUpperCase() === 'DUVIDAS') return 'Dúvida';
  return null;
}

function tocarAviso() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const nota = (freq: number, inicio: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + inicio);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + inicio + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + 0.3);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + inicio);
      o.stop(ctx.currentTime + inicio + 0.32);
    };
    nota(880, 0);
    nota(1175, 0.18);
    window.setTimeout(() => void ctx.close(), 900);
  } catch {
    /* navegador pode bloquear áudio antes da primeira interação */
  }
}

function formatMinutos(min: number | null): string {
  if (min === null) return '—';
  if (min < 1) return '< 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const MIN_LISTA = 380;
const LISTA_PADRAO = 380;
const MIN_CONVERSA = 480;
const LARGURA_LISTA_KEY = 'central-largura-lista-v2';
const EMOJIS = ['👍', '😀', '😂', '❤️', '🔥', '👏', '🎉', '😮', '😢', '🙏', '✅', '👋'];

function formatPhone(phone: string) {
  const n = phone.replace(/\D/g, '');
  if (n.length === 13 && n.startsWith('55')) return formatPhone(n.slice(2));
  if (n.length === 11) return n.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (n.length === 10) return n.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return phone;
}

function getFileHref(url: string | null | undefined): string {
  if (!url) return '#';
  return absoluteUploadUrl(url) || '#';
}

function getAtestadoFilePreviewKind(fileName: string | null | undefined): 'image' | 'pdf' | 'other' {
  const n = (fileName || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(n)) return 'image';
  return 'other';
}

function minutosDesde(iso: string | null | undefined, agora: number): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((agora - t) / 60000));
}

function textoTempo(min: number | null): string {
  if (min === null) return '';
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (!/[a-zA-ZÀ-ÿ]/.test(partes[0])) return '#';
  const a = partes[0][0] ?? '';
  const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (a + b).toUpperCase();
}

function corAvatar(chave: string): string {
  let h = 0;
  for (let i = 0; i < chave.length; i++) h = (h * 31 + chave.charCodeAt(i)) >>> 0;
  return AVATAR_CORES[h % AVATAR_CORES.length];
}

function Avatar({
  nome,
  chave,
  size = 'md',
  fotoUrl
}: {
  nome: string;
  chave: string;
  size?: 'md' | 'lg' | 'xl';
  fotoUrl?: string | null;
}) {
  const foto = resolveApiMediaUrl(fotoUrl);
  const dim = size === 'xl' ? 'h-12 w-12' : size === 'lg' ? 'h-11 w-11' : 'h-10 w-10';
  if (foto) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={foto} alt={nome} className={`shrink-0 rounded-full object-cover ${dim}`} />;
  }
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${corAvatar(chave)} ${
        size === 'xl' ? 'h-12 w-12 text-base' : size === 'lg' ? 'h-11 w-11 text-base' : 'h-10 w-10 text-sm'
      }`}
    >
      {iniciais(nome)}
    </span>
  );
}

function mensagemDeErro(err: unknown, padrao: string): string {
  const e = err as { response?: { data?: { message?: string; error?: string } } };
  return e?.response?.data?.message || e?.response?.data?.error || padrao;
}

/** Tipo do arquivo da mensagem; mensagens antigas do cliente não guardaram o mimeType, então deduz pela extensão. */
function mimeDe(m: { mimeType?: string | null; fileName?: string | null; mediaUrl?: string | null }): string {
  if (m.mimeType) return m.mimeType.toLowerCase();
  const ext = ((m.fileName || m.mediaUrl || '').split('?')[0].split('.').pop() || '').toLowerCase();
  const mapa: Record<string, string> = {
    ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', amr: 'audio/amr', wav: 'audio/wav',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif'
  };
  return mapa[ext] || '';
}

/** Texto da mensagem sem o marcador interno "[Arquivo enviado]" quando há arquivo. */
function textoDe(m: { content: string; mediaUrl?: string | null }): string {
  return m.mediaUrl && m.content === '[Arquivo enviado]' ? '' : m.content;
}

/** Tique de envio: ✓ enviada, ✓✓ entregue, ✓✓ azul lida. */
function Ticks({ status, className = '' }: { status?: string | null; className?: string }) {
  if (status === 'pending') return <Clock className={`h-3 w-3 text-white/80 ${className}`} aria-label="Enviando" />;
  if (status === 'failed') return <span className={`text-[11px] font-semibold text-amber-200 ${className}`}>!</span>;
  const lida = status === 'read';
  const dupla = status === 'delivered' || lida;
  const Icone = dupla ? CheckCheck : Check;
  return <Icone className={`h-3.5 w-3.5 ${lida ? 'text-sky-300' : 'text-white/80'} ${className}`} aria-label={lida ? 'Lida' : dupla ? 'Entregue' : 'Enviada'} />;
}

function AudioMensagem({
  src,
  doCliente,
  hora,
  status
}: {
  src: string;
  doCliente: boolean;
  hora: string;
  status?: string | null;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [tocando, setTocando] = useState(false);
  const [atual, setAtual] = useState(0);
  const [dur, setDur] = useState(0);
  const barras = useMemo(() => {
    let h = 7;
    for (const ch of src) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return Array.from({ length: 34 }, () => {
      h = (h * 1664525 + 1013904223) >>> 0;
      return 25 + ((h >>> 8) % 75);
    });
  }, [src]);
  const progresso = dur > 0 ? Math.min(1, atual / dur) : 0;
  const fmt = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  const alternar = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  const buscar = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = ref.current;
    if (!a || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  return (
    <div className="flex w-[260px] max-w-full items-center gap-3 py-1">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        ref={ref}
        preload="metadata"
        src={src}
        onLoadedMetadata={(e) => setDur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onDurationChange={(e) => setDur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={(e) => setAtual(e.currentTarget.currentTime)}
        onPlay={() => setTocando(true)}
        onPause={() => setTocando(false)}
        onEnded={() => {
          setTocando(false);
          setAtual(0);
        }}
      />
      <button
        type="button"
        onClick={alternar}
        aria-label={tocando ? 'Pausar' : 'Reproduzir'}
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
          doCliente ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-white text-red-600 hover:bg-white/90'
        }`}
      >
        {tocando ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="ml-0.5 h-5 w-5" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex h-8 cursor-pointer items-center gap-[2px]" onClick={buscar}>
          {barras.map((alt, i) => {
            const tocada = (i + 0.5) / barras.length <= progresso;
            return (
              <span
                key={i}
                style={{ height: `${alt}%` }}
                className={`w-[3px] flex-1 rounded-full ${
                  tocada
                    ? doCliente
                      ? 'bg-red-600'
                      : 'bg-white'
                    : doCliente
                      ? 'bg-gray-300 dark:bg-gray-600'
                      : 'bg-white/45'
                }`}
              />
            );
          })}
        </div>
        <div
          className={`mt-0.5 flex items-center justify-between text-[11px] leading-none ${
            doCliente ? 'text-gray-500 dark:text-gray-400' : 'text-white/80'
          }`}
        >
          <span>{fmt(tocando || atual > 0 ? atual : dur)}</span>
          <span className="inline-flex items-center gap-1">
            {hora}
            {!doCliente && <Ticks status={status} />}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Prévia da conversa na lista: segue a mesma regra da tela do chat. Respostas automáticas do bot e o que
 * veio antes de pedir atendente não contam; sem nada visível aparece "Nenhuma mensagem ainda.".
 */
function previaCentral(c: ConversationSummary): { texto: string; voce: boolean } {
  const vazio = { texto: 'Nenhuma mensagem ainda.', voce: false };
  if (!c.lastMessage) return vazio;
  const quando = c.lastMessageAt ? new Date(c.lastMessageAt).getTime() : NaN;
  const inicio = c.attendantRequestedAt ? new Date(c.attendantRequestedAt).getTime() : NaN;
  const assumido = c.attendantInProgressAt ? new Date(c.attendantInProgressAt).getTime() : NaN;
  if (c.lastMessageRole === 'assistant') {
    if (!Number.isFinite(assumido) || !Number.isFinite(quando) || quando < assumido) return vazio;
    return { texto: c.lastMessage, voce: true };
  }
  if (Number.isFinite(inicio) && Number.isFinite(quando) && quando < inicio) return vazio;
  return { texto: c.lastMessage, voce: false };
}

function ListaMensagens({
  messages,
  messagesEndRef,
  clientDisplayName,
  onPreviewAttachment,
  onDownloadAttachment,
}: {
  messages: Message[];
  messagesEndRef: React.Ref<HTMLDivElement>;
  clientDisplayName: string;
  onPreviewAttachment: (url: string, fileName: string | null | undefined) => void;
  onDownloadAttachment: (url: string, fileName: string | null | undefined) => void;
}) {
  const userLabel = clientDisplayName?.trim() || 'Cliente';
  // Links assinados mudam a cada atualização da lista; manter o primeiro evita o áudio/imagem recarregar.
  const urlsRef = useRef<Map<string, string>>(new Map());
  const urlEstavel = (id: string, url: string) => {
    const guardada = urlsRef.current.get(id);
    if (guardada) return guardada;
    urlsRef.current.set(id, url);
    return url;
  };

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-sm text-gray-500 dark:text-gray-400">
        Nenhuma mensagem ainda.
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-transparent p-4">
      {messages.map((m, idx) => {
        const doCliente = m.role === 'user';
        const dia = new Date(m.createdAt);
        const novoDia = idx === 0 || !isSameDay(dia, new Date(messages[idx - 1].createdAt));
        const primeira = novoDia || messages[idx - 1].role !== m.role;
        const ehImg = mimeDe(m).startsWith('image/') && !!m.mediaUrl;
        const ehAudio = mimeDe(m).startsWith('audio/') && !!m.mediaUrl;
        const texto = textoDe(m).trim();
        const hora = format(dia, 'HH:mm', { locale: ptBR });
        return (
          <React.Fragment key={m.id}>
          {novoDia && (
            <div className="flex justify-center py-2">
              <span className="rounded-lg bg-white px-4 py-1 text-sm text-gray-700 shadow-sm dark:bg-gray-800 dark:text-gray-200">
                {format(dia, "EEEE, dd 'de' MMMM", { locale: ptBR })}
              </span>
            </div>
          )}
          <div className={`flex ${doCliente ? 'justify-start' : 'justify-end'} ${idx === 0 || novoDia ? '' : primeira ? 'mt-3' : 'mt-1'}`}>
            <div
              className={`relative ${
                ehImg
                  ? `w-[320px] max-w-[85%] p-0 ${doCliente ? 'text-gray-900 dark:text-gray-100' : 'text-white'}`
                  : `rounded-lg px-3.5 py-2 shadow-sm max-w-[85%] sm:max-w-[70%] ${
                      doCliente
                        ? `bg-white text-gray-900 dark:bg-gray-800 dark:text-gray-100 ${primeira ? 'rounded-tl-none' : ''}`
                        : `bg-red-600 text-white dark:bg-red-500 ${primeira ? 'rounded-tr-none' : ''}`
                    }`
              }`}
            >
              {/* Pontinha estilo WhatsApp no canto superior */}
              {primeira && (
              <svg
                aria-hidden
                viewBox="0 0 8 12"
                className={`absolute top-0 h-3 w-2 ${
                  doCliente ? '-left-2 fill-white dark:fill-gray-800' : '-right-2 fill-red-600 dark:fill-red-500'
                }`}
              >
                <path d={doCliente ? 'M8 0 L8 12 L0 0 Z' : 'M0 0 L0 12 L8 0 Z'} />
              </svg>
              )}
              <div
                className={
                  ehImg
                    ? `overflow-hidden rounded-lg shadow-sm ${
                        doCliente
                          ? `bg-white dark:bg-gray-800 ${primeira ? 'rounded-tl-none' : ''}`
                          : `bg-red-600 dark:bg-red-500 ${primeira ? 'rounded-tr-none' : ''}`
                      }`
                    : 'contents'
                }
              >
              {ehImg && (
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={urlEstavel(m.id, absoluteUploadUrl(m.mediaUrl!))}
                    alt={m.fileName || 'Imagem'}
                    onClick={() => onPreviewAttachment(m.mediaUrl!, m.fileName)}
                    className={`block max-h-96 w-full cursor-zoom-in object-cover`}
                  />
                  {!texto && (
                    <>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />
                      <span className="absolute bottom-1.5 right-2.5 inline-flex items-center gap-1 text-[11px] leading-none text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.8)]">
                        {hora}
                        {!doCliente && <Ticks status={m.deliveryStatus} />}
                      </span>
                    </>
                  )}
                </div>
              )}
              {ehAudio && <AudioMensagem src={urlEstavel(m.id, absoluteUploadUrl(m.mediaUrl!))} doCliente={doCliente} hora={hora} status={m.deliveryStatus} />}
              {!ehAudio && texto && (
                <p className={`whitespace-pre-wrap break-words text-sm ${ehImg ? 'px-3.5 py-2' : ''}`}>
                  {textoDe(m)}
                  <span
                    className={`float-right ml-3 mt-2 inline-flex items-center gap-1 text-[11px] leading-none ${doCliente ? 'text-gray-500 dark:text-gray-400' : 'text-white/80'}`}
                  >
                    {hora}
                    {!doCliente && <Ticks status={m.deliveryStatus} />}
                  </span>
                </p>
              )}
              </div>
              {!ehAudio && !ehImg && !texto && (
                <span
                  className={`flex items-center justify-end gap-1 text-[11px] leading-none ${doCliente ? 'text-gray-500 dark:text-gray-400' : 'text-white/80'}`}
                >
                  {hora}
                  {!doCliente && <Ticks status={m.deliveryStatus} />}
                </span>
              )}
              {!ehAudio && !ehImg && (m.mediaUrl || m.content === '[Arquivo enviado]') && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {m.mediaUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onPreviewAttachment(m.mediaUrl!, m.fileName)}
                        title="Ver arquivo"
                        aria-label="Ver arquivo"
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                          doCliente
                            ? 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
                            : 'border-white/40 text-white hover:bg-white/15'
                        }`}
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadAttachment(m.mediaUrl!, m.fileName)}
                        title="Baixar arquivo"
                        aria-label="Baixar arquivo"
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                          doCliente
                            ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/25'
                            : 'text-white hover:bg-white/15'
                        }`}
                      >
                        <Download className="h-5 w-5" />
                      </button>
                      <span className="max-w-[12rem] truncate text-xs opacity-80">{m.fileName || 'Anexo'}</span>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs opacity-80">
                      <Paperclip className="h-3 w-3" />
                      {m.fileName || 'Arquivo enviado'}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          </React.Fragment>
        );
      })}
      <div ref={messagesEndRef} />
    </div>
  );
}

function ConversasWhatsAppPageContent() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSupportId, setSelectedSupportId] = useState<string | null>(null);
  const [supportResolutionNote, setSupportResolutionNote] = useState('');
  const [replyText, setReplyText] = useState('');
  const [isSending, setIsSending] = useState(false);
  // Mensagens que já aparecem na tela enquanto o servidor ainda está enviando.
  const [pendentes, setPendentes] = useState<(Message & { convId: string })[]>([]);
  const filaEnvioRef = useRef<Promise<void>>(Promise.resolve());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [aba, setAba] = useState<Aba>('aguardando');
  const [busca, setBusca] = useState('');
  const [acaoEmCurso, setAcaoEmCurso] = useState<string | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const [larguraLista, setLarguraLista] = useState(LISTA_PADRAO);
  const [redimensionando, setRedimensionando] = useState(false);
  const [menuAberto, setMenuAberto] = useState<'respostas' | 'emoji' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const filaIdsRef = useRef<Set<string> | null>(null);
  const [filePreview, setFilePreview] = useState<{
    href: string;
    fileName: string | null;
    kind: 'image' | 'pdf' | 'other';
  } | null>(null);

  const { data: statsData } = useQuery({
    queryKey: ['central-atendimentos-stats'],
    queryFn: async () => {
      const res = await api.get('/whatsapp/central-stats');
      const n = Number(res.data?.data?.averageWaitMinutes);
      return Number.isFinite(n) ? n : null;
    },
    refetchInterval: 60_000,
    staleTime: 30_000
  });

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });
  const meuId: string | null = userData?.data?.id ?? null;

  const { data: listData, isLoading: loadingList } = useQuery({
    queryKey: ['whatsapp-conversations'],
    queryFn: async () => {
      const res = await api.get('/whatsapp/conversations');
      return res.data;
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: () => {
      if (typeof document === 'undefined') return false;
      return document.hidden ? false : 2000;
    },
  });

  const { data: supportListData, isLoading: loadingSupport } = useQuery({
    queryKey: ['support-tickets-central'],
    queryFn: async () => {
      const res = await api.get('/support-tickets');
      return (res.data?.data ?? []) as SupportTicketSummary[];
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: () => {
      if (typeof document === 'undefined') return false;
      return document.hidden ? false : 5000;
    },
  });

  const { data: detailData, isLoading: loadingDetail } = useQuery({
    queryKey: ['whatsapp-conversation', selectedId],
    queryFn: async () => {
      if (!selectedId) return null;
      const res = await api.get(`/whatsapp/conversations/${selectedId}`);
      return res.data;
    },
    enabled: !!selectedId && !selectedSupportId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      if (typeof document !== 'undefined' && document.hidden) return false;
      const body = query.state.data as { data?: ConversationDetail } | undefined;
      const status = body?.data?.status;
      if (status === undefined || status === 'PENDING') return 2000;
      return false;
    },
  });

  // Relógio para "há X min" e destaque de quem espera há mais tempo.
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    window.location.href = '/auth/login';
  };

  const conversations: ConversationSummary[] = useMemo(() => listData?.data ?? [], [listData]);
  const supportTickets: SupportTicketSummary[] = useMemo(() => supportListData ?? [], [supportListData]);

  /** Chamados Gennecy/chat sem conversa WhatsApp duplicada na fila. */
  const supportOnlyTickets = useMemo(() => {
    const waIds = new Set(conversations.map((c) => c.id));
    return supportTickets.filter((t) => !t.whatsAppConversationId || !waIds.has(t.whatsAppConversationId));
  }, [conversations, supportTickets]);

  const isAtestado = (c: ConversationSummary) =>
    ATESTADO_FLOW_STEPS.includes((c.flowStatus || '').toUpperCase()) ||
    c.submissionCount > 0 ||
    !!c.medicalCertificateStatus;
  /** Fluxo de atestado puro (bot): só entra na Central se a pessoa pediu atendente. */
  const isOnlyAtestadoQueue = (c: ConversationSummary) =>
    isAtestado(c) && !c.attendantRequested && !c.attendantInProgress;

  const sinceOf = (c: ConversationSummary) => c.attendantRequestedAt ?? c.lastMessageAt ?? c.updatedAt;

  const { aguardando, andamento, encerradas } = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = termo.replace(/\D/g, '');
    const passaBusca = (item: QueueItem) => {
      if (!termo) return true;
      if (item.kind === 'whatsapp') {
        const c = item.data;
        return (
          (c.name || '').toLowerCase().includes(termo) ||
          (c.lastMessage || '').toLowerCase().includes(termo) ||
          (c.attendantName || '').toLowerCase().includes(termo) ||
          (digitos.length >= 3 && c.phone.replace(/\D/g, '').includes(digitos))
        );
      }
      const t = item.data;
      return (
        (t.requester?.name || t.requesterName || '').toLowerCase().includes(termo) ||
        t.description.toLowerCase().includes(termo) ||
        String(t.displayNumber).includes(termo)
      );
    };

    const wa = (f: (c: ConversationSummary) => boolean): QueueItem[] =>
      conversations.filter(f).map((c) => ({ kind: 'whatsapp' as const, data: c }));
    const sp = (f: (t: SupportTicketSummary) => boolean): QueueItem[] =>
      supportOnlyTickets.filter(f).map((t) => ({ kind: 'support' as const, data: t }));

    const tempoItem = (i: QueueItem) =>
      new Date(i.kind === 'whatsapp' ? sinceOf(i.data) : i.data.createdAt).getTime();

    // Fila: quem espera há mais tempo aparece primeiro.
    const ag = [
      ...wa((c) => !isOnlyAtestadoQueue(c) && c.status === 'PENDING' && !!c.attendantRequested && !c.attendantInProgress),
      ...sp((t) => t.status === 'OPEN'),
    ]
      .filter(passaBusca)
      .sort((a, b) => tempoItem(a) - tempoItem(b));

    const an = [
      ...wa((c) => !isOnlyAtestadoQueue(c) && c.status === 'PENDING' && !!c.attendantInProgress),
      ...sp((t) => t.status === 'IN_PROGRESS'),
    ]
      .filter(passaBusca)
      .sort((a, b) => {
        const ta = a.kind === 'whatsapp' ? a.data.lastMessageAt ?? a.data.updatedAt : a.data.createdAt;
        const tb = b.kind === 'whatsapp' ? b.data.lastMessageAt ?? b.data.updatedAt : b.data.createdAt;
        return new Date(tb).getTime() - new Date(ta).getTime();
      });

    const en = [
      ...wa(
        (c) =>
          (c.status === 'COMPLETED' || c.status === 'CANCELLED') &&
          // Só as que realmente pediram atendente (Central), não todo chat do bot.
          !!(c.attendantRequestedAt || c.attendantInProgressAt || c.attendantHandoffEver),
      ),
      ...sp((t) => t.status === 'RESOLVED' || t.status === 'CLOSED'),
    ]
      .filter(passaBusca)
      .sort((a, b) => {
        const ta = a.kind === 'whatsapp' ? a.data.updatedAt : a.data.createdAt;
        const tb = b.kind === 'whatsapp' ? b.data.updatedAt : b.data.createdAt;
        return new Date(tb).getTime() - new Date(ta).getTime();
      });

    return { aguardando: ag, andamento: an, encerradas: en };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, supportOnlyTickets, busca]);

  const andamentoVisivel = andamento;

  const listaVisivel: QueueItem[] =
    aba === 'aguardando' ? aguardando : aba === 'andamento' ? andamentoVisivel : encerradas;

  const detail: ConversationDetail | null = detailData?.data ?? null;
  const selectedSummary = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );
  const selectedSupport = useMemo(
    () => supportTickets.find((t) => t.id === selectedSupportId) ?? null,
    [supportTickets, selectedSupportId],
  );
  const isLoading = loadingUser || loadingList || loadingSupport;

  // Título da aba do navegador mostra quantos esperam.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const anterior = document.title;
    document.title = aguardando.length > 0 ? `(${aguardando.length}) Central de Atendimentos` : 'Central de Atendimentos';
    return () => {
      document.title = anterior;
    };
  }, [aguardando.length]);

  useEffect(() => {
    setReplyText('');
    setMenuAberto(null);
    gravador.cancel();
    setAnexos([]);
    setConfirmarDescarte(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    try {
      const salvo = Number(window.localStorage.getItem(LARGURA_LISTA_KEY));
      if (Number.isFinite(salvo) && salvo >= MIN_LISTA) setLarguraLista(salvo);
    } catch {
      /* sem localStorage */
    }
  }, []);

  useEffect(() => {
    if (!redimensionando) return;
    let ultima = MIN_LISTA;
    const mover = (e: MouseEvent) => {
      const r = layoutRef.current?.getBoundingClientRect();
      if (!r) return;
      const max = Math.max(MIN_LISTA, r.width - MIN_CONVERSA);
      ultima = Math.min(Math.max(e.clientX - r.left, MIN_LISTA), max);
      setLarguraLista(ultima);
    };
    const soltar = () => {
      setRedimensionando(false);
      try {
        window.localStorage.setItem(LARGURA_LISTA_KEY, String(Math.round(ultima)));
      } catch {
        /* sem localStorage */
      }
    };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', soltar);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [redimensionando]);

  // Fecha o menu de respostas/emojis ao clicar fora.
  useEffect(() => {
    if (!menuAberto) return;
    const fora = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAberto(null);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuAberto]);

  // Ctrl+V em qualquer lugar da conversa anexa o print/arquivo copiado.
  useEffect(() => {
    if (!selectedId) return;
    const onPaste = (e: ClipboardEvent) => {
      const arquivos = Array.from(e.clipboardData?.files ?? []);
      if (arquivos.length === 0) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && alvo.closest('[role="dialog"]')) return;
      if (!podeAnexarRef.current) return;
      e.preventDefault();
      adicionarAnexosRef.current(arquivos);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [selectedId]);

  // Esc fecha o menu aberto ou sai da conversa/chamado selecionado.
  useEffect(() => {
    if (!selectedId && !selectedSupportId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (menuAberto) {
        setMenuAberto(null);
        return;
      }
      setSelectedId(null);
      setSelectedSupportId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedId, selectedSupportId, menuAberto]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [selectedId, detail?.messages?.length]);

  // Conversa selecionada sumiu da lista (removida): limpa a seleção.
  useEffect(() => {
    if (selectedId && conversations.length > 0 && !conversations.some((c) => c.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, conversations]);

  // Pede permissão para notificar o navegador quando a aba estiver em segundo plano.
  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission();
    }
  }, []);

  // Chegou conversa nova na fila: toca um aviso e, com a aba em segundo plano, notifica o navegador.
  useEffect(() => {
    if (isLoading) return;
    const ids = new Set<string>([
      ...conversations
        .filter((c) => !isOnlyAtestadoQueue(c) && c.status === 'PENDING' && !!c.attendantRequested && !c.attendantInProgress)
        .map((c) => `wa:${c.id}`),
      ...supportOnlyTickets.filter((t) => t.status === 'OPEN').map((t) => `sp:${t.id}`),
    ]);
    const anterior = filaIdsRef.current;
    filaIdsRef.current = ids;
    if (anterior === null) return;
    const novos = [...ids].filter((id) => !anterior.has(id));
    if (novos.length === 0) return;
    tocarAviso();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
      try {
        new Notification('Nova solicitação de atendimento pendente', {
          body: novos.length === 1 ? 'Há uma pessoa esperando na fila.' : `Há ${novos.length} pessoas esperando na fila.`,
        });
      } catch {
        /* notificação indisponível */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, supportOnlyTickets, isLoading]);

  /** Resumo do dia, mostrado quando nenhuma conversa está aberta. */
  const resumoDia = useMemo(() => {
    const ini = new Date();
    ini.setHours(0, 0, 0, 0);
    const t0 = ini.getTime();
    const hoje = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() >= t0;
    const naFila =
      conversations.filter(
        (c) => !isOnlyAtestadoQueue(c) && c.status === 'PENDING' && !!c.attendantRequested && !c.attendantInProgress,
      ).length + supportOnlyTickets.filter((t) => t.status === 'OPEN').length;
    const emAtendimento = conversations.filter(
      (c) => !isOnlyAtestadoQueue(c) && c.status === 'PENDING' && !!c.attendantInProgress,
    );
    const atendidas = conversations.filter((c) => c.status !== 'PENDING' && hoje(c.attendantEndedAt)).length;
    const esperas = conversations
      .filter((c) => c.attendantRequestedAt && c.attendantInProgressAt && hoje(c.attendantInProgressAt))
      .map((c) => (new Date(c.attendantInProgressAt!).getTime() - new Date(c.attendantRequestedAt!).getTime()) / 60000)
      .filter((m) => m >= 0);
    const media = esperas.length ? Math.round(esperas.reduce((a, b) => a + b, 0) / esperas.length) : null;
    const porPessoa = new Map<string, number>();
    emAtendimento.forEach((c) => {
      const nome = c.attendantName || 'Sem responsável';
      porPessoa.set(nome, (porPessoa.get(nome) ?? 0) + 1);
    });
    return {
      naFila,
      emAtendimento: emAtendimento.length,
      atendidas,
      media,
      atendentes: [...porPessoa.entries()].sort((a, b) => b[1] - a[1]),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, supportOnlyTickets]);

  const abaDaConversa = (c: ConversationSummary): Aba =>
    c.status === 'PENDING' && !!c.attendantInProgress
      ? 'andamento'
      : c.status === 'PENDING'
        ? 'aguardando'
        : 'encerradas';

  const abaDoChamado = (t: SupportTicketSummary): Aba =>
    t.status === 'IN_PROGRESS' ? 'andamento' : t.status === 'OPEN' ? 'aguardando' : 'encerradas';

  const trocarAba = (nova: Aba) => {
    setAba(nova);
    if (selectedSummary && abaDaConversa(selectedSummary) !== nova) setSelectedId(null);
    if (selectedSupport && abaDoChamado(selectedSupport) !== nova) setSelectedSupportId(null);
  };

  const refrescar = async (id?: string | null) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['whatsapp-conversations'] }),
      queryClient.invalidateQueries({ queryKey: ['central-atendimentos-pending-count'] }),
      queryClient.invalidateQueries({ queryKey: ['support-tickets-central'] }),
      id ? queryClient.invalidateQueries({ queryKey: ['whatsapp-conversation', id] }) : Promise.resolve(),
    ]);
  };

  const abrirConversa = (id: string) => {
    setSelectedId(id);
    setSelectedSupportId(null);
  };

  const abrirDoResumo = (item: QueueItem) => {
    if (item.kind === 'whatsapp') {
      setAba(abaDaConversa(item.data));
      abrirConversa(item.data.id);
    } else {
      setAba(abaDoChamado(item.data));
      abrirChamado(item.data);
    }
  };

  const abrirChamado = (t: SupportTicketSummary) => {
    setSelectedSupportId(t.id);
    setSelectedId(null);
    setSupportResolutionNote(t.resolutionNote || '');
  };

  /** Atender: tira da fila e passa a ser da pessoa (ou assume de outra, com force). */
  const handleAtender = async (id: string, force = false) => {
    setAcaoEmCurso(`claim:${id}`);
    try {
      await api.post(`/whatsapp/conversations/${id}/claim`, force ? { force: true } : {});
      abrirConversa(id);
      setAba('andamento');
      await refrescar(id);
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível assumir o atendimento.'));
      await refrescar(id);
    } finally {
      setAcaoEmCurso(null);
    }
  };

  const handleAssumirDeOutro = async (c: ConversationSummary) => {
    if (!confirm(`${c.attendantName || 'Outra pessoa'} está atendendo esta conversa. Assumir o atendimento?`)) return;
    await handleAtender(c.id, true);
  };

  const handleDevolver = async (id: string) => {
    if (!confirm('Devolver esta conversa para a fila? Outra pessoa poderá atender.')) return;
    setAcaoEmCurso(`release:${id}`);
    try {
      await api.post(`/whatsapp/conversations/${id}/release`);
      setAba('aguardando');
      await refrescar(id);
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível devolver a conversa.'));
    } finally {
      setAcaoEmCurso(null);
    }
  };

  const handleEncerrar = async (id: string) => {
    if (!confirm('Encerrar este atendimento? A pessoa receberá o aviso de encerramento no WhatsApp.')) return;
    setAcaoEmCurso(`end:${id}`);
    try {
      await api.post(`/whatsapp/conversations/${id}/end`);
      setAba('encerradas');
      await refrescar(id);
    } catch (err) {
      alert(mensagemDeErro(err, 'Erro ao encerrar a conversa.'));
    } finally {
      setAcaoEmCurso(null);
    }
  };

  const handleRemover = async (id: string) => {
    if (!confirm('Tem certeza que deseja remover esta conversa? Isso apaga o histórico.')) return;
    try {
      await api.delete(`/whatsapp/conversations/${id}`);
      setSelectedId(null);
      await refrescar();
    } catch {
      alert('Erro ao remover a conversa.');
    }
  };

  const gravador = useAudioRecorder();

  const [anexos, setAnexos] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [anexoIdx, setAnexoIdx] = useState(0);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const previewsAnexos = useMemo(
    () => anexos.map((f) => ({ f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null })),
    [anexos]
  );
  useEffect(() => () => previewsAnexos.forEach((x) => x.url && URL.revokeObjectURL(x.url)), [previewsAnexos]);

  const podeAnexarRef = useRef(false);
  const adicionarAnexosRef = useRef<(l: FileList | File[] | null | undefined) => void>(() => {});
  const adicionarAnexos = (lista: FileList | File[] | null | undefined) => {
    const novos = Array.from(lista ?? []).filter((f) => f.size > 0);
    if (novos.length === 0) return;
    const grandes = novos.filter((f) => f.size > 25 * 1024 * 1024);
    if (grandes.length) alert(`"${grandes[0].name}" passa de 25 MB e não pode ser enviado.`);
    const aceitos = novos.filter((f) => f.size <= 25 * 1024 * 1024);
    if (aceitos.length === 0) return;
    setAnexoIdx(Math.min(anexos.length, 9));
    setAnexos((prev) => [...prev, ...aceitos].slice(0, 10));
    campoRef.current?.focus();
  };
  adicionarAnexosRef.current = adicionarAnexos;

  // Esc com anexos: pede confirmação para descartar, sem sair da conversa.
  useEffect(() => {
    if (anexos.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setConfirmarDescarte((v) => !v);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [anexos.length]);

  const formatarTempo = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const iniciarGravacao = async () => {
    try {
      await gravador.start();
    } catch (err) {
      const nome = (err as { name?: string })?.name;
      alert(
        nome === 'NotAllowedError'
          ? 'Permita o uso do microfone no navegador para gravar áudio.'
          : nome === 'NotFoundError'
            ? 'Nenhum microfone encontrado.'
            : (err as Error)?.message || 'Não foi possível iniciar a gravação.'
      );
    }
  };

  const enviarAudio = async () => {
    if (!selectedId || isSending) return;
    try {
      setIsSending(true);
      const mp3 = await gravador.finish();
      if (!mp3) return;
      const form = new FormData();
      form.append('audio', mp3, 'audio.mp3');
      await api.post(`/whatsapp/conversations/${selectedId}/audio`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000
      });
      await refrescar(selectedId);
    } catch (err) {
      alert(mensagemDeErro(err, 'Erro ao enviar áudio.'));
      await refrescar(selectedId);
    } finally {
      setIsSending(false);
    }
  };

  const handleEnviar = () => {
    if (!selectedId) return;
    const content = replyText.trim();
    const files = anexos;
    if (!content && files.length === 0) return;
    const convId = selectedId;
    const agora = new Date().toISOString();
    const base = Date.now();
    const criados: (Message & { convId: string })[] =
      files.length > 0
        ? files.map((f, i) => ({
            id: `tmp-${base}-${i}`,
            convId,
            role: 'assistant',
            content: i === 0 ? content : '',
            mediaUrl: URL.createObjectURL(f),
            fileName: f.name,
            mimeType: f.type || null,
            createdAt: agora,
            deliveryStatus: 'pending'
          }))
        : [{ id: `tmp-${base}`, convId, role: 'assistant', content, createdAt: agora, deliveryStatus: 'pending' }];
    setPendentes((prev) => [...prev, ...criados]);
    setReplyText('');
    setAnexos([]);
    setAnexoIdx(0);
    setConfirmarDescarte(false);
    if (campoRef.current) campoRef.current.style.height = 'auto';

    const ids = new Set(criados.map((c) => c.id));
    const limpar = () => {
      setPendentes((prev) => prev.filter((p) => !ids.has(p.id)));
      criados.forEach((c) => c.mediaUrl?.startsWith('blob:') && URL.revokeObjectURL(c.mediaUrl));
    };

    // Uma de cada vez, na ordem em que foram escritas.
    filaEnvioRef.current = filaEnvioRef.current.then(async () => {
      try {
        if (files.length > 0) {
          for (let i = 0; i < files.length; i++) {
            const form = new FormData();
            form.append('file', files[i]);
            if (i === 0 && content) form.append('caption', content);
            await api.post(`/whatsapp/conversations/${convId}/attachment`, form, {
              headers: { 'Content-Type': 'multipart/form-data' },
              timeout: 120000
            });
          }
        } else {
          await api.post(`/whatsapp/conversations/${convId}/messages`, { content });
        }
        await queryClient.invalidateQueries({ queryKey: ['whatsapp-conversation', convId] });
        void queryClient.invalidateQueries({ queryKey: ['whatsapp-conversations'] });
      } catch (err) {
        alert(mensagemDeErro(err, 'Erro ao enviar mensagem.'));
        // Devolve o texto/anexos ao campo se a pessoa ainda não escreveu outra coisa.
        setReplyText((prev) => prev || content);
        if (files.length > 0) setAnexos((prev) => (prev.length ? prev : files));
      } finally {
        limpar();
      }
    });
  };

  const atualizarChamado = async (id: string, status: string, resolutionNote?: string) => {
    await api.patch(`/support-tickets/${id}`, { status, resolutionNote });
    await refrescar();
  };

  const openFilePreview = (fileUrl: string | null | undefined, fileName: string | null | undefined) => {
    if (!fileUrl) return;
    const href = getFileHref(fileUrl);
    if (!href || href === '#') return;
    setFilePreview({ href, fileName: fileName ?? null, kind: getAtestadoFilePreviewKind(fileName) });
  };

  const handleDownload = async (url: string | null | undefined, fileName: string | null | undefined) => {
    if (!url) return;
    const href = getFileHref(url);
    if (!href || href === '#') return;
    const safeName = (fileName?.trim() || 'arquivo').replace(/[/\\?%*:|"<>]/g, '-');
    try {
      const res = await fetch(href, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) throw new Error('download failed');
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = safeName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      alert('Não foi possível baixar o arquivo automaticamente. Use “Ver” e salve pelo navegador.');
    }
  };

  const handleDownloadAtestado = async (convId: string, s: Submission) => {
    const safeName = (s.fileName?.trim() || 'atestado').replace(/[/\\?%*:|"<>]/g, '-');
    try {
      const res = await api.get(`/whatsapp/conversations/${convId}/submissions/${s.id}/file`, { responseType: 'blob' });
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = safeName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      alert('Não foi possível baixar o arquivo. Tente “Ver”.');
    }
  };

  useEffect(() => {
    if (!filePreview) return;
    document.body.classList.add('overflow-hidden');
    return () => document.body.classList.remove('overflow-hidden');
  }, [filePreview]);

  // Na Central só aparece a conversa a partir do pedido de atendimento (sem o histórico anterior).
  const mensagensDoServidor = (() => {
    if (!detail) return [] as Message[];
    const p = detail.payload as Record<string, unknown> | null | undefined;
    const inicioRaw =
      (typeof p?.attendantRequestedAt === 'string' && p.attendantRequestedAt) ||
      selectedSummary?.attendantRequestedAt ||
      (typeof p?.attendantFlowStartedAt === 'string' && p.attendantFlowStartedAt) ||
      null;
    const inicio = inicioRaw ? new Date(inicioRaw).getTime() : NaN;
    const assumidoRaw =
      (typeof p?.attendantInProgressAt === 'string' && p.attendantInProgressAt) ||
      selectedSummary?.attendantInProgressAt ||
      null;
    const assumido = assumidoRaw ? new Date(assumidoRaw).getTime() : NaN;
    // Só o que a pessoa escreveu depois de pedir atendente (adiantando o assunto) e, depois que
    // alguém assume, a conversa normal. As respostas automáticas do bot e o CPF não aparecem.
    return detail.messages.filter((m) => {
      const quando = new Date(m.createdAt).getTime();
      if (Number.isFinite(inicio) && quando < inicio) return false;
      if (m.role === 'user') return true;
      return Number.isFinite(assumido) && quando >= assumido;
    });
  })();

  const mensagensVisiveis = (() => {
    const meus = pendentes.filter((p) => p.convId === selectedId);
    if (meus.length === 0) return mensagensDoServidor;
    // Some o rascunho assim que a mensagem real chega na lista.
    const aindaPendentes = meus.filter(
      (p) =>
        !mensagensDoServidor.some(
          (r) =>
            r.role === 'assistant' &&
            (r.content || '').trim() === (p.content || '').trim() &&
            (r.fileName || '') === (p.fileName || '') &&
            new Date(r.createdAt).getTime() >= new Date(p.createdAt).getTime() - 3000
        )
    );
    return [...mensagensDoServidor, ...aindaPendentes];
  })();

  const headerName = (() => {
    if (selectedSummary?.name) return selectedSummary.name;
    const p = detail?.payload as Record<string, unknown> | null | undefined;
    for (const k of ['name', 'requesterName', 'waProfileName']) {
      const v = p?.[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
  })();

  if (loadingUser) {
    return (
      <MainLayout userRole="EMPLOYEE" userName="" onLogout={handleLogout}>
        <Loading message="Carregando..." fullScreen size="lg" />
      </MainLayout>
    );
  }

  const temSelecao = !!selectedId || !!selectedSupportId;
  const motivo = motivoDaConversa(selectedSummary);
  const atestadosEnviados = detail?.submissions.filter((s) => s.type === 'MEDICAL_CERTIFICATE') ?? [];

  // Situação da conversa aberta: define o que a pessoa pode fazer.
  const situacao: 'encerrada' | 'fila' | 'minha' | 'de-outro' | null = (() => {
    const status = selectedSummary?.status ?? detail?.status;
    if (!status) return null;
    if (status !== 'PENDING') return 'encerrada';
    if (!selectedSummary?.attendantInProgress) return 'fila';
    const dono = selectedSummary.attendantUserId;
    if (!dono || dono === meuId) return 'minha';
    return 'de-outro';
  })();

  podeAnexarRef.current = situacao === 'minha';

  const abas: { id: Aba; label: string; total: number }[] = [
    { id: 'aguardando', label: 'Pendente', total: aguardando.length },
    { id: 'andamento', label: 'Atendendo', total: andamento.length },
    { id: 'encerradas', label: 'Encerradas', total: encerradas.length },
  ];

  const vazio = {
    aguardando: {
      titulo: 'Fila vazia',
      texto: 'Novos pedidos de atendimento do WhatsApp aparecem aqui.',
    },
    andamento: {
      titulo: 'Nenhum atendimento em andamento',
      texto: 'As conversas que alguém assumiu aparecem aqui.',
    },
    encerradas: { titulo: 'Nada por aqui ainda', texto: 'Os atendimentos encerrados ficam guardados aqui.' },
  }[aba];

  return (
    <MainLayout userRole="EMPLOYEE" userName={userData?.data?.name ?? ''} onLogout={handleLogout}>
      <div ref={layoutRef} className="flex h-full min-h-0 overflow-hidden">
          {/* Coluna esquerda: abas + busca + lista */}
          <aside
            style={{ ['--central-w' as string]: `${larguraLista}px` } as React.CSSProperties}
            className={`${temSelecao ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col bg-white dark:bg-gray-900 lg:w-[var(--central-w)]`}
          >
            <div className="flex border-b border-gray-200 dark:border-gray-800">
              {abas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => trocarAba(a.id)}
                  className={`relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-1.5 py-3 text-sm font-medium transition-colors focus:outline-none ${
                    aba === a.id
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-700/40'
                  }`}
                >
                  {a.label}
                  <TabCountBadge count={a.total} active={aba === a.id} tone="red" />
                  {aba === a.id && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-red-600" />}
                </button>
              ))}
            </div>

            <div className="space-y-2 border-b border-gray-200 p-3 dark:border-gray-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar conversa..."
                  className="h-10 w-full rounded-lg border-0 bg-gray-100 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-400"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12">
                  <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                  <span className="text-sm text-gray-500 dark:text-gray-400">Carregando...</span>
                </div>
              ) : listaVisivel.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-xl bg-red-50 dark:bg-red-900/20">
                    <Inbox className="h-7 w-7 text-red-600 dark:text-red-400" />
                  </div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                    {busca.trim() ? 'Nada encontrado' : vazio.titulo}
                  </p>
                  <p className="mx-auto mt-1 max-w-[240px] text-xs text-gray-500 dark:text-gray-400">
                    {busca.trim() ? 'Tente outro nome, telefone ou trecho da mensagem.' : vazio.texto}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                  {listaVisivel.map((item) => {
                    if (item.kind === 'support') {
                      const t = item.data;
                      const nome = t.requester?.name || t.requesterName || 'Solicitante';
                      const ativo = selectedSupportId === t.id;
                      return (
                        <li key={`support-${t.id}`}>
                          <div
                            className={`flex items-start gap-3 border-l-4 px-4 py-3 transition-colors ${
                              ativo
                                ? 'border-l-red-600 bg-red-50 dark:bg-red-900/20'
                                : 'border-l-transparent hover:bg-gray-50 dark:hover:bg-gray-700/40'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => abrirChamado(t)}
                              className="flex min-w-0 flex-1 items-start gap-3 text-left"
                            >
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/40">
                                <HelpCircle className="h-5 w-5 text-blue-700 dark:text-blue-300" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="truncate font-medium text-gray-900 dark:text-gray-100">
                                    #{t.displayNumber} · {SUPPORT_CATEGORY_LABELS[t.category] || t.subject}
                                  </span>
                                  <span className="shrink-0 text-xs text-gray-400">
                                    {textoTempo(minutosDesde(t.createdAt, agora))}
                                  </span>
                                </div>
                                <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                                  {nome} · {SUPPORT_CHANNEL_LABELS[t.channel] || t.channel}
                                </p>
                                <p className="mt-0.5 line-clamp-1 text-xs text-gray-400 dark:text-gray-500">
                                  {t.description}
                                </p>
                              </div>
                            </button>
                            {t.status === 'OPEN' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await atualizarChamado(t.id, 'IN_PROGRESS', t.resolutionNote || undefined);
                                  setAba('andamento');
                                  abrirChamado({ ...t, status: 'IN_PROGRESS' });
                                }}
                                className="mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-red-700"
                              >
                                <Hand className="h-4 w-4" />
                                Atender
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    }

                    const c = item.data;
                    const nome = c.name || formatPhone(c.phone);
                    const ativo = selectedId === c.id && !selectedSupportId;
                    const naFila = c.status === 'PENDING' && !c.attendantInProgress;
                    const espera = minutosDesde(sinceOf(c), agora);
                    const demora = espera !== null && espera >= 15;
                    const aguardaResposta = c.status === 'PENDING' && !!c.attendantInProgress && c.lastMessageRole === 'user';
                    const meu = !c.attendantUserId || c.attendantUserId === meuId;
                    return (
                      <li key={c.id}>
                        <div
                          className={`flex items-center gap-3 border-l-4 px-3 py-3 transition-colors ${
                            ativo
                              ? 'border-l-red-600 bg-red-50 dark:bg-red-900/20'
                              : 'border-l-transparent hover:bg-gray-50 dark:hover:bg-gray-800/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => abrirConversa(c.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <Avatar nome={nome} chave={c.phone} size="xl" fotoUrl={c.requesterPhotoUrl} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="truncate text-sm font-medium leading-5 text-gray-900 dark:text-gray-100">{nome}</p>
                                {c.lastMessageAt && (
                                  <span className="shrink-0 text-xs leading-5 text-gray-400">
                                    {format(new Date(c.lastMessageAt), 'HH:mm', { locale: ptBR })}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">
                                {previaCentral(c).voce && 'Você: '}
                                {previaCentral(c).texto}
                              </p>
                            </div>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(e) => {
              e.preventDefault();
              setRedimensionando(true);
            }}
            title="Arrastar para redimensionar"
            className="relative z-10 hidden w-px shrink-0 cursor-col-resize bg-gray-200 dark:bg-gray-800 lg:block"
          >
            {/* área de captura maior que a linha, sem aparecer */}
            <div className="absolute inset-y-0 -left-1.5 w-3" />
          </div>

          {/* Coluna direita: conversa / chamado */}
          <section
            onDragOver={(e) => {
              if (situacao === 'minha' && e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                setArrastando(true);
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setArrastando(false);
            }}
            onDrop={(e) => {
              setArrastando(false);
              if (situacao !== 'minha' || e.dataTransfer.files.length === 0) return;
              e.preventDefault();
              adicionarAnexos(e.dataTransfer.files);
            }}
            className={`${temSelecao ? 'flex' : 'hidden lg:flex'} relative min-w-0 flex-1 flex-col`}
          >
            {arrastando && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-red-50/80 dark:bg-red-900/20">
                <div className="rounded-lg border-2 border-dashed border-red-400 bg-white px-8 py-6 text-sm font-medium text-red-600 dark:bg-gray-900 dark:text-red-400">
                  Solte para anexar
                </div>
              </div>
            )}
        {situacao === 'minha' && previewsAnexos.length > 0 && !gravador.recording && (() => {
          const idx = Math.min(anexoIdx, previewsAnexos.length - 1);
          const atual = previewsAnexos[idx];
          const kb = atual.f.size / 1024;
          const tamanho = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
          return (
            <div className="absolute inset-0 z-40 flex flex-col bg-gray-100 dark:bg-gray-950">
              {confirmarDescarte && typeof document !== 'undefined' && createPortal(
                <div
                  role="alertdialog"
                  aria-label="Descartar anexos"
                  className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
                >
                  <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl dark:bg-gray-800">
                    <p className="text-base font-semibold text-gray-900 dark:text-gray-100">
                      Descartar {previewsAnexos.length === 1 ? 'este anexo' : 'estes anexos'}?
                    </p>
                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                      Nada será enviado e você volta para a conversa.
                    </p>
                    <div className="mt-4 flex justify-end gap-2">
                      <button
                        type="button"
                        autoFocus
                        onClick={() => setConfirmarDescarte(false)}
                        className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 outline-none hover:bg-gray-50 focus:outline-none dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                      >
                        Continuar editando
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAnexos([]);
                          setAnexoIdx(0);
                          setConfirmarDescarte(false);
                        }}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                      >
                        Descartar
                      </button>
                    </div>
                  </div>
                </div>,
                document.body
              )}
              <div className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setConfirmarDescarte(true)}
                  className="rounded-full p-2 text-gray-600 transition-colors hover:bg-black/[0.06] dark:text-gray-300 dark:hover:bg-white/10"
                  title="Cancelar"
                  aria-label="Cancelar envio"
                >
                  <X className="h-5 w-5" />
                </button>
                <span className="min-w-0 truncate text-sm font-medium text-gray-700 dark:text-gray-200">
                  {atual.f.name}
                </span>
              </div>

              <div className="flex min-h-0 flex-1 items-center justify-center px-6 py-2">
                {atual.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={atual.url}
                    alt={atual.f.name}
                    className="max-h-full max-w-full rounded-lg object-contain shadow-lg"
                  />
                ) : (
                  <div className="flex w-64 flex-col items-center gap-3 rounded-lg bg-white p-8 text-center shadow-lg dark:bg-gray-800">
                    <span className="inline-flex h-16 w-16 items-center justify-center rounded-xl bg-red-50 dark:bg-red-900/20">
                      <Paperclip className="h-8 w-8 text-red-600 dark:text-red-400" />
                    </span>
                    <p className="w-full break-words text-sm font-medium text-gray-900 dark:text-gray-100">
                      {atual.f.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{tamanho}</p>
                  </div>
                )}
              </div>

              <div className="mx-auto w-full max-w-xl px-4 pb-4 pt-3">
                <input
                  autoFocus
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleEnviar();
                    }
                  }}
                  disabled={isSending}
                  placeholder="Adicione uma legenda"
                  className="h-11 w-full rounded-lg border-0 bg-white px-4 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-400"
                />
              </div>

              <div className="flex items-center justify-between gap-3 bg-white px-4 py-3 dark:bg-gray-900">
                <div className="flex min-w-0 flex-1 items-center justify-center gap-2 overflow-x-auto px-2 py-2">
                  {previewsAnexos.map(({ f, url }, i) => (
                    <div key={`${f.name}-${i}`} className="group relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setAnexoIdx(i)}
                        className={`flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-gray-100 transition dark:bg-gray-800 ${
                          i === idx ? 'ring-2 ring-red-600' : 'opacity-70 hover:opacity-100'
                        }`}
                        title={f.name}
                      >
                        {url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={f.name} className="h-full w-full object-cover" />
                        ) : (
                          <Paperclip className="h-5 w-5 text-gray-500 dark:text-gray-300" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAnexos((prev) => prev.filter((_, k) => k !== i));
                          setAnexoIdx((v) => Math.max(0, v >= i ? v - 1 : v));
                        }}
                        className="absolute -right-1 -top-1 hidden rounded-full bg-black/70 p-0.5 text-white group-hover:block"
                        title="Remover"
                        aria-label="Remover anexo"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
                    title="Adicionar mais"
                    aria-label="Adicionar mais arquivos"
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleEnviar()}
                  disabled={isSending}
                  className="flex size-14 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:opacity-70 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30"
                  title="Enviar"
                  aria-label="Enviar"
                >
                  {isSending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Send className="h-6 w-6" />}
                </button>
              </div>
            </div>
          );
        })()}
            {selectedSupport ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center gap-3 bg-white px-4 py-3 dark:bg-gray-900">
                  <button
                    type="button"
                    onClick={() => setSelectedSupportId(null)}
                    className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700 lg:hidden"
                    aria-label="Voltar"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/40">
                    <HelpCircle className="h-5 w-5 text-blue-700 dark:text-blue-300" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-gray-900 dark:text-gray-100">
                      Chamado #{selectedSupport.displayNumber}
                    </p>
                    <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                      {SUPPORT_CATEGORY_LABELS[selectedSupport.category]} ·{' '}
                      {SUPPORT_CHANNEL_LABELS[selectedSupport.channel]}
                    </p>
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                  <div>
                    <p className="text-xs font-semibold uppercase text-gray-400">Solicitante</p>
                    <p className="text-sm text-gray-900 dark:text-gray-100">
                      {selectedSupport.requester?.name || selectedSupport.requesterName || '—'}
                    </p>
                    {selectedSupport.requesterCpf ? (
                      <p className="text-xs text-gray-500">CPF: {selectedSupport.requesterCpf}</p>
                    ) : null}
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-gray-400">Problema</p>
                    <p className="whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100">
                      {selectedSupport.description}
                    </p>
                  </div>
                  {selectedSupport.moduleHint ? (
                    <div>
                      <p className="text-xs font-semibold uppercase text-gray-400">Tela / módulo</p>
                      <p className="text-sm text-gray-900 dark:text-gray-100">{selectedSupport.moduleHint}</p>
                    </div>
                  ) : null}
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      Observação da equipe
                    </label>
                    <textarea
                      value={supportResolutionNote}
                      onChange={(e) => setSupportResolutionNote(e.target.value)}
                      rows={3}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      placeholder="Como foi resolvido…"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-gray-200 p-3 dark:border-gray-700">
                  {selectedSupport.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await atualizarChamado(selectedSupport.id, 'IN_PROGRESS', supportResolutionNote);
                        setAba('andamento');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                    >
                      <Hand className="h-4 w-4" />
                      Atender
                    </button>
                  )}
                  {(selectedSupport.status === 'OPEN' || selectedSupport.status === 'IN_PROGRESS') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await atualizarChamado(selectedSupport.id, 'RESOLVED', supportResolutionNote);
                        setAba('encerradas');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                    >
                      <CheckCheck className="h-4 w-4" />
                      Marcar resolvido
                    </button>
                  )}
                  {selectedSupport.whatsAppConversationId && (
                    <button
                      type="button"
                      onClick={() => abrirConversa(selectedSupport.whatsAppConversationId!)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                    >
                      <MessageSquare className="h-4 w-4" />
                      Abrir conversa WhatsApp
                    </button>
                  )}
                </div>
              </div>
            ) : !selectedId ? (
              <div className="flex-1 overflow-y-auto p-6">
                <div className="w-full space-y-6">
                  <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                    {[
                      { rotulo: 'Pendente', valor: String(resumoDia.naFila), Icone: Inbox, destaque: resumoDia.naFila > 0, aba: 'aguardando' as Aba },
                      { rotulo: 'Atendendo agora', valor: String(resumoDia.emAtendimento), Icone: UserCheck, destaque: false, aba: 'andamento' as Aba },
                      { rotulo: 'Encerradas hoje', valor: String(resumoDia.atendidas), Icone: CheckCheck, destaque: false, aba: 'encerradas' as Aba },
                      {
                        rotulo: 'Espera média',
                        valor: statsData == null ? '—' : statsData < 1 ? '< 1 min' : `${Math.round(statsData)} min`,
                        Icone: Clock,
                        destaque: false,
                        aba: null,
                      },
                    ].map((x) => (
                      <div
                        key={x.rotulo}
                        onClick={x.aba ? () => setAba(x.aba) : undefined}
                        className={`rounded-lg bg-white p-4 shadow-sm dark:bg-gray-900 ${x.aba ? 'cursor-pointer' : ''}`}
                      >
                        <div className="flex items-center justify-between">
                          <p className="text-sm text-gray-500 dark:text-gray-400">{x.rotulo}</p>
                          <span
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                              x.destaque
                                ? 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400'
                                : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
                            }`}
                          >
                            <x.Icone className="h-4 w-4" />
                          </span>
                        </div>
                        <p
                          className={`mt-2 text-2xl font-semibold ${
                            x.destaque ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'
                          }`}
                        >
                          {x.valor}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    {(
                      [
                        {
                          titulo: 'Fila de espera',
                          subtitulo: 'Quem aguarda um atendente',
                          Icone: Inbox,
                          iconBg: 'bg-amber-100 dark:bg-amber-900/30',
                          iconColor: 'text-amber-600 dark:text-amber-400',
                          vazio: 'Ninguém esperando por atendimento.',
                          itens: aguardando.slice(0, 6),
                          total: aguardando.length,
                          modo: 'fila' as const,
                        },
                        {
                          titulo: 'Atendendo agora',
                          subtitulo: 'Conversas em andamento',
                          Icone: UserCheck,
                          iconBg: 'bg-blue-100 dark:bg-blue-900/30',
                          iconColor: 'text-blue-600 dark:text-blue-400',
                          vazio: 'Nenhuma conversa em atendimento.',
                          itens: andamento.slice(0, 6),
                          total: andamento.length,
                          modo: 'andamento' as const,
                        },
                      ]
                    ).map((painel) => (
                      <section key={painel.titulo} className="overflow-hidden rounded-lg bg-white shadow-sm dark:bg-gray-900">
                        <header className="flex items-center justify-between px-4 py-3">
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{painel.titulo}</h3>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{painel.total}</span>
                        </header>
                        {painel.itens.length === 0 ? (
                          <p className="px-4 pb-5 pt-1 text-sm text-gray-500 dark:text-gray-400">{painel.vazio}</p>
                        ) : (
                          <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
                            {painel.itens.map((item) => {
                              const c = item.kind === 'whatsapp' ? item.data : null;
                              const nome =
                                item.kind === 'whatsapp'
                                  ? item.data.name || formatPhone(item.data.phone)
                                  : item.data.requester?.name || item.data.requesterName || 'Solicitante';
                              const min = minutosDesde(
                                item.kind === 'whatsapp'
                                  ? painel.modo === 'fila'
                                    ? sinceOf(item.data)
                                    : item.data.lastMessageAt ?? item.data.updatedAt
                                  : item.data.createdAt,
                                agora,
                              );
                              const atrasada = painel.modo === 'fila' && min !== null && min >= 15;
                              const sub =
                                item.kind === 'whatsapp'
                                  ? painel.modo === 'andamento' && item.data.attendantName
                                    ? `Com ${item.data.attendantUserId === meuId ? 'você' : item.data.attendantName}`
                                    : previaCentral(item.data).texto
                                  : `Chamado #${item.data.displayNumber}`;
                              return (
                                <li key={item.kind === 'whatsapp' ? item.data.id : `s-${item.data.id}`}>
                                  <button
                                    type="button"
                                    onClick={() => abrirDoResumo(item)}
                                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
                                  >
                                    <Avatar nome={nome} chave={c?.phone ?? nome} size="lg" fotoUrl={c?.requesterPhotoUrl} />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{nome}</p>
                                      <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{sub}</p>
                                    </div>
                                    <span
                                      className={`shrink-0 text-xs ${
                                        atrasada ? 'font-semibold text-red-600 dark:text-red-400' : 'text-gray-400'
                                      }`}
                                    >
                                      {textoTempo(min)}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </section>
                    ))}
                  </div>

                  {encerradas.length > 0 && (
                    <section className="overflow-hidden rounded-lg bg-white shadow-sm dark:bg-gray-900">
                      <header className="flex items-center justify-between px-4 py-3">
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Encerradas recentemente</h3>
                        <button
                          type="button"
                          onClick={() => setAba('encerradas')}
                          className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                        >
                          Ver todas
                        </button>
                      </header>
                      <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
                        {encerradas.slice(0, 5).map((item) => {
                          const nome =
                            item.kind === 'whatsapp'
                              ? item.data.name || formatPhone(item.data.phone)
                              : item.data.requester?.name || item.data.requesterName || 'Solicitante';
                          const quando = item.kind === 'whatsapp' ? item.data.attendantEndedAt ?? item.data.updatedAt : item.data.createdAt;
                          return (
                            <li key={item.kind === 'whatsapp' ? item.data.id : `s-${item.data.id}`}>
                              <button
                                type="button"
                                onClick={() => abrirDoResumo(item)}
                                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
                              >
                                <Avatar
                                  nome={nome}
                                  chave={item.kind === 'whatsapp' ? item.data.phone : nome}
                                  size="lg"
                                  fotoUrl={item.kind === 'whatsapp' ? item.data.requesterPhotoUrl : null}
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{nome}</p>
                                  <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                                    {item.kind === 'whatsapp' && item.data.attendantName
                                      ? `Atendida por ${item.data.attendantName}`
                                      : 'Encerrada'}
                                  </p>
                                </div>
                                <span className="shrink-0 text-xs text-gray-400">
                                  {format(new Date(quando), 'dd/MM HH:mm', { locale: ptBR })}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
            ) : loadingDetail && !detail ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3">
                <Loader2 className="h-10 w-10 animate-spin text-gray-400" />
                <span className="text-sm text-gray-500 dark:text-gray-400">Carregando conversa...</span>
              </div>
            ) : detail ? (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Cabeçalho do chat */}
                <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 bg-white px-5 py-3.5 dark:border-gray-800 dark:bg-gray-900">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700 lg:hidden"
                    aria-label="Voltar"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <Avatar
                    nome={headerName ?? formatPhone(detail.phone)}
                    chave={detail.phone}
                    size="md"
                    fotoUrl={selectedSummary?.requesterPhotoUrl}
                  />
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {headerName ?? formatPhone(detail.phone)}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-gray-500 dark:text-gray-400">
                      {selectedSummary?.requesterCpf ? (
                        <span>{selectedSummary.requesterCpf}</span>
                      ) : (
                        <>
                          <Phone className="h-3.5 w-3.5" />
                          {formatPhone(detail.phone)}
                        </>
                      )}
                      {situacao === 'de-outro' && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                          <UserCheck className="h-3 w-3" />
                          {selectedSummary?.attendantName || 'Outra pessoa'}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {situacao === 'minha' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleEncerrar(detail.id)}
                          disabled={acaoEmCurso === `end:${detail.id}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                          title="Encerrar atendimento"
                          aria-label="Encerrar atendimento"
                        >
                          <PhoneOff className="h-4 w-4" />
                        </button>
                      </>
                    )}
                    {situacao === 'fila' && (
                      <button
                        type="button"
                        onClick={() => handleAtender(detail.id)}
                        disabled={acaoEmCurso === `claim:${detail.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                      >
                        {acaoEmCurso === `claim:${detail.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Hand className="h-4 w-4" />
                        )}
                        Atender
                      </button>
                    )}
                    {situacao === 'de-outro' && selectedSummary && (
                      <button
                        type="button"
                        onClick={() => handleAssumirDeOutro(selectedSummary)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      >
                        <Hand className="h-4 w-4" />
                        Assumir
                      </button>
                    )}
                  </div>
                </div>

                {/* Chamado Gennecy ligado à conversa */}
                {detail.payload && (detail.payload as any).supportTicketNumber ? (
                  <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 dark:border-amber-800 dark:bg-amber-900/20">
                    <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                      Chamado Gennecy #{(detail.payload as any).supportTicketNumber}
                    </p>
                    {(detail.payload as any).supportDescription ? (
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-sm text-amber-800 dark:text-amber-200">
                        {String((detail.payload as any).supportDescription)}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {(motivo || atestadosEnviados.length > 0) && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-2 dark:border-gray-700 dark:bg-gray-800">
                    {motivo && (
                      <span className="inline-flex items-center rounded-md bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-200">
                        Assunto: {motivo}
                      </span>
                    )}
                    {atestadosEnviados.map((s, i) => {
                      const dados = s.payload as { name?: string | null; numeroDias?: number | null } | null;
                      const dias = dados?.numeroDias;
                      return (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200"
                        >
                          <Paperclip className="h-3 w-3 text-gray-400" />
                          Atestado{atestadosEnviados.length > 1 ? ` ${i + 1}` : ''}
                          {dados?.name ? ` de ${dados.name}` : ''}
                          {dias ? ` · ${dias} ${dias === 1 ? 'dia' : 'dias'}` : ''}
                          {s.fileUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() => openFilePreview(s.fileUrl, s.fileName)}
                                className="ml-1 rounded p-0.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                                title="Ver arquivo"
                                aria-label="Ver arquivo"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadAtestado(detail.id, s)}
                                className="rounded p-0.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/25"
                                title="Baixar arquivo"
                                aria-label="Baixar arquivo"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}

                <ListaMensagens
                  messages={mensagensVisiveis}
                  messagesEndRef={messagesEndRef}
                  clientDisplayName={headerName ?? formatPhone(detail.phone)}
                  onPreviewAttachment={openFilePreview}
                  onDownloadAttachment={handleDownload}
                />

                {/* Rodapé: responder só quando a conversa é minha */}
                {situacao === 'minha' ? (
                  <div className="app-theme-bg px-3 pb-3 pt-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        adicionarAnexos(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    {gravador.recording && (
                      <div className="flex min-h-[52px] w-full min-w-0 items-center gap-2 rounded-full bg-white px-1.5 py-1.5 dark:bg-gray-800">
                        <button
                          type="button"
                          onClick={gravador.cancel}
                          disabled={isSending}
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
                            {formatarTempo(gravador.seconds)}
                          </span>
                          <span className="truncate text-sm text-gray-500 dark:text-gray-400">Gravando áudio…</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void enviarAudio()}
                          disabled={isSending}
                          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors disabled:opacity-70"
                          title="Enviar áudio"
                          aria-label="Enviar áudio"
                        >
                          {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                        </button>
                      </div>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleEnviar();
                      }}
                      className={`${gravador.recording ? 'hidden ' : ''}flex min-h-[52px] w-full min-w-0 flex-nowrap items-center gap-1 rounded-full bg-white px-1.5 py-1.5 dark:bg-gray-800`}
                    >
                      <div ref={menuRef} className="relative flex h-11 shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setMenuAberto((v) => (v === 'respostas' ? null : 'respostas'))}
                          className="flex size-11 shrink-0 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10"
                          title="Respostas rápidas"
                          aria-label="Respostas rápidas"
                        >
                          <Plus size={22} strokeWidth={2} className="shrink-0" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMenuAberto((v) => (v === 'emoji' ? null : 'emoji'))}
                          className="flex size-11 shrink-0 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-black/[0.06] dark:text-gray-200 dark:hover:bg-white/10"
                          title="Emojis"
                          aria-label="Emojis"
                        >
                          <Smile size={22} strokeWidth={2} className="shrink-0" />
                        </button>
                        {menuAberto === 'respostas' && (
                          <div className="absolute bottom-full left-0 z-50 mb-2 w-[340px] max-w-[85vw] rounded-xl border border-gray-200 bg-white p-1.5 shadow-lg dark:border-gray-700 dark:bg-gray-800">
                            <button
                              type="button"
                              onClick={() => {
                                setMenuAberto(null);
                                fileInputRef.current?.click();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10"
                            >
                              <Paperclip className="h-4 w-4 text-red-600 dark:text-red-400" />
                              Anexar imagem ou arquivo
                            </button>
                            <p className="mt-1 border-t border-gray-100 px-2 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                              Respostas rápidas
                            </p>
                            {RESPOSTAS_RAPIDAS.map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => {
                                  setReplyText((prev) => (prev.trim() ? `${prev.trim()} ${r}` : r));
                                  setMenuAberto(null);
                                  campoRef.current?.focus();
                                }}
                                className="block w-full rounded-lg px-2 py-2 text-left text-sm text-gray-800 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10"
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        )}
                        {menuAberto === 'emoji' && (
                          <div
                            className="absolute bottom-full left-0 z-50 mb-2 flex w-[200px] flex-wrap gap-1.5 rounded-xl border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-800"
                            role="listbox"
                          >
                            {EMOJIS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                className="rounded p-1 text-xl leading-none hover:bg-gray-100 dark:hover:bg-white/10"
                                onClick={() => {
                                  setReplyText((prev) => prev + em);
                                  setMenuAberto(null);
                                  campoRef.current?.focus();
                                }}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <textarea
                        ref={campoRef}
                        value={replyText}
                        onChange={(e) => {
                          setReplyText(e.target.value);
                          const ta = e.target;
                          ta.style.height = 'auto';
                          ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleEnviar();
                          }
                        }}
                        placeholder={anexos.length ? 'Adicione uma legenda (opcional)' : 'Digite uma mensagem'}
                        disabled={isSending}
                        rows={1}
                        className="block max-h-[120px] min-h-[44px] min-w-0 flex-1 resize-none border-0 !bg-transparent !shadow-none px-1.5 py-2.5 text-base leading-6 text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-0 disabled:opacity-60 dark:text-gray-100"
                      />
                      {(() => {
                        const temTexto = !!replyText.trim() || anexos.length > 0 || isSending;
                        return (
                          <button
                            type={temTexto ? 'submit' : 'button'}
                            onClick={temTexto ? undefined : () => void iniciarGravacao()}
                            disabled={isSending}
                            className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-70 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30"
                            title={temTexto ? 'Enviar (Enter)' : 'Gravar áudio'}
                            aria-label={temTexto ? 'Enviar mensagem' : 'Gravar áudio'}
                          >
                            <Mic
                              size={20}
                              strokeWidth={2}
                              className={`absolute transition-all duration-200 ease-out ${
                                temTexto ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100'
                              }`}
                            />
                            {isSending ? (
                              <Loader2 className="absolute h-5 w-5 animate-spin" />
                            ) : (
                              <Send
                                className={`absolute h-5 w-5 transition-all duration-200 ease-out ${
                                  temTexto ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })()}
                    </form>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
                    <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                      <Lock className="h-4 w-4 shrink-0 text-gray-400" />
                      {situacao === 'fila'
                        ? 'Ninguém está atendendo esta conversa. Clique em Atender para poder responder.'
                        : situacao === 'de-outro'
                          ? `${selectedSummary?.attendantName || 'Outra pessoa'} está atendendo esta conversa.`
                          : 'Conversa encerrada — não é possível enviar novas mensagens.'}
                    </p>
                    {situacao === 'fila' && (
                      <button
                        type="button"
                        onClick={() => handleAtender(detail.id)}
                        disabled={acaoEmCurso === `claim:${detail.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                      >
                        <Hand className="h-4 w-4" />
                        Atender
                      </button>
                    )}
                    {situacao === 'de-outro' && selectedSummary && (
                      <button
                        type="button"
                        onClick={() => handleAssumirDeOutro(selectedSummary)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      >
                        <Hand className="h-4 w-4" />
                        Assumir
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center">
                <div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Conversa não encontrada</p>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Tente selecionar outra conversa.</p>
                </div>
              </div>
            )}
          </section>
      </div>

      {filePreview &&
        typeof document !== 'undefined' &&
        createPortal(
          <AppModalOverlay
            className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black/80 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Visualizar arquivo"
            onClick={() => setFilePreview(null)}
          >
            <button
              type="button"
              onClick={() => setFilePreview(null)}
              className="absolute right-4 top-4 z-10 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70"
              aria-label="Fechar"
            >
              <X className="h-[22px] w-[22px]" />
            </button>
            <div
              className="flex max-h-[88vh] max-w-[92vw] flex-col items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              {filePreview.kind === 'image' ? (
                <img
                  src={filePreview.href}
                  alt={filePreview.fileName || 'Arquivo'}
                  className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
                  referrerPolicy="no-referrer"
                />
              ) : filePreview.kind === 'pdf' ? (
                <iframe
                  title={filePreview.fileName || 'PDF'}
                  src={filePreview.href}
                  className="h-[80vh] w-[min(90vw,800px)] rounded-xl bg-white"
                />
              ) : (
                <div className="max-w-md rounded-xl border border-gray-700 bg-gray-800 p-6 text-center text-white dark:bg-gray-950">
                  <p className="mb-4 text-sm">Não foi possível pré-visualizar este tipo de arquivo aqui.</p>
                  <button
                    type="button"
                    onClick={() => window.open(filePreview.href, '_blank', 'noopener,noreferrer')}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
                  >
                    Abrir em nova aba
                  </button>
                </div>
              )}
            </div>
          </AppModalOverlay>,
          document.body,
        )}
    </MainLayout>
  );
}

export default function ConversasWhatsAppPage() {
  return (
    <ProtectedRoute route="/ponto/conversas-whatsapp">
      <ConversasWhatsAppPageContent />
    </ProtectedRoute>
  );
}
