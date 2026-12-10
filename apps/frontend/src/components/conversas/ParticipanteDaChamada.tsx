'use client';

import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Hand, MicOff, MonitorUp } from 'lucide-react';
import { FotoPessoa } from '@/components/conversas/FotoPessoa';
import { useFalando, useNivelDeVoz } from '@/hooks/useFalando';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

/** Foto redonda que pulsa enquanto sai voz de algum dos áudios. */
export function AvatarFalando({
  foto,
  streams,
  className,
}: {
  foto?: string | null;
  streams: Array<MediaStream | null | undefined>;
  className: string;
}) {
  const falando = useFalando(streams);
  return (
    <span className={clsx('relative flex shrink-0 rounded-full', falando && 'ligacao-voz ring-2 ring-[#a8c7fa]')}>
      <FotoPessoa foto={foto} className={className} />
    </span>
  );
}

/** Três riscos que sobem com a voz; calado, viram três pontinhos. A cor vem do texto. */
export function BarrasDeVoz({ nivel, className }: { nivel: number; className?: string }) {
  // O do meio sobe mais que os das pontas.
  const alturas = [0.65, 1, 0.8].map((peso) => (nivel ? Math.round(5 + nivel * 2.2 * peso) : 3));
  return (
    <span className={clsx('flex h-4 items-center justify-center gap-[2px]', className)} aria-hidden>
      {alturas.map((altura, i) => (
        <span key={i} className="w-[3px] rounded-full bg-current transition-[height] duration-100" style={{ height: altura }} />
      ))}
    </span>
  );
}

/**
 * Bolinha do áudio de uma pessoa: microfone riscado quando desligado; senão, o volume da voz.
 * `soFalando` esconde a bolinha enquanto a pessoa está calada (nos quadrados de vídeo).
 */
export function BolinhaDeVoz({
  stream,
  mudo,
  soFalando,
}: {
  stream: MediaStream | null | undefined;
  mudo?: boolean;
  soFalando?: boolean;
}) {
  const nivel = useNivelDeVoz(mudo ? null : stream);
  if (mudo) {
    return (
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white"
        role="img"
        aria-label="Microfone desligado"
      >
        <MicOff className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (soFalando && !nivel) return null;
  return (
    <span
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#a8c7fa] text-[#062e6f]"
      role="img"
      aria-label={nivel ? 'Falando' : 'Microfone ligado'}
    >
      <BarrasDeVoz nivel={nivel} />
    </span>
  );
}

/** Nome no canto do quadrado; com a mão levantada vira uma etiqueta verde. */
export function EtiquetaDoNome({ nome, mao, tela }: { nome: string; mao?: boolean; tela?: boolean }) {
  return (
    <div
      className={clsx(
        'pointer-events-none absolute bottom-2.5 left-2.5 z-20 flex max-w-[85%] items-center gap-1.5 text-sm font-medium',
        mao ? 'rounded-full bg-[#81c995] py-1 pl-2.5 pr-3 text-[#0d3a1c]' : 'px-1.5 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.8)]'
      )}
    >
      {mao ? <Hand className="h-4 w-4 shrink-0" aria-label="Mão levantada" /> : null}
      {tela ? <MonitorUp className="h-4 w-4 shrink-0" aria-hidden /> : null}
      <span className="truncate">{nome}</span>
    </div>
  );
}

/** Contorno azul por cima de quem está falando (e verde de quem levantou a mão). */
export function ContornoDoQuadrado({ falando, mao }: { falando: boolean; mao?: boolean }) {
  if (!falando && !mao) return null;
  return (
    <span
      className={clsx(
        'pointer-events-none absolute inset-0 z-10 rounded-[inherit] border-[3px]',
        falando ? 'border-[#a8c7fa]' : 'border-[#81c995]'
      )}
      aria-hidden
    />
  );
}

/** A foto borrada tinge o quadrado, como no Meet. */
export function FundoDaFoto({ foto }: { foto?: string | null }) {
  const url = resolveApiMediaUrl(foto ?? null);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-35 blur-3xl"
      referrerPolicy="no-referrer"
    />
  );
}

/** O navegador só entrega imagem quando a faixa de vídeo está viva e recebendo. */
function useVideoChegando(stream: MediaStream | null) {
  const [chegando, setChegando] = useState(false);
  const faixa = stream?.getVideoTracks()[0]?.id ?? '';

  useEffect(() => {
    if (!stream) {
      setChegando(false);
      return;
    }
    const conferir = () =>
      setChegando(stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted));
    const faixas = stream.getVideoTracks();
    faixas.forEach((t) => ['mute', 'unmute', 'ended'].forEach((e) => t.addEventListener(e, conferir)));
    stream.addEventListener('addtrack', conferir);
    stream.addEventListener('removetrack', conferir);
    conferir();
    return () => {
      faixas.forEach((t) => ['mute', 'unmute', 'ended'].forEach((e) => t.removeEventListener(e, conferir)));
      stream.removeEventListener('addtrack', conferir);
      stream.removeEventListener('removetrack', conferir);
    };
  }, [stream, faixa]);

  return chegando;
}

/** Quadrado de uma pessoa na chamada em grupo. */
export function QuadradoDaChamada({
  nome,
  stream,
  semVideo,
  tela,
  mudo,
  foto,
  mao,
  espelhar,
  semSom,
  pequeno,
  className,
}: {
  nome: string;
  stream: MediaStream | null;
  /** A pessoa está sem câmera e sem apresentar. */
  semVideo?: boolean;
  /** O vídeo é uma tela apresentada: aparece inteira, sem cortar. */
  tela?: boolean;
  mudo?: boolean;
  foto?: string | null;
  mao?: boolean;
  /** A própria câmera aparece como num espelho. */
  espelhar?: boolean;
  /** Não tocar o áudio (o próprio microfone). */
  semSom?: boolean;
  pequeno?: boolean;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const chegando = useVideoChegando(stream);
  const falando = useFalando(mudo ? null : stream);
  const mostraVideo = chegando && !semVideo;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
  }, [stream, mostraVideo]);

  return (
    <div
      className={clsx(
        'relative flex min-h-0 w-full items-center justify-center overflow-hidden rounded-2xl bg-[#3c4043]',
        className
      )}
    >
      {stream ? (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted={semSom}
          className={
            mostraVideo
              ? clsx('absolute inset-0 h-full w-full', tela ? 'bg-black object-contain' : 'object-cover', espelhar && '-scale-x-100')
              : 'pointer-events-none absolute left-0 top-0 h-px w-px opacity-0'
          }
        />
      ) : null}
      {!mostraVideo && (
        <>
          <FundoDaFoto foto={foto} />
          <span className={clsx('relative flex rounded-full ring-4', falando ? 'ligacao-voz ring-white' : 'ring-white/10')}>
            <FotoPessoa foto={foto} className={clsx('shadow-lg', pequeno ? 'h-12 w-12' : 'h-24 w-24')} />
          </span>
        </>
      )}
      <ContornoDoQuadrado falando={falando} mao={mao} />
      <span className="absolute right-2.5 top-2.5 z-20">
        <BolinhaDeVoz stream={stream} mudo={mudo} soFalando />
      </span>
      <EtiquetaDoNome nome={nome} mao={mao} tela={tela} />
    </div>
  );
}
