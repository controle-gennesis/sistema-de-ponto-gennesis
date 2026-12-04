'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Paperclip, Plus, Send, X } from 'lucide-react';

/** Tela de pré-visualização de anexos (Central de Atendimentos e Conversas). */
export function AnexosPreview({
  files,
  index,
  onIndex,
  caption,
  onCaption,
  onSend,
  onAdd,
  onRemove,
  onDiscard,
  onPaste,
  sending
}: {
  files: File[];
  index: number;
  onIndex: (i: number) => void;
  caption: string;
  onCaption: (v: string) => void;
  onSend: () => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
  onDiscard: () => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  sending: boolean;
}) {
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const previews = useMemo(
    () => files.map((f) => ({ f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null })),
    [files]
  );
  useEffect(() => () => previews.forEach((x) => x.url && URL.revokeObjectURL(x.url)), [previews]);

  // A legenda cresce com as linhas, até um limite.
  const campoLegenda = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const campo = campoLegenda.current;
    if (!campo) return;
    campo.style.height = 'auto';
    campo.style.height = `${Math.min(campo.scrollHeight, 160)}px`;
  }, [caption, files.length]);

  // Esc pede confirmação para descartar, sem sair da conversa.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setConfirmarDescarte((v) => !v);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  if (previews.length === 0) return null;
  const idx = Math.max(0, Math.min(index, previews.length - 1));
  const atual = previews[idx];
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
              Descartar {previews.length === 1 ? 'este anexo' : 'estes anexos'}?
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
                onClick={onDiscard}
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
        <textarea
          ref={campoLegenda}
          autoFocus
          rows={1}
          // Com texto já escrito, o cursor começa no fim.
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          value={caption}
          onChange={(e) => onCaption(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            // Enter envia; Shift+Enter quebra a linha.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
          disabled={sending}
          placeholder="Adicione uma legenda"
          className="block min-h-11 w-full resize-none rounded-lg border-0 bg-white px-4 py-3 text-sm leading-5 text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-400"
        />
      </div>

      <div className="flex items-center justify-between gap-3 bg-white px-4 py-3 dark:bg-gray-900">
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2 overflow-x-auto px-2 py-2">
          {previews.map(({ f, url }, i) => (
            <div key={`${f.name}-${i}`} className="group relative shrink-0">
              <button
                type="button"
                onClick={() => onIndex(i)}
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
                onClick={() => onRemove(i)}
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
            onClick={onAdd}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
            title="Adicionar mais"
            aria-label="Adicionar mais arquivos"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onSend}
          disabled={sending}
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 disabled:opacity-70 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30"
          title="Enviar"
          aria-label="Enviar"
        >
          {sending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Send className="h-6 w-6" />}
        </button>
      </div>
    </div>
  );
}
