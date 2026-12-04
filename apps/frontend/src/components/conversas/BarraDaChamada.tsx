'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import {
  Check,
  ChevronUp,
  Hand,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  MoreVertical,
  PhoneOff,
  Smile,
  UserPlus,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import type { NativeCallHook } from '@/hooks/useNativeWebRTCCall';

const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🎉', '😢', '👎'];
const SO_EM_VIDEO = 'Disponível em chamadas de vídeo';

type Menu = 'mic' | 'camera' | 'emoji' | 'mais' | null;

/** Barra de botões da chamada, no desenho do Meet. */
export function BarraDaChamada({
  call,
  semCamera,
  onMinimizar,
  onConversa,
  onPessoas,
  compacta,
}: {
  call: NativeCallHook;
  /** Não dá para usar a câmera nesta chamada (grupo de voz). */
  semCamera: boolean;
  onMinimizar?: () => void;
  /** No cartão minimizado: só microfone, câmera e desligar. */
  compacta?: boolean;
  onConversa?: () => void;
  onPessoas?: () => void;
}) {
  const { micMuted, camOff, callIsVideo, isGroupCall, isScreenSharing, minhaMao, phase, localStream } = call;
  const [menu, setMenu] = useState<Menu>(null);
  const [dispositivos, setDispositivos] = useState<MediaDeviceInfo[]>([]);
  const conectada = phase === 'connected';
  const raiz = useRef<HTMLDivElement>(null);
  const temCamera = !!localStream?.getVideoTracks().length;

  useEffect(() => {
    if (!menu) return;
    const fora = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [menu]);

  useEffect(() => {
    if (menu !== 'mic' && menu !== 'camera') return;
    void navigator.mediaDevices?.enumerateDevices().then(setDispositivos);
  }, [menu]);

  const alternar = (qual: Exclude<Menu, null>) => setMenu((v) => (v === qual ? null : qual));
  const fechar = (acao: () => void) => () => {
    setMenu(null);
    acao();
  };

  const redondo =
    'chamada-botao flex h-12 w-12 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40';
  const normal = 'rounded-lg bg-[#333537] hover:bg-[#444648]';
  const aceso = 'rounded-lg bg-white text-gray-900';

  const listaDe = (tipo: 'audio' | 'video') => {
    const emUso = localStream?.getTracks().find((t) => t.kind === tipo)?.getSettings().deviceId;
    const lista = dispositivos.filter((d) => d.kind === `${tipo}input` && d.deviceId);
    return (
      <Caixa>
        <p className="px-3 pb-1 pt-1.5 text-xs text-white/55">{tipo === 'audio' ? 'Microfone' : 'Câmera'}</p>
        {lista.length === 0 ? <p className="px-3 py-2 text-sm text-white/70">Nenhum encontrado</p> : null}
        {lista.map((d, i) => (
          <Item key={d.deviceId} onClick={fechar(() => void call.trocarDispositivo(tipo, d.deviceId))}>
            <span className="flex w-4 shrink-0 justify-center">{d.deviceId === emUso ? <Check size={15} /> : null}</span>
            <span className="truncate">{d.label || `${tipo === 'audio' ? 'Microfone' : 'Câmera'} ${i + 1}`}</span>
          </Item>
        ))}
      </Caixa>
    );
  };

  /** Botão de ligar/desligar com a setinha de opções, num bloco só. */
  const duplo = (
    tipo: 'mic' | 'camera',
    desligado: boolean,
    indisponivel: boolean,
    rotulo: string,
    aoClicar: () => void,
    icone: ReactNode
  ) => (
    <div
      className={clsx(
        'relative flex shrink-0 items-center rounded-lg transition-colors duration-200',
        desligado ? 'bg-red-950' : 'bg-emerald-900'
      )}
    >
      {compacta ? null : (
        <button
          type="button"
          onClick={() => alternar(tipo)}
          disabled={indisponivel || (tipo === 'camera' && !temCamera)}
          className="chamada-botao flex h-12 w-8 items-center justify-center rounded-lg text-white/90 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={tipo === 'mic' ? 'Escolher microfone' : 'Escolher câmera'}
          aria-expanded={menu === tipo}
        >
          {tipo === 'mic' ? <MoreHorizontal size={17} /> : <ChevronUp size={17} />}
        </button>
      )}
      {/* Chave: o ícone desliza para a direita quando ligado e para a esquerda quando desligado. */}
      <button
        type="button"
        role="switch"
        aria-checked={!desligado}
        onClick={aoClicar}
        disabled={indisponivel}
        className={clsx(
          'group/chave chamada-chave relative h-12 w-[5.25rem] shrink-0 rounded-lg transition-colors duration-200 disabled:cursor-not-allowed',
          desligado ? 'bg-red-900/70' : 'bg-emerald-700/80'
        )}
        aria-label={tipo === 'mic' ? 'Microfone' : 'Câmera'}
        title={indisponivel ? SO_EM_VIDEO : rotulo}
      >
        <span
          className={clsx(
            'absolute left-1 top-1 flex h-10 w-10 items-center justify-center rounded-md shadow transition-all duration-200 ease-out motion-reduce:transition-none',
            desligado ? 'translate-x-0 bg-red-100 text-red-700' : 'translate-x-9 bg-emerald-100 text-emerald-700',
            // No passar do mouse escurece um tom, na mesma cor.
            !indisponivel && (desligado ? 'group-hover/chave:bg-red-200' : 'group-hover/chave:bg-emerald-200')
          )}
        >
          {icone}
        </span>
      </button>
      {menu === tipo ? listaDe(tipo === 'mic' ? 'audio' : 'video') : null}
    </div>
  );

  return (
      <div
        ref={raiz}
        className={clsx(
          'pointer-events-auto relative flex max-w-full flex-wrap items-center justify-center rounded-xl',
          compacta ? 'gap-1.5 bg-black/35 p-2' : 'gap-1.5 bg-[#1e1f20] p-2 sm:gap-2.5'
        )}
      >
        {duplo(
          'mic',
          micMuted,
          false,
          micMuted ? 'Ligar microfone' : 'Desligar microfone',
          call.toggleMic,
          micMuted ? <MicOff size={21} /> : <Mic size={21} />
        )}
        {duplo(
          'camera',
          camOff || semCamera,
          semCamera,
          camOff || semCamera ? 'Ligar câmera' : 'Desligar câmera',
          call.toggleCam,
          camOff || semCamera ? <VideoOff size={21} /> : <Video size={21} />
        )}
        {compacta ? null : (
          <>
        <button
          type="button"
          onClick={() => void call.toggleScreenShare()}
          disabled={!callIsVideo || isGroupCall || !conectada}
          className={clsx(redondo, isScreenSharing ? aceso : normal)}
          aria-label={isScreenSharing ? 'Parar de apresentar' : 'Apresentar a tela'}
          title={
            !callIsVideo
              ? SO_EM_VIDEO
              : isGroupCall
                ? 'Não disponível em chamada em grupo'
                : isScreenSharing
                  ? 'Parar de apresentar'
                  : 'Apresentar a tela'
          }
        >
          <MonitorUp size={21} />
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => alternar('emoji')}
            disabled={!conectada}
            className={clsx(redondo, menu === 'emoji' ? aceso : normal)}
            aria-label="Enviar reação"
            title="Enviar reação"
          >
            <Smile size={21} />
          </button>
          {menu === 'emoji' ? (
            <div className="app-popover-panel absolute bottom-[3.75rem] left-1/2 flex -translate-x-1/2 gap-1 rounded-xl bg-[#2b2d2f] p-1.5 shadow-2xl">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => call.enviarReacao(e)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-xl transition-transform hover:scale-125 hover:bg-white/10"
                >
                  {e}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={call.alternarMao}
          disabled={!conectada}
          className={clsx(redondo, minhaMao ? aceso : normal)}
          aria-label={minhaMao ? 'Baixar a mão' : 'Levantar a mão'}
          title={minhaMao ? 'Baixar a mão' : 'Levantar a mão'}
        >
          <Hand size={21} />
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => alternar('mais')}
            className="chamada-botao flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#333537] hover:bg-[#444648]"
            aria-label="Mais opções"
            title="Mais opções"
            aria-expanded={menu === 'mais'}
          >
            <MoreVertical size={21} />
          </button>
          {menu === 'mais' ? (
            <Caixa>
              <Item
                onClick={fechar(() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void document.documentElement.requestFullscreen?.();
                })}
              >
                <Maximize size={16} /> Tela cheia
              </Item>
              <Item onClick={fechar(() => onMinimizar?.())}>
                <Minimize2 size={16} /> Minimizar chamada
              </Item>
              {onConversa ? (
                <Item onClick={fechar(onConversa)}>
                  <MessageSquare size={16} /> Conversa
                </Item>
              ) : null}
              {onPessoas ? (
                <Item onClick={fechar(onPessoas)}>
                  {isGroupCall ? <Users size={16} /> : <UserPlus size={16} />}
                  {isGroupCall ? 'Participantes' : 'Adicionar pessoas'}
                </Item>
              ) : null}
            </Caixa>
          ) : null}
        </div>
          </>
        )}
        <button
          type="button"
          onClick={call.endCall}
          className="chamada-botao flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-red-600 hover:bg-red-500"
          aria-label="Encerrar chamada"
          title="Encerrar chamada"
        >
          <PhoneOff size={22} />
        </button>
      </div>
  );
}

function Caixa({ children }: { children: ReactNode }) {
  return (
    <div
      className="absolute bottom-[3.75rem] left-1/2 w-64 -translate-x-1/2 overflow-hidden rounded-xl bg-[#2b2d2f] py-1 text-white shadow-2xl"
    >
      {children}
    </div>
  );
}

function Item({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-white/10">
      {children}
    </button>
  );
}
