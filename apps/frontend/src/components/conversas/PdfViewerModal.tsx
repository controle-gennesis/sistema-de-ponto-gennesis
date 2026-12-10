'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import api from '@/lib/api';
import { Z_LIGHTBOX } from '@/lib/zIndex';

/** Abre o PDF por cima da própria página, sem mudar de aba. */
export function PdfViewerModal({
  url,
  fileName,
  onClose,
  onDownload,
}: {
  url: string;
  fileName: string;
  onClose: () => void;
  onDownload: () => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    let criado: string | null = null;
    setSrc(null);
    setFalhou(false);
    api
      .get('/chats/direct/attachments/download', { params: { url, fileName }, responseType: 'blob', timeout: 45000 })
      .then((response) => {
        if (cancelado) return;
        criado = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
        setSrc(criado);
      })
      .catch(() => {
        if (!cancelado) setFalhou(true);
      });
    return () => {
      cancelado = true;
      if (criado) URL.revokeObjectURL(criado);
    };
  }, [url, fileName]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/80 p-2"
      style={{ zIndex: Z_LIGHTBOX }}
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70"
        aria-label="Fechar"
      >
        <X className="h-[22px] w-[22px]" />
      </button>
      <div className="flex max-h-[99vh] max-w-[98vw] flex-col items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {src ? (
          <iframe src={src} title={fileName} className="h-[94vh] w-[96vw] rounded-xl bg-white" />
        ) : falhou ? (
          <div className="max-w-md rounded-xl border border-gray-700 bg-gray-900 p-6 text-center text-white">
            <p className="mb-4 text-sm">Não foi possível pré-visualizar este PDF.</p>
            <button
              type="button"
              onClick={onDownload}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
            >
              Baixar
            </button>
          </div>
        ) : (
          <div className="flex h-[94vh] w-[96vw] items-center justify-center rounded-xl bg-white">
            <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
          </div>
        )}
        <p className="mt-3 max-w-full truncate text-center text-xs text-white/80">{fileName}</p>
      </div>
    </div>,
    document.body
  );
}
