'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { FileText } from 'lucide-react';
import { ArquivoPrevia } from '@/components/conversas/ArquivoPrevia';
import { ownChatActionClass, ownChatAttachmentIconClass, ownChatMetaTextClass } from '@/components/conversas/chatBubbleTheme';

type ChatPdfAttachmentCardProps = {
  fileName: string;
  fileSize?: number | null;
  typeLabel: string;
  isOwn: boolean;
  /** Ocupa o balão inteiro (mensagem só com o PDF). */
  preencher?: boolean;
  /** Endereço do arquivo, para a miniatura em cima. */
  previaUrl?: string;
  /** Hora e tiques, quando o balão é só o PDF. */
  meta?: ReactNode;
  /** Só para o que dá para ver na própria página (PDF). */
  onOpen?: () => void;
  onSave: () => void;
};

export function ChatPdfAttachmentCard({
  fileName,
  fileSize,
  typeLabel,
  isOwn,
  preencher,
  previaUrl,
  meta,
  onOpen,
  onSave,
}: ChatPdfAttachmentCardProps) {
  const botao = clsx(
    'flex-1 py-2.5 text-center text-sm font-semibold transition-colors',
    isOwn
      ? ownChatActionClass
      : 'text-red-600 hover:bg-gray-100 dark:text-red-400 dark:hover:bg-gray-700'
  );
  const divisoria = isOwn ? 'border-black/10 dark:border-white/15' : 'border-gray-200 dark:border-gray-700';

  return (
    <div
      className={clsx('w-full overflow-hidden', !preencher && [previaUrl ? 'max-w-full rounded-lg border sm:w-[17rem]' : 'min-w-[16rem] rounded-lg border', divisoria])}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {previaUrl ? (
        <div className={clsx('empty:hidden', preencher ? 'px-1 pt-1' : 'p-1 pb-0')}>
          <ArquivoPrevia url={previaUrl} fileName={fileName} fileSize={fileSize} onOpen={onOpen} />
        </div>
      ) : null}
      {/* Dados do arquivo dentro de um bloco próprio, com a mesma folga em volta do ícone. */}
      <div
        className={clsx(
          'relative flex items-center gap-3 rounded-lg p-3 pr-10',
          preencher && 'm-1',
          isOwn ? 'bg-black/[0.05] dark:bg-black/20' : 'bg-gray-100 dark:bg-gray-900/60'
        )}
      >
        <span
          className={clsx(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
            isOwn ? ownChatAttachmentIconClass : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-300'
          )}
        >
          <FileText size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold [overflow-wrap:anywhere]">{fileName}</p>
          <p className={clsx('mt-0.5 text-xs', isOwn ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400')}>
            {typeLabel}
            {fileSize ? ` • ${formatFileSize(fileSize)}` : ''}
          </p>
        </div>
        {/* Hora e tiques por cima do bloco, no canto. */}
        {meta ? (
          <div
            className={clsx(
              'absolute bottom-1.5 right-2.5 flex items-center gap-1 text-[11px] leading-none',
              isOwn ? ownChatMetaTextClass : 'text-gray-500 dark:text-gray-400'
            )}
          >
            {meta}
          </div>
        ) : null}
      </div>
      <div className={clsx('flex border-t', divisoria)}>
        {onOpen ? (
          <button type="button" onClick={onOpen} className={botao}>
            Ver
          </button>
        ) : null}
        <button type="button" onClick={onSave} className={clsx(botao, onOpen && ['border-l', divisoria])}>
          Salvar
        </button>
      </div>
    </div>
  );
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
