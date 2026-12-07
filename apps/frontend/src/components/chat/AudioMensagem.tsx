'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, Clock, Mic, Pause, Play } from 'lucide-react';

const VELOCIDADES = [1, 1.5, 2];
const CHAVE_VELOCIDADE = 'audio-velocidade';

/** Tique de envio: ✓ enviada, ✓✓ entregue, ✓✓ azul lida. */
export function Ticks({ status, className = '' }: { status?: string | null; className?: string }) {
  if (status === 'pending') return <Clock className={`h-3 w-3 text-white/80 ${className}`} aria-label="Enviando" />;
  if (status === 'failed') return <span className={`text-[11px] font-semibold text-amber-200 ${className}`}>!</span>;
  const lida = status === 'read';
  const dupla = status === 'delivered' || lida;
  const Icone = dupla ? CheckCheck : Check;
  return <Icone className={`h-3.5 w-3.5 ${lida ? 'text-sky-300' : 'text-white/80'} ${className}`} aria-label={lida ? 'Lida' : dupla ? 'Entregue' : 'Enviada'} />;
}

export function AudioMensagem({
  src,
  doCliente,
  fundoClaro,
  hora,
  status,
  foto
}: {
  src: string;
  doCliente: boolean;
  /** Mensagem própria em balão claro (Conversas): botão e ondas vermelhos, com tiques. */
  fundoClaro?: boolean;
  hora: string;
  status?: string | null;
  /** Foto de quem mandou, à direita do player. */
  foto?: React.ReactNode;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [velocidade, setVelocidade] = useState(1);
  // A escolha vale para os próximos áudios também.
  useEffect(() => {
    const salva = Number(localStorage.getItem(CHAVE_VELOCIDADE));
    if (VELOCIDADES.includes(salva)) setVelocidade(salva);
  }, []);
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = velocidade;
  }, [velocidade]);
  const trocarVelocidade = () => {
    const nova = VELOCIDADES[(VELOCIDADES.indexOf(velocidade) + 1) % VELOCIDADES.length];
    setVelocidade(nova);
    localStorage.setItem(CHAVE_VELOCIDADE, String(nova));
  };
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
  // Links assinados mudam a cada atualização; manter o primeiro evita o áudio recarregar.
  const [fonte] = useState(src);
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
    <div className={`flex max-w-full items-center gap-3 py-1 ${foto ? 'w-[320px]' : 'w-[260px]'}`}>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        ref={ref}
        preload="metadata"
        src={fonte}
        onLoadedMetadata={(e) => setDur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onDurationChange={(e) => setDur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={(e) => setAtual(e.currentTarget.currentTime)}
        onPlay={(e) => {
          e.currentTarget.playbackRate = velocidade;
          setTocando(true);
        }}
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
          fundoClaro
            ? 'bg-[var(--chat-botao,#dc2626)] text-white hover:opacity-90'
            : doCliente
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-white text-red-600 hover:bg-white/90'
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
                    ? fundoClaro
                      ? 'bg-[var(--chat-botao,#dc2626)]'
                      : doCliente
                        ? 'bg-red-600'
                        : 'bg-white'
                    : fundoClaro
                      ? 'bg-[var(--chat-onda,#fca5a5)] dark:bg-white/30'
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
            fundoClaro
              ? 'text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]'
              : doCliente
                ? 'text-gray-500 dark:text-gray-400'
                : 'text-white/80'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {fmt(tocando || atual > 0 ? atual : dur)}
            <button
              type="button"
              onClick={trocarVelocidade}
              aria-label={`Velocidade ${velocidade}x`}
              title="Velocidade do áudio"
              className="rounded-full bg-black/10 px-1.5 py-px text-[10px] font-bold leading-tight hover:bg-black/20 dark:bg-white/15 dark:hover:bg-white/25"
            >
              {String(velocidade).replace('.', ',')}x
            </button>
          </span>
          <span className="inline-flex items-center gap-1">
            {hora}
            {!doCliente && (
              <Ticks
                status={status}
                className={
                  fundoClaro ? (status === 'read'
                      ? '!text-[color:var(--chat-lida,#0ea5e9)] dark:!text-[color:var(--chat-lida-escuro,#7dd3fc)]'
                      : '!text-[color:var(--chat-suave,#6b7280)] dark:!text-[color:var(--chat-suave-escuro,#d1d5db)]') : ''
                }
              />
            )}
          </span>
        </div>
      </div>
      {foto ? (
        <div className="relative shrink-0">
          {foto}
          {/* Na própria mensagem o microfone segue a cor escolhida para o balão. */}
          <span
            className={`absolute -bottom-0.5 -left-1 flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-sm dark:bg-gray-800 ${
              fundoClaro
                ? 'text-[color:var(--chat-icone,#dc2626)] dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]'
                : 'text-red-600 dark:text-red-300'
            }`}
          >
            <Mic className="h-3 w-3" strokeWidth={2.5} />
          </span>
        </div>
      ) : null}
    </div>
  );
}
