'use client';

import React, { useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { ArrowLeft, ChevronRight, FileText, Image as ImageIcon, Link2, Mic, Play } from 'lucide-react';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

type Anexo = {
  id: string;
  fileName: string;
  fileUrl?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
};
type Mensagem = { content?: string | null; createdAt: string; deletedAt?: string | null; attachments?: Anexo[] };
type Item = Anexo & { em: string; url: string };
type Aba = 'midia' | 'docs' | 'links';

const ehImagem = (a: Anexo) => Boolean(a.mimeType?.startsWith('image/'));
const ehVideo = (a: Anexo) => Boolean(a.mimeType?.startsWith('video/'));
const ehSom = (a: Anexo) => Boolean(a.mimeType?.startsWith('audio/'));

/** Separa o que foi trocado na conversa (mais novo primeiro). */
function separar(mensagens: Mensagem[]) {
  const vivas = mensagens.filter((m) => !m.deletedAt).slice().sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  const anexos: Item[] = vivas.flatMap((m) =>
    (m.attachments ?? []).flatMap((a) => {
      const url = resolveApiMediaUrl(a.fileUrl ?? null);
      return url ? [{ ...a, em: m.createdAt, url }] : [];
    }),
  );
  const midia = anexos.filter((a) => ehImagem(a) || ehVideo(a) || ehSom(a));
  const docs = anexos.filter((a) => !midia.includes(a));
  const links = vivas.flatMap((m) =>
    // Registro de ligação é um JSON interno, não é link de ninguém.
    m.content?.startsWith('CALL_') ? [] : (m.content?.match(/https?:\/\/[^\s]+/g) ?? []).map((url) => ({ url, em: m.createdAt })),
  );
  return { midia, docs, links };
}

export function totalDeMidia(mensagens: Mensagem[]) {
  const { midia, docs, links } = separar(mensagens);
  return midia.length + docs.length + links.length;
}

function rotuloDoMes(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  if (d.getFullYear() === hoje.getFullYear() && d.getMonth() === hoje.getMonth()) return 'Neste mês';
  const mes = d.toLocaleDateString('pt-BR', { month: 'long' });
  return d.getFullYear() === hoje.getFullYear() ? mes : `${mes} de ${d.getFullYear()}`;
}

function porMes<T extends { em: string }>(itens: T[]) {
  const grupos: { rotulo: string; itens: T[] }[] = [];
  for (const item of itens) {
    const rotulo = rotuloDoMes(item.em);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo?.rotulo === rotulo) ultimo.itens.push(item);
    else grupos.push({ rotulo, itens: [item] });
  }
  return grupos;
}

const tamanho = (bytes?: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
};
const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Linha dos dados da conversa que abre o painel. */
export function BotaoMidia({ total, onClick }: { total: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-h-[48px] items-center gap-3 px-4 py-3 text-left text-gray-900 transition-colors hover:bg-gray-100/80 dark:text-gray-100 dark:hover:bg-white/10"
    >
      <ImageIcon size={20} strokeWidth={1.6} className="flex-shrink-0 text-gray-400" />
      <span className="flex-1 text-[15px]">Mídia, links e docs</span>
      <span className="text-sm text-gray-500 dark:text-gray-400">{total}</span>
      <ChevronRight size={18} className="text-gray-400" />
    </button>
  );
}

export function MidiaLinksDocs({
  mensagens,
  onVoltar,
  onImagem,
  onPdf,
}: {
  mensagens: Mensagem[];
  onVoltar: () => void;
  onImagem: (src: string, name: string) => void;
  onPdf: (url: string, name: string) => void;
}) {
  const [aba, setAba] = useState<Aba>('midia');
  const [tocando, setTocando] = useState<string | null>(null);
  const { midia, docs, links } = useMemo(() => separar(mensagens), [mensagens]);

  const abrirDocumento = (a: Item) => {
    if (a.mimeType === 'application/pdf' || a.fileName.toLowerCase().endsWith('.pdf')) onPdf(a.url, a.fileName);
    else window.open(a.url, '_blank', 'noopener,noreferrer');
  };

  const vazio = <p className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">Nada enviado ainda.</p>;
  const titulo = (texto: string) => (
    <h4 className="px-4 pb-2 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{texto}</h4>
  );
  const linha =
    'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-100/80 dark:hover:bg-white/10';

  return (
    <aside className="absolute right-0 top-0 z-[55] flex h-full w-full flex-col border-l border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900 lg:w-[420px] xl:w-[500px] 2xl:w-[600px]">
      <div className="flex flex-shrink-0 items-center gap-2 px-3 py-3 sm:px-4">
        <button
          type="button"
          onClick={onVoltar}
          aria-label="Voltar"
          className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          <ArrowLeft size={22} />
        </button>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Mídia, links e docs</h3>
      </div>

      <div role="tablist" className="grid flex-shrink-0 grid-cols-3 border-b border-gray-200 dark:border-gray-800">
        {(
          [
            ['midia', 'Mídia'],
            ['docs', 'Documentos'],
            ['links', 'Links'],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={clsx(
              'border-b-2 py-3 text-sm font-medium transition-colors',
              aba === id
                ? 'border-red-600 text-gray-900 dark:text-gray-100'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200',
            )}
          >
            {rotulo}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {aba === 'midia' &&
          (midia.length
            ? porMes(midia).map((grupo) => (
                <section key={grupo.rotulo}>
                  {titulo(grupo.rotulo)}
                  <div className="grid grid-cols-3 gap-1 px-1 sm:grid-cols-4">
                    {grupo.itens.map((a) =>
                      ehSom(a) ? (
                        <div
                          key={a.id}
                          className="relative flex aspect-square items-center justify-center overflow-hidden rounded-md bg-gray-100 dark:bg-gray-800"
                        >
                          {tocando === a.id ? (
                            // eslint-disable-next-line jsx-a11y/media-has-caption
                            <audio src={a.url} controls autoPlay className="w-full px-1" />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setTocando(a.id)}
                              aria-label="Ouvir mensagem de voz"
                              className="flex h-full w-full flex-col items-center justify-center gap-2 text-gray-600 dark:text-gray-300"
                            >
                              <Mic size={28} />
                              <span className="text-[11px]">{data(a.em)}</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          key={a.id}
                          type="button"
                          title={`${a.fileName} · ${data(a.em)}`}
                          onClick={() =>
                            ehImagem(a) ? onImagem(a.url, a.fileName) : window.open(a.url, '_blank', 'noopener,noreferrer')
                          }
                          className="relative aspect-square overflow-hidden rounded-md bg-gray-100 dark:bg-gray-800"
                        >
                          {ehImagem(a) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={a.url} alt={a.fileName} loading="lazy" className="h-full w-full object-cover" />
                          ) : (
                            <>
                              <video src={a.url} preload="metadata" muted className="h-full w-full object-cover" />
                              <Play className="absolute bottom-1.5 left-1.5 h-4 w-4 text-white drop-shadow" fill="currentColor" />
                            </>
                          )}
                        </button>
                      ),
                    )}
                  </div>
                </section>
              ))
            : vazio)}

        {aba === 'docs' &&
          (docs.length
            ? porMes(docs).map((grupo) => (
                <section key={grupo.rotulo}>
                  {titulo(grupo.rotulo)}
                  {grupo.itens.map((a) => (
                    <button key={a.id} type="button" onClick={() => abrirDocumento(a)} className={linha}>
                      <FileText size={22} className="flex-shrink-0 text-red-600 dark:text-red-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-gray-900 dark:text-gray-100">{a.fileName}</span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">
                          {[tamanho(a.fileSize), data(a.em)].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </button>
                  ))}
                </section>
              ))
            : vazio)}

        {aba === 'links' &&
          (links.length
            ? porMes(links).map((grupo) => (
                <section key={grupo.rotulo}>
                  {titulo(grupo.rotulo)}
                  {grupo.itens.map((l, i) => (
                    <a key={`${l.url}-${i}`} href={l.url} target="_blank" rel="noopener noreferrer" className={linha}>
                      <Link2 size={22} className="flex-shrink-0 text-red-600 dark:text-red-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-all text-sm text-blue-600 dark:text-blue-400">{l.url}</span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">{data(l.em)}</span>
                      </span>
                    </a>
                  ))}
                </section>
              ))
            : vazio)}
      </div>
    </aside>
  );
}
