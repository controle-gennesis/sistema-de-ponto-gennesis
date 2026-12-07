'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Video, VideoOff } from 'lucide-react';
import { ownChatAttachmentIconClass, ownChatMetaTextClass } from '@/components/conversas/chatBubbleTheme';

type CallPayload = {
  callId?: string;
  mode?: 'direct' | 'group';
  type?: 'voice' | 'video';
  durationSec?: number;
  status?: 'answered' | 'missed' | 'rejected' | 'cancelled';
  initiatorName?: string;
  answered?: boolean;
};

/** Lê o conteúdo CALL_LOG:/CALL_STARTED: de uma mensagem de ligação. */
export function parseCallContent(content: string | null | undefined) {
  const match = /^(CALL_LOG|CALL_STARTED):/.exec(content || '');
  if (!match) return null;
  try {
    const payload = JSON.parse((content as string).slice(match[0].length)) as CallPayload;
    return { ...payload, started: match[1] === 'CALL_STARTED' };
  } catch {
    return null;
  }
}

function duracao(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

/** Balão de ligação, no mesmo desenho do cartão de arquivo. */
export function ChatCallCard({
  call,
  isOwn,
  meta,
  semResposta,
  agora,
}: {
  call: NonNullable<ReturnType<typeof parseCallContent>>;
  isOwn: boolean;
  meta: ReactNode;
  /** Começou há um tempo e nunca teve registro de encerramento. */
  semResposta?: boolean;
  /** A ligação está acontecendo nesta aba: texto ao vivo ("Em chamada · 02:10"). */
  agora?: ReactNode;
}) {
  const video = call.type === 'video';
  // Sem registro de encerramento, mas atenderam.
  const atendidaSemFim = semResposta && call.answered;
  const naoCompletou = !atendidaSemFim && (semResposta || (!call.started && call.status !== 'answered'));
  const atendida = atendidaSemFim || (!call.started && call.status === 'answered');
  const Icone = naoCompletou ? (video ? VideoOff : PhoneMissed) : video ? Video : isOwn ? PhoneOutgoing : PhoneIncoming;
  const titulo = `${video ? 'Videochamada' : 'Ligação de voz'}${call.mode === 'group' ? ' em grupo' : ''}`;
  const situacao = agora
    ? agora
    : atendidaSemFim
    ? 'Atendida'
    : semResposta
    ? 'Não atendida'
    : call.started
    ? call.mode === 'group' && !isOwn
      ? `Iniciada por ${call.initiatorName || 'alguém'}`
      : 'Iniciada'
    : call.status === 'missed'
      ? 'Não atendida'
      : call.status === 'rejected'
        ? 'Recusada'
        : call.status === 'cancelled'
          ? 'Cancelada'
          : duracao(call.durationSec ?? 0);

  return (
    <div
      className={clsx(
        'relative m-1 flex min-w-[16rem] items-center gap-3 rounded-lg p-3 pr-16',
        isOwn ? 'bg-black/[0.05] dark:bg-black/20' : 'bg-gray-100 dark:bg-gray-900/60'
      )}
    >
      <span
        className={clsx(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
          agora
            ? 'bg-emerald-600 text-white'
            : naoCompletou
            ? 'bg-red-600 text-white'
            : atendida && !isOwn
            ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300'
            : isOwn
              ? ownChatAttachmentIconClass
              : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-300'
        )}
      >
        <Icone size={18} />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{titulo}</p>
        <p
          className={clsx(
            'mt-0.5 text-xs',
            agora
              ? 'font-semibold tabular-nums text-emerald-600 dark:text-emerald-400'
              : naoCompletou
              ? 'font-semibold text-red-600 dark:text-red-300'
              : isOwn
                ? ownChatMetaTextClass
                : 'text-gray-500 dark:text-gray-400'
          )}
        >
          {situacao}
        </p>
      </div>
      <div
        className={clsx(
          'absolute bottom-1.5 right-2.5 flex items-center gap-1 text-[11px] leading-none',
          isOwn ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400'
        )}
      >
        {meta}
      </div>
    </div>
  );
}
