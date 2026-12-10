'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Maximize2, Mic, MicOff, PhoneOff, PictureInPicture2, Video, VideoOff } from 'lucide-react';
import type { NativeCallHook } from '@/hooks/useNativeWebRTCCall';
import { Pontinhos } from '@/components/conversas/Pontinhos';
import { AvatarFalando } from '@/components/conversas/ParticipanteDaChamada';

export type Borda = 'baixo' | 'topo' | 'esquerda' | 'direita';
/** Em qual borda a barrinha está e onde, ao longo dela (centro, em pixels). */
export type Doca = { borda: Borda; posicao: number };

/** Mantém o som da chamada quando os vídeos da tela cheia não estão montados. */
export function SomDaChamada({ streams }: { streams: Array<MediaStream | null> }) {
  return (
    <>
      {streams.map((s, i) => (s ? <Som key={`${s.id}-${i}`} stream={s} /> : null))}
    </>
  );
}

function Som({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

/** Chamada recolhida numa barra fina, presa a uma das bordas. Arraste para mudar de lugar. */
export function ChamadaDocada({
  call,
  doca,
  onMudar,
  nome,
  foto,
  situacao,
  chamando,
  vozes,
  onCartao,
  onAbrir,
}: {
  call: NativeCallHook;
  doca: Doca;
  onMudar: (doca: Doca) => void;
  nome: string;
  foto: string | null;
  situacao: string;
  /** Ainda não atenderam: mostra os pontinhos correndo. */
  chamando?: boolean;
  /** Áudios da chamada: a foto pulsa quando alguém fala. */
  vozes: Array<MediaStream | null>;
  onCartao: () => void;
  onAbrir: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pega = useRef<{ dx: number; dy: number } | null>(null);
  const [solta, setSolta] = useState<{ x: number; y: number } | null>(null);
  const [metade, setMetade] = useState(0);
  const deLado = doca.borda === 'esquerda' || doca.borda === 'direita';

  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setMetade((deLado ? el.offsetHeight : el.offsetWidth) / 2);
  }, [deLado, nome, situacao]);

  const tela = deLado ? window.innerHeight : window.innerWidth;
  const centro = Math.min(Math.max(doca.posicao, metade + 8), Math.max(metade + 8, tela - metade - 8));

  const estilo: React.CSSProperties = solta
    ? { left: solta.x, top: solta.y }
    : deLado
      ? { top: centro, transform: 'translateY(-50%)', [doca.borda === 'esquerda' ? 'left' : 'right']: 0 }
      : { left: centro, transform: 'translateX(-50%)', [doca.borda === 'topo' ? 'top' : 'bottom']: 0 };

  const soltar = (e: React.PointerEvent) => {
    if (!pega.current) return;
    pega.current = null;
    if (!solta) return;
    // Gruda na borda mais perto de onde o mouse foi solto.
    const distancias: Array<[Borda, number]> = [
      ['esquerda', e.clientX],
      ['direita', window.innerWidth - e.clientX],
      ['topo', e.clientY],
      ['baixo', window.innerHeight - e.clientY],
    ];
    const [borda] = distancias.sort((a, b) => a[1] - b[1])[0];
    onMudar({ borda, posicao: borda === 'esquerda' || borda === 'direita' ? e.clientY : e.clientX });
    setSolta(null);
  };

  const botao = (rotulo: string, aoClicar: () => void, cor: string, icone: ReactNode) => (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={aoClicar}
      className={clsx('chamada-botao flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', cor)}
      aria-label={rotulo}
      title={rotulo}
    >
      {icone}
    </button>
  );
  const neutro = 'bg-white/10 hover:bg-white/20';

  return (
    <div
      ref={ref}
      style={estilo}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        pega.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (pega.current) setSolta({ x: e.clientX - pega.current.dx, y: e.clientY - pega.current.dy });
      }}
      onPointerUp={soltar}
      onPointerCancel={soltar}
      className={clsx(
        'ligacao-cartao-entra fixed z-[210] flex touch-none select-none items-center gap-2 border border-white/10 bg-[#202124] text-white shadow-2xl',
        'cursor-grab active:cursor-grabbing',
        deLado ? 'flex-col px-1.5 py-2.5' : 'h-12 px-2.5',
        solta
          ? 'rounded-xl'
          : doca.borda === 'baixo'
            ? 'rounded-t-xl border-b-0'
            : doca.borda === 'topo'
              ? 'rounded-b-xl border-t-0'
              : doca.borda === 'esquerda'
                ? 'rounded-r-xl border-l-0'
                : 'rounded-l-xl border-r-0'
      )}
      role="group"
      aria-label={`Chamada com ${nome}`}
    >
      <span title={`${nome} · ${situacao}`}>
        <AvatarFalando foto={foto} streams={vozes} className="h-8 w-8" />
      </span>
      {deLado ? null : (
        <div className="mr-1 min-w-0 max-w-[11rem] leading-tight">
          <p className="truncate text-[13px] font-semibold">{nome}</p>
          <p className="truncate text-[11px] text-white/60">
            {situacao}
            {chamando ? <Pontinhos /> : null}
          </p>
        </div>
      )}
      {botao(
        call.micMuted ? 'Ligar microfone' : 'Desligar microfone',
        call.toggleMic,
        call.micMuted ? 'bg-red-100 text-red-700 hover:bg-red-200' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200',
        call.micMuted ? <MicOff size={16} /> : <Mic size={16} />
      )}
      {botao(
        call.camOff || call.isScreenSharing ? 'Ligar câmera' : 'Desligar câmera',
        () => void call.toggleCam(),
        call.camOff || call.isScreenSharing
          ? 'bg-red-100 text-red-700 hover:bg-red-200'
          : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200',
        call.camOff || call.isScreenSharing ? <VideoOff size={16} /> : <Video size={16} />
      )}
      {botao('Encerrar chamada', call.endCall, 'bg-red-600 hover:bg-red-500', <PhoneOff size={16} />)}
      {botao('Voltar ao cartão', onCartao, neutro, <PictureInPicture2 size={16} />)}
      {botao('Abrir chamada', onAbrir, neutro, <Maximize2 size={15} />)}
    </div>
  );
}
