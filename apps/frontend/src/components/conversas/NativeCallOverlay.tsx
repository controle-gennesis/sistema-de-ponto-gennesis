'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Hand, Minimize2, Maximize2, Minus, MessageSquare, UserPlus } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NativeCallHook } from '@/hooks/useNativeWebRTCCall';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import api from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'react-hot-toast';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { FotoPessoa } from '@/components/conversas/FotoPessoa';
import { BarraDaChamada } from '@/components/conversas/BarraDaChamada';
import { Pontinhos } from '@/components/conversas/Pontinhos';
import { ChamadaDocada, SomDaChamada, type Doca } from '@/components/conversas/ChamadaDocada';
import {
  AvatarFalando,
  BolinhaDeVoz,
  ContornoDoQuadrado,
  EtiquetaDoNome,
  FundoDaFoto,
  QuadradoDaChamada,
} from '@/components/conversas/ParticipanteDaChamada';
import {
  AdicionarNaChamada,
  ConversaDaChamada,
  ehConversa,
  ParticipantesDaChamada,
  type MensagemDaChamada,
} from '@/components/conversas/PaineisDaChamada';
import { useFalando } from '@/hooks/useFalando';

function CallAvatar({ photoUrl, sizeClass, ringClass = '' }: { photoUrl?: string | null; sizeClass: string; ringClass?: string }) {
  return <FotoPessoa foto={photoUrl} className={`shadow-lg ${sizeClass} ${ringClass}`} />;
}

export function NativeCallOverlay({
  call,
  peerAvatarUrl,
  localAvatarUrl,
  localDisplayName
}: {
  call: NativeCallHook;
  peerAvatarUrl?: string | null;
  localAvatarUrl?: string | null;
  localDisplayName?: string | null;
}) {
  const {
    phase,
    incoming,
    localStream,
    remoteStream,
    micMuted,
    camOff,
    peerName,
    callIsVideo,
    isScreenSharing,
    remoteMedia,
    activeChatId,
    callSideChatId,
    callDurationSec,
    callQuality,
    callLatencyMs,
    packetLossPct,
    wsConnectionState,
    acceptIncoming,
    rejectIncoming,
    endCall,
    toggleMic,
    toggleCam,
    toggleScreenShare,
    isGroupCall,
    groupPeers,
    groupCallLocked,
    groupPendingJoinIds,
    groupInviteLink,
    setGroupLock,
    muteGroupPeer,
    kickGroupPeer,
    approveGroupJoin,
    inviteMoreToGroupCall,
    addPeopleToCall,
    getCallPeerUserId,
  } = call;

  /** Foto de quem estava sendo chamado: o cartão de recusada aparece depois que a ligação já fechou. */
  const ultimaFotoRef = useRef<string | null>(null);
  const localPipRef = useRef<HTMLVideoElement>(null);
  const localMainRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const remotePipRef = useRef<HTMLVideoElement>(null);
  const dragStateRef = useRef<{ active: boolean; dx: number; dy: number }>({ active: false, dx: 0, dy: 0 });
  const [primaryView, setPrimaryView] = useState<'remote' | 'local'>('remote');
  /** Posição enquanto o seu quadrado é arrastado; ao soltar, ele vai para um canto. */
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const [pipCanto, setPipCanto] = useState({ cima: false, esquerda: false });
  const [isMinimized, setIsMinimized] = useState(false);
  const [minimizedPos, setMinimizedPos] = useState<{ x: number; y: number } | null>(null);
  const [isCallChatOpen, setIsCallChatOpen] = useState(false);
  const [isGroupPanelOpen, setIsGroupPanelOpen] = useState(false);
  const [addParticipantOpen, setAddParticipantOpen] = useState(false);
  const [callMessage, setCallMessage] = useState('');
  /** Preenchido quando a chamada está recolhida na barrinha da borda. */
  const [doca, setDoca] = useState<Doca | null>(null);
  /** Animação em curso entre a tela cheia e o cartão. */
  const [animando, setAnimando] = useState<'minimizar' | 'maximizar' | null>(null);
  const minimizar = () => {
    setAnimando('minimizar');
    window.setTimeout(() => {
      setIsMinimized(true);
      setAnimando(null);
    }, 220);
  };
  const maximizar = () => {
    setAnimando('maximizar');
    window.setTimeout(() => {
      setDoca(null);
      setIsMinimized(false);
      setAnimando(null);
    }, 140);
  };
  const prevMinimizedRef = useRef(false);
  const minimizedCardRef = useRef<HTMLDivElement>(null);
  const minDragStateRef = useRef<{ active: boolean; dx: number; dy: number }>({ active: false, dx: 0, dy: 0 });
  const queryClient = useQueryClient();
  const { user } = usePermissions();
  /** Como no Meet, a ligação é sempre escura, qualquer que seja o tema. */
  const isDark = true;

  /** Fotos atuais das pessoas (mesma consulta da tela de conversas). */
  const { data: pessoas } = useQuery({
    queryKey: ['chatUsers'],
    queryFn: async () => {
      const res = await api.get('/chats/direct/users');
      return (res.data?.data ?? []) as Array<{ id: string; name: string; profilePhotoUrl?: string | null }>;
    },
    enabled: phase !== 'idle',
    staleTime: 5 * 60 * 1000,
  });
  const fotoDe = (id?: string | null) => pessoas?.find((p) => p.id === id)?.profilePhotoUrl ?? null;

  /** Atualiza quando o par desliga/liga câmera (`muted`/eventos nos tracks mudam sem trocar o objeto MediaStream). */
  const [remoteHasLiveVideo, setRemoteHasLiveVideo] = useState(false);

  useEffect(() => {
    if (!remoteStream) {
      setRemoteHasLiveVideo(false);
      return;
    }

    const update = () => {
      setRemoteHasLiveVideo(
        remoteStream.getVideoTracks().some(
          (t) => t.kind === 'video' && t.readyState === 'live' && t.enabled && !t.muted
        )
      );
    };

    const subscribeTrack = (t: MediaStreamTrack) => {
      t.addEventListener('mute', update);
      t.addEventListener('unmute', update);
      t.addEventListener('ended', update);
    };

    const unsubscribeTrack = (t: MediaStreamTrack) => {
      t.removeEventListener('mute', update);
      t.removeEventListener('unmute', update);
      t.removeEventListener('ended', update);
    };

    const onAddTrack = (ev: MediaStreamTrackEvent) => {
      subscribeTrack(ev.track);
      update();
    };

    const onRemoveTrack = (ev: MediaStreamTrackEvent) => {
      unsubscribeTrack(ev.track);
      update();
    };

    remoteStream.getVideoTracks().forEach(subscribeTrack);
    remoteStream.addEventListener('addtrack', onAddTrack);
    remoteStream.addEventListener('removetrack', onRemoveTrack);
    update();

    return () => {
      remoteStream.getVideoTracks().forEach(unsubscribeTrack);
      remoteStream.removeEventListener('addtrack', onAddTrack);
      remoteStream.removeEventListener('removetrack', onRemoveTrack);
    };
  }, [remoteStream]);

  const showRemoteVideo = remoteHasLiveVideo && !remoteMedia?.camOff;
  const remotoFala = useFalando(remoteStream);
  const euFalo = useFalando(localStream);
  const semCameraLocal = !localStream || localStream.getVideoTracks().length === 0;
  const cameraIndisponivel = !localStream;
  const showMain = phase === 'calling' || phase === 'connected';
  const showIncoming = phase === 'ringing' && incoming;

  /** Re-anexar streams sempre que o DOM dos &lt;video&gt; mudar (minimizar, trocar foco PiP/principal — refs montam de novo mas o objeto MediaStream não muda). */
  useEffect(() => {
    const bindLocal = () => {
      [localPipRef.current, localMainRef.current].forEach((el) => {
        if (!el) return;
        el.srcObject = localStream;
        void el.play().catch(() => {});
      });
    };
    bindLocal();
    const raf = requestAnimationFrame(bindLocal);
    return () => cancelAnimationFrame(raf);
  }, [localStream, isMinimized, primaryView, showMain]);

  useEffect(() => {
    const bindRemote = () => {
      [remoteRef.current, remotePipRef.current].forEach((el) => {
        if (!el) return;
        el.srcObject = remoteStream;
        void el.play().catch(() => {});
      });
    };
    bindRemote();
    const raf = requestAnimationFrame(bindRemote);
    return () => cancelAnimationFrame(raf);
  }, [remoteStream, isMinimized, primaryView, showMain]);

  useEffect(() => {
    if (phase === 'idle') {
      setPrimaryView('remote');
      setPipPos(null);
      setPipCanto({ cima: false, esquerda: false });
      setIsMinimized(false);
      setMinimizedPos(null);
      setDoca(null);
      setIsCallChatOpen(false);
      setCallMessage('');
      setAddParticipantOpen(false);
      setIsGroupPanelOpen(false);
    }
  }, [phase]);

  useEffect(() => {
    if (primaryView === 'local' && semCameraLocal) {
      setPrimaryView('remote');
    }
  }, [primaryView, semCameraLocal]);

  useEffect(() => {
    const voltarAoCanto = () => {
      dragStateRef.current.active = false;
      minDragStateRef.current.active = false;
      setPipPos(null);
      setMinimizedPos(null);
    };
    window.addEventListener('resize', voltarAoCanto);
    return () => window.removeEventListener('resize', voltarAoCanto);
  }, []);

  useEffect(() => {
    if (prevMinimizedRef.current && !isMinimized) {
      setPipPos(null);
    }
    prevMinimizedRef.current = isMinimized;
  }, [isMinimized]);

  if (typeof document === 'undefined') return null;

  const peerLabel = peerName || incoming?.from.name || 'Contato';
  const peerPhoto = peerAvatarUrl ?? fotoDe(incoming?.from.id || getCallPeerUserId());
  const localLabel = localDisplayName || 'Você';
  if (showMain) ultimaFotoRef.current = peerPhoto ?? null;
  const amHost = isGroupCall && !Object.values(groupPeers).some((p) => p.isHost);
  const showLocalAsMain = primaryView === 'local' && !semCameraLocal;
  const chatIdForCallMessages =
    isGroupCall && callSideChatId ? callSideChatId : activeChatId;
  const canUseCallChat = !!chatIdForCallMessages && phase === 'connected';

  const { data: callChatData } = useQuery({
    queryKey: ['native-call-chat', chatIdForCallMessages],
    queryFn: async () => {
      if (!chatIdForCallMessages) return null;
      const res = await api.get(`/chats/direct/${chatIdForCallMessages}`);
      return res.data?.data ?? null;
    },
    enabled: canUseCallChat,
    refetchInterval: canUseCallChat && isCallChatOpen ? 3000 : false,
  });

  const { data: groupChatForInvite } = useQuery({
    queryKey: ['native-call-group-invite', activeChatId],
    queryFn: async () => {
      if (!activeChatId) return null;
      const res = await api.get(`/chats/direct/${activeChatId}`);
      return res.data?.data as {
        chatType?: string;
        groupName?: string | null;
        groupAvatarUrl?: string | null;
        participants?: Array<{ userId: string; user?: { name?: string | null } | null }>;
      } | null;
    },
    enabled: Boolean(isGroupCall && activeChatId && phase === 'connected'),
  });

  // Chamada 1:1 (ou 1:1 que virou grupo): qualquer usuário pode ser adicionado.
  const needsOpenInviteList =
    phase === 'connected' && (!isGroupCall || (!!groupChatForInvite && groupChatForInvite.chatType !== 'GROUP'));
  const { data: openInviteUsers } = useQuery({
    queryKey: ['native-call-open-invite-users'],
    queryFn: async () => {
      const res = await api.get('/chats/direct/users');
      return (res.data?.data ?? []) as Array<{ id: string; name: string }>;
    },
    enabled: needsOpenInviteList && (addParticipantOpen || isGroupCall),
    staleTime: 60_000,
  });

  const eligibleAddParticipants = useMemo(() => {
    if (!groupChatForInvite || groupChatForInvite.chatType !== 'GROUP') {
      if (!needsOpenInviteList) return [];
      return (openInviteUsers ?? [])
        .filter((u) => u.id && u.id !== user?.id && u.id !== getCallPeerUserId() && !groupPeers[u.id])
        .map((u) => ({ userId: u.id, user: { name: u.name } }));
    }
    const parts = groupChatForInvite.participants ?? [];
    return parts.filter((p) => {
      if (!p.userId || p.userId === user?.id) return false;
      if (groupPeers[p.userId]) return false;
      return true;
    });
  }, [groupChatForInvite, groupPeers, user?.id, needsOpenInviteList, openInviteUsers, getCallPeerUserId]);

  const sendMessageMutation = useMutation({
    mutationFn: async () => {
      if (!chatIdForCallMessages || !callMessage.trim()) return;
      const fd = new FormData();
      fd.append('chatId', chatIdForCallMessages);
      fd.append('content', callMessage.trim());
      await api.post('/chats/direct/messages', fd);
    },
    onSuccess: async () => {
      setCallMessage('');
      await queryClient.invalidateQueries({ queryKey: ['native-call-chat', chatIdForCallMessages] });
      await queryClient.invalidateQueries({ queryKey: ['directChat', chatIdForCallMessages] });
      await queryClient.invalidateQueries({ queryKey: ['directChats'] });
    }
  });

  const callMessages = useMemo(
    () => ((callChatData?.messages ?? []) as MensagemDaChamada[]).filter(ehConversa).slice(-50),
    [callChatData]
  );

  const durationLabel = useMemo(() => {
    const mm = Math.floor(callDurationSec / 60).toString().padStart(2, '0');
    const ss = (callDurationSec % 60).toString().padStart(2, '0');
    return `${mm}:${ss}`;
  }, [callDurationSec]);

  const footerTextClass = 'text-white/60';
  const glassBtnClass = 'bg-black/50 hover:bg-black/70 text-white';
  const controlBtnClass = 'bg-[#333537] hover:bg-[#444648] text-white';
  const ladoBtnClass = (aberto: boolean) =>
    `chamada-botao flex size-12 items-center justify-center rounded-lg ${
      aberto ? 'bg-[#a8c7fa] text-[#062e6f] hover:bg-[#c2d7fb]' : 'bg-[#333537] text-white hover:bg-[#444648]'
    }`;

  const sortedGroupEntries = useMemo(
    () => Object.entries(groupPeers).sort(([a], [b]) => a.localeCompare(b)),
    [groupPeers]
  );

  const groupTileCount = 1 + sortedGroupEntries.length;
  /** Grupo de verdade tem nome e foto; 1:1 que virou grupo não. */
  const grupo = groupChatForInvite?.chatType === 'GROUP' ? groupChatForInvite : null;
  const nomeDaChamada = isGroupCall ? grupo?.groupName || 'Chamada em grupo' : peerLabel;
  const fotoDaChamada = isGroupCall ? grupo?.groupAvatarUrl ?? null : peerPhoto;
  const vozes = isGroupCall
    ? [localStream, ...sortedGroupEntries.map(([, p]) => p.stream)]
    : [localStream, remoteStream];

  const recusada = !showMain && !showIncoming ? call.recusada : null;
  if (recusada) {
    return createPortal(
      <div
        className="ligacao-cartao-entra fixed bottom-4 right-4 z-[210] w-[278px] rounded-2xl border border-white/10 bg-[#202124] p-4 text-white shadow-2xl"
        role="alertdialog"
        aria-modal="false"
        aria-labelledby="native-call-recusada"
      >
        <div className="flex min-w-0 flex-col items-center gap-3 pt-2 text-center">
          <CallAvatar photoUrl={ultimaFotoRef.current} sizeClass="h-20 w-20" />
          <div className="w-full min-w-0 space-y-1">
            <p className="truncate text-base font-semibold leading-tight">{recusada.nome}</p>
            <p id="native-call-recusada" className="text-xs font-medium text-red-300">
              {recusada.video ? 'Videochamada recusada' : 'Ligação recusada'}
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={call.fecharRecusada}
            className="flex h-11 items-center justify-center rounded-lg bg-white/10 text-sm font-semibold hover:bg-white/15"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={() => void call.startOutgoing(recusada.chatId, recusada.peerUserId, recusada.nome, recusada.video)}
            className="flex h-11 items-center justify-center rounded-lg bg-green-600 text-sm font-semibold hover:bg-green-500"
          >
            Ligar de novo
          </button>
        </div>
      </div>,
      document.body
    );
  }

  if (!showMain && !showIncoming) return null;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const rect = target.getBoundingClientRect();
    dragStateRef.current = {
      active: true,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top
    };
    if (!pipPos) {
      setPipPos({ x: rect.left, y: rect.top });
    }
  };

  const onDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const pipWidth = event.currentTarget.offsetWidth;
    const pipHeight = event.currentTarget.offsetHeight;
    // Fica sempre entre o cabeçalho e a barra de botões, sem cobrir nenhum dos dois.
    const x = Math.max(12, Math.min(event.clientX - dragStateRef.current.dx, window.innerWidth - pipWidth - 12));
    const y = Math.max(72, Math.min(event.clientY - dragStateRef.current.dy, window.innerHeight - pipHeight - 112));
    setPipPos({ x, y });
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    const quadrado = event.currentTarget;
    if (quadrado.hasPointerCapture(event.pointerId)) {
      quadrado.releasePointerCapture(event.pointerId);
    }
    // Encaixa no canto mais perto de onde foi solto, deslizando até lá.
    const antes = quadrado.getBoundingClientRect();
    flushSync(() => {
      setPipCanto({
        cima: antes.top + antes.height / 2 < window.innerHeight / 2,
        esquerda: antes.left + antes.width / 2 < window.innerWidth / 2,
      });
      setPipPos(null);
    });
    const depois = quadrado.getBoundingClientRect();
    quadrado.animate(
      [{ transform: `translate(${antes.left - depois.left}px, ${antes.top - depois.top}px)` }, { transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
    );
  };

  const painelAberto = isCallChatOpen || addParticipantOpen || isGroupPanelOpen;
  const arrastarQuadrado = {
    style: pipPos
      ? { left: pipPos.x, top: pipPos.y }
      : {
          ...(pipCanto.cima ? { top: 76 } : { bottom: 112 }),
          ...(pipCanto.esquerda ? { left: 28 } : { right: painelAberto ? 408 : 28 }),
        },
    onPointerDown: startDrag,
    onPointerMove: onDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
  };

  const startMinDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const card = minimizedCardRef.current;
    if (!card) return;
    card.setPointerCapture(event.pointerId);
    const rect = card.getBoundingClientRect();
    minDragStateRef.current = {
      active: true,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top
    };
    if (!minimizedPos) {
      setMinimizedPos({ x: rect.left, y: rect.top });
    }
  };

  const onMinDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!minDragStateRef.current.active) return;
    const card = minimizedCardRef.current;
    const w = card?.offsetWidth ?? 340;
    const h = card?.offsetHeight ?? 140;
    const x = Math.min(Math.max(8, event.clientX - minDragStateRef.current.dx), window.innerWidth - w - 8);
    const y = Math.min(Math.max(8, event.clientY - minDragStateRef.current.dy), window.innerHeight - h - 8);
    setMinimizedPos({ x, y });
  };

  const endMinDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!minDragStateRef.current.active) return;
    minDragStateRef.current.active = false;
    if (minimizedCardRef.current?.hasPointerCapture(event.pointerId)) {
      minimizedCardRef.current.releasePointerCapture(event.pointerId);
    }
  };

  if (showIncoming && !showMain) {
    return createPortal(
      <div
        className="ligacao-cartao-entra fixed bottom-4 right-4 z-[210] w-[278px] rounded-2xl border border-white/10 bg-[#202124] p-4 text-white shadow-2xl"
        role="dialog"
        aria-modal="false"
        aria-labelledby="native-call-incoming-title"
      >
        <div className="flex min-w-0 flex-col items-center gap-3 pt-2 text-center">
          <span className="ligacao-voz flex rounded-full">
            <CallAvatar photoUrl={peerPhoto} sizeClass="h-20 w-20" />
          </span>
          <div className="w-full min-w-0 space-y-1">
            <p className="truncate text-base font-semibold leading-tight">{incoming!.from.name}</p>
            <p id="native-call-incoming-title" className={`text-xs ${footerTextClass}`}>
              {incoming!.isGroupCall
                ? incoming!.video ? 'Videochamada em grupo' : 'Chamada em grupo'
                : incoming!.video ? 'Videochamada recebida' : 'Ligação de voz recebida'}
              <Pontinhos />
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={rejectIncoming}
            className="flex h-11 items-center justify-center rounded-lg bg-red-600 text-sm font-semibold hover:bg-red-500"
          >
            Recusar
          </button>
          <button
            type="button"
            onClick={() => void acceptIncoming()}
            className="flex h-11 items-center justify-center rounded-lg bg-green-600 text-sm font-semibold hover:bg-green-500"
          >
            Atender
          </button>
        </div>
      </div>,
      document.body
    );
  }

  const situacaoCurta = isGroupCall
    ? `${1 + Object.keys(groupPeers).length} na chamada · ${durationLabel}`
    : phase === 'connected'
      ? `Em chamada · ${durationLabel}`
      : 'Chamando';
  // Sem a tela cheia não há <video>: o som sai por aqui.
  const som = (
    <SomDaChamada streams={isGroupCall ? sortedGroupEntries.map(([, p]) => p.stream) : [remoteStream]} />
  );

  if (showMain && isMinimized && doca) {
    return createPortal(
      <>
        {som}
        <ChamadaDocada
          call={call}
          doca={doca}
          onMudar={setDoca}
          nome={nomeDaChamada}
          foto={fotoDaChamada}
          vozes={vozes}
          situacao={situacaoCurta}
          chamando={!isGroupCall && phase !== 'connected'}
          onCartao={() => setDoca(null)}
          onAbrir={maximizar}
        />
      </>,
      document.body
    );
  }

  if (showMain && isMinimized) {
    return createPortal(
      <>
      {som}
      <div
        ref={minimizedCardRef}
        className={`${animando === 'maximizar' ? 'ligacao-cartao-sai' : 'ligacao-cartao-entra'} fixed z-[210] w-[278px] touch-none rounded-2xl p-4 shadow-2xl backdrop-blur-md ${isDark ? 'border border-white/10 bg-[#202124] text-white' : 'border border-gray-300 bg-white/95 text-gray-900'} ${minimizedPos ? '' : 'bottom-4 right-4'}`}
        style={minimizedPos ? { left: minimizedPos.x, top: minimizedPos.y } : undefined}
        onPointerMove={onMinDrag}
        onPointerUp={endMinDrag}
        onPointerCancel={endMinDrag}
        onDragStart={(e) => e.preventDefault()}
      >
        {/* Foto no meio, com o nome e a situação embaixo; esse bloco também arrasta o cartão. */}
        <div
          className="mb-4 flex min-w-0 cursor-grab touch-none select-none flex-col items-center gap-3 pt-2 text-center active:cursor-grabbing"
          onPointerDown={startMinDrag}
        >
          <AvatarFalando foto={fotoDaChamada} streams={vozes} className="h-20 w-20" />
          <div className="w-full min-w-0 space-y-1">
            <p className="truncate text-base font-semibold leading-tight">{nomeDaChamada}</p>
            <p className={`text-xs ${footerTextClass}`}>
              {isScreenSharing
                ? `Você está apresentando · ${durationLabel}`
                : isGroupCall
                ? `${1 + Object.keys(groupPeers).length} na chamada · ${durationLabel}`
                : phase === 'connected'
                  ? `Em chamada · ${durationLabel}`
                  : (
                    <>
                      Chamando
                      <Pontinhos />
                    </>
                  )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setDoca({ borda: 'baixo', posicao: window.innerWidth - 220 })}
          className={`absolute left-4 top-4 rounded-md p-1.5 ${controlBtnClass}`}
          aria-label="Minimizar para a barra"
          title="Minimizar para a barra"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={maximizar}
          className={`absolute right-4 top-4 rounded-md p-1.5 ${controlBtnClass}`}
          aria-label="Abrir chamada"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        <div className="flex justify-center" onPointerDown={(e) => e.stopPropagation()}>
          <BarraDaChamada
            compacta
            call={call}
            semCamera={cameraIndisponivel}
          />
        </div>
      </div>
      </>,
      document.body
    );
  }

  /** Com um painel aberto, o vídeo encolhe para o lado em vez de ficar por baixo. */
  const abrirPainel = (qual: 'conversa' | 'adicionar' | 'participantes') => {
    setIsCallChatOpen((v) => (qual === 'conversa' ? !v : false));
    setIsGroupPanelOpen((v) => (qual === 'participantes' ? !v : false));
    setAddParticipantOpen((v) => (qual === 'adicionar' ? !v : false));
  };
  const estado =
    phase === 'calling'
      ? isGroupCall
        ? 'Convidando participantes'
        : 'Chamando'
      : durationLabel;
  /** Só a minha visão é espelhada; quem recebe vê normal. A tela compartilhada nunca é invertida. */
  const espelho = isScreenSharing ? '' : '-scale-x-100';
  const ajusteLocal = isScreenSharing ? 'bg-black object-contain' : 'object-cover';
  const ajusteRemoto = remoteMedia?.screen ? 'bg-black object-contain' : 'object-cover';
  /** Quem aparece no quadrado grande está falando? */
  const falaNaTela = showLocalAsMain ? euFalo : remotoFala;
  const peerNaTela = showLocalAsMain ? localLabel : peerLabel;
  const fotoNaTela = showLocalAsMain ? localAvatarUrl : peerPhoto;
  const mostrarAvatar = (!showRemoteVideo && !showLocalAsMain) || (showLocalAsMain && camOff);
  const avisoDoVideo = showLocalAsMain
    ? camOff
      ? 'Sua câmera está desligada'
      : null
    : phase === 'calling'
      ? 'Chamando'
      : !callIsVideo
        ? null
        : !remoteStream
          ? 'Sem vídeo do outro participante'
          : !showRemoteVideo
            ? `${peerLabel} está com a câmera desligada`
            : null;
  /** Em grupo, quem está apresentando ocupa o quadrado grande. */
  const apresentando = isScreenSharing ? 'eu' : sortedGroupEntries.find(([, p]) => p.screen)?.[0];
  const meuQuadrado = (extra: string, pequeno?: boolean) => (
    <QuadradoDaChamada
      key="eu"
      nome="Você"
      stream={localStream}
      semVideo={camOff}
      tela={isScreenSharing}
      mudo={micMuted}
      foto={localAvatarUrl}
      mao={call.minhaMao}
      espelhar={!isScreenSharing}
      semSom
      pequeno={pequeno}
      className={extra}
    />
  );
  const quadradoDe = ([pid, pv]: (typeof sortedGroupEntries)[number], extra: string, pequeno?: boolean) => (
    <QuadradoDaChamada
      key={pid}
      nome={pv.name}
      stream={pv.stream}
      semVideo={pv.camOff}
      tela={pv.screen}
      mudo={pv.micMuted}
      foto={fotoDe(pid)}
      mao={call.maosLevantadas.includes(pid)}
      pequeno={pequeno}
      className={extra}
    />
  );
  const convidar = (ids: string[]) => {
    if (ids.length === 0) return;
    if (isGroupCall) inviteMoreToGroupCall(ids);
    else addPeopleToCall(ids);
    toast.success(ids.length === 1 ? 'Convite enviado' : `${ids.length} convites enviados`);
    setAddParticipantOpen(false);
  };

  const idDoOutro = getCallPeerUserId() ?? '';
  const outraMao = !isGroupCall && call.maosLevantadas.length > 0;
  const pessoasNaChamada = [
    {
      id: user?.id ?? 'eu',
      nome: localLabel,
      foto: localAvatarUrl,
      stream: localStream,
      micMuted,
      mao: call.minhaMao,
      organizador: isGroupCall && amHost,
      eu: true,
    },
    ...(isGroupCall
      ? sortedGroupEntries.map(([pid, p]) => ({
          id: pid,
          nome: p.name,
          foto: fotoDe(pid),
          stream: p.stream,
          micMuted: p.micMuted,
          mao: call.maosLevantadas.includes(pid),
          organizador: p.isHost,
        }))
      : phase === 'connected'
        ? [
            {
              id: idDoOutro || 'outro',
              nome: peerLabel,
              foto: peerPhoto,
              stream: remoteStream,
              micMuted: remoteMedia?.micMuted,
              mao: outraMao,
            },
          ]
        : []),
  ];
  const comMao = pessoasNaChamada.filter((p) => !('eu' in p) && p.mao);
  const avisoDoTopo =
    isGroupCall && amHost && groupPendingJoinIds.length > 0
      ? {
          icone: <UserPlus size={17} />,
          texto: `${groupPendingJoinIds.length} ${groupPendingJoinIds.length === 1 ? 'pessoa aguardando' : 'pessoas aguardando'}`,
        }
      : comMao.length > 0
        ? { icone: <Hand size={17} />, texto: comMao.length === 1 ? comMao[0].nome : `${comMao.length} mãos levantadas` }
        : null;

  const totalNaChamada = isGroupCall ? groupTileCount : phase === 'connected' ? 2 : 1;
  /** Detalhes da conexão ficam no passar do mouse, para não poluir a tela. */
  const detalhes =
    phase === 'connected' && !isGroupCall
      ? `Qualidade: ${callQuality === 'good' ? 'boa' : callQuality === 'medium' ? 'média' : callQuality === 'poor' ? 'ruim' : 'sem dados'} · RTT ${
          callLatencyMs !== null ? `${Math.round(callLatencyMs)}ms` : '--'
        } · Perda ${packetLossPct !== null ? `${packetLossPct.toFixed(1)}%` : '--'}`
      : undefined;
  const alerta =
    wsConnectionState === 'reconnecting'
      ? 'Reconectando…'
      : wsConnectionState !== 'connected'
        ? 'Sem conexão'
        : phase === 'connected' && callQuality === 'poor'
          ? 'Conexão ruim'
          : null;

  return createPortal(
    <AppModalOverlay
      data-modal-anim="controlled"
      className={`app-modal-overlay fixed inset-0 z-[2000] flex min-h-0 flex-col bg-[#131314] text-white ${
        animando === 'minimizar' ? 'ligacao-fecha' : 'ligacao-abre'
      }`}
      style={{
        transformOrigin: minimizedPos
          ? `${minimizedPos.x + 170}px ${minimizedPos.y + 65}px`
          : 'calc(100% - 186px) calc(100% - 80px)',
      }}
    >
      {showMain && (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <header className="absolute inset-x-0 top-0 z-30 flex h-16 items-center gap-3 px-5">
              <p className="flex min-w-0 flex-1 items-center gap-3 text-[15px] font-medium" title={detalhes}>
                <span className="tabular-nums">
                  {estado}
                  {phase === 'calling' ? <Pontinhos /> : null}
                </span>
                <span className="h-4 w-px bg-white/30" aria-hidden />
                <span className="truncate">{nomeDaChamada}</span>
                {alerta ? (
                  <span className="shrink-0 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs text-amber-300" role="status">
                    {alerta}
                  </span>
                ) : null}
              </p>
              {avisoDoTopo && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isGroupPanelOpen) abrirPainel('participantes');
                  }}
                  className="flex h-10 max-w-[40vw] items-center gap-2 rounded-lg bg-[#81c995] py-1 pl-1 pr-3 text-sm font-semibold text-[#0d3a1c] hover:bg-[#93d3a4]"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#0d652d] text-white">
                    {avisoDoTopo.icone}
                  </span>
                  <span className="truncate">{avisoDoTopo.texto}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => abrirPainel('participantes')}
                className={`flex h-10 shrink-0 items-center gap-2 rounded-lg pl-2 pr-3 text-sm font-semibold transition-colors ${
                  isGroupPanelOpen ? 'bg-[#a8c7fa] text-[#062e6f] hover:bg-[#c2d7fb]' : 'bg-[#2b2d2f] hover:bg-[#3c4043]'
                }`}
                aria-label="Pessoas na chamada"
                aria-expanded={isGroupPanelOpen}
                title="Pessoas"
              >
                <span className="flex -space-x-2">
                  {pessoasNaChamada.slice(0, 3).map((p) => (
                    <CallAvatar key={p.id} photoUrl={p.foto} sizeClass="h-6 w-6" />
                  ))}
                </span>
                {totalNaChamada}
              </button>
              <button
                type="button"
                onClick={minimizar}
                className="flex size-10 items-center justify-center rounded-lg bg-[#2b2d2f] hover:bg-[#3c4043]"
                aria-label="Minimizar chamada"
                title="Minimizar"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
            </header>

            <div
              className={`absolute bottom-[6.5rem] left-3 right-3 top-16 sm:left-4 ${painelAberto ? 'sm:right-[392px]' : 'sm:right-4'}`}
            >
              {isGroupCall && apresentando ? (
                <div className="flex h-full w-full flex-col gap-3 sm:flex-row">
                  {apresentando === 'eu'
                    ? meuQuadrado('min-h-0 flex-1')
                    : quadradoDe(sortedGroupEntries.find(([pid]) => pid === apresentando)!, 'min-h-0 flex-1')}
                  <div className="flex shrink-0 gap-3 overflow-auto sm:w-52 sm:flex-col">
                    {apresentando !== 'eu' && meuQuadrado('aspect-video w-40 shrink-0 sm:w-full', true)}
                    {sortedGroupEntries
                      .filter(([pid]) => pid !== apresentando)
                      .map((entrada) => quadradoDe(entrada, 'aspect-video w-40 shrink-0 sm:w-full', true))}
                  </div>
                </div>
              ) : isGroupCall ? (
                <div
                  className={`grid h-full w-full auto-rows-fr gap-3 overflow-y-auto ${
                    groupTileCount === 1
                      ? 'grid-cols-1'
                      : groupTileCount === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : groupTileCount === 3
                          ? 'grid-cols-1 sm:grid-cols-3'
                          : groupTileCount === 4
                            ? 'grid-cols-2'
                            : groupTileCount <= 9
                              ? 'grid-cols-2 lg:grid-cols-3'
                              : 'grid-cols-3 lg:grid-cols-4'
                  }`}
                >
                  {meuQuadrado('h-full min-h-[8rem]')}
                  {sortedGroupEntries.map((entrada) => quadradoDe(entrada, 'h-full min-h-[8rem]'))}
                </div>
              ) : (
                <div className="relative mx-auto flex h-full w-full max-w-[1400px] items-center justify-center overflow-hidden rounded-2xl bg-[#3c4043]">
                  {mostrarAvatar && <FundoDaFoto foto={fotoNaTela} />}
                  {/* Áudio continua saindo do <video> mesmo quando mostramos a foto (vídeo invisível). */}
                  {showLocalAsMain ? (
                    <video ref={localMainRef} playsInline autoPlay muted className={`absolute inset-0 h-full w-full ${ajusteLocal} ${espelho}`} />
                  ) : (
                    <video
                      ref={remoteRef}
                      playsInline
                      autoPlay
                      className={
                        showRemoteVideo
                          ? `absolute inset-0 h-full w-full ${ajusteRemoto}`
                          : 'pointer-events-none absolute left-0 top-0 h-px w-px opacity-0'
                      }
                      aria-hidden={!showRemoteVideo}
                    />
                  )}
                  {mostrarAvatar && (
                    <div className="relative z-10 flex flex-col items-center gap-4 px-6 text-center">
                      <span className={`flex rounded-full ${falaNaTela ? 'ligacao-voz' : ''}`}>
                        <CallAvatar photoUrl={fotoNaTela} sizeClass="h-28 w-28 sm:h-36 sm:w-36" />
                      </span>
                      {avisoDoVideo ? (
                        <p className="text-sm text-white/75">
                          {avisoDoVideo}
                          {phase === 'calling' && !showLocalAsMain ? <Pontinhos /> : null}
                        </p>
                      ) : null}
                    </div>
                  )}
                  <ContornoDoQuadrado falando={falaNaTela} mao={showLocalAsMain ? call.minhaMao : outraMao} />
                  {phase === 'connected' && (
                    <span className="absolute right-3 top-3 z-20">
                      <BolinhaDeVoz
                        stream={showLocalAsMain ? localStream : remoteStream}
                        mudo={showLocalAsMain ? micMuted : remoteMedia?.micMuted}
                        soFalando
                      />
                    </span>
                  )}
                  <EtiquetaDoNome nome={peerNaTela} mao={showLocalAsMain ? call.minhaMao : outraMao} />
                </div>
              )}
            </div>

            {/* Chamada de voz: o seu quadrado no canto. */}
            {!callIsVideo && semCameraLocal && !isGroupCall && !painelAberto && (
              <div
                className="absolute z-20 hidden h-32 w-52 cursor-grab touch-none select-none items-center justify-center overflow-hidden rounded-xl bg-[#2b2d2f] shadow-2xl active:cursor-grabbing sm:flex"
                {...arrastarQuadrado}
              >
                <FundoDaFoto foto={localAvatarUrl} />
                <span className={`relative flex rounded-full ${euFalo ? 'ligacao-voz' : ''}`}>
                  <CallAvatar photoUrl={localAvatarUrl} sizeClass="h-14 w-14" />
                </span>
                <ContornoDoQuadrado falando={euFalo} mao={call.minhaMao} />
                <span className="absolute right-2 top-2 z-20">
                  <BolinhaDeVoz stream={localStream} mudo={micMuted} soFalando />
                </span>
                <EtiquetaDoNome nome="Você" mao={call.minhaMao} />
              </div>
            )}

            {!isGroupCall && !semCameraLocal && (
              <div
                className="absolute z-20 h-28 w-40 cursor-grab touch-none select-none overflow-hidden rounded-xl bg-[#2b2d2f] shadow-2xl active:cursor-grabbing sm:h-36 sm:w-60"
                {...arrastarQuadrado}
              >
                {showLocalAsMain ? (
                  <>
                    <video ref={remotePipRef} playsInline autoPlay className={`h-full w-full ${ajusteRemoto}`} />
                    {!showRemoteVideo && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#2b2d2f]">
                        <CallAvatar photoUrl={peerPhoto} sizeClass="h-12 w-12" />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <video ref={localPipRef} playsInline autoPlay muted className={`h-full w-full ${ajusteLocal} ${espelho}`} />
                    {camOff && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#2b2d2f]">
                        <CallAvatar photoUrl={localAvatarUrl} sizeClass="h-12 w-12" />
                      </div>
                    )}
                  </>
                )}
                <ContornoDoQuadrado
                  falando={showLocalAsMain ? remotoFala : euFalo}
                  mao={showLocalAsMain ? outraMao : call.minhaMao}
                />
                <span className="pointer-events-none absolute left-2 top-2 z-20">
                  <BolinhaDeVoz
                    stream={showLocalAsMain ? remoteStream : localStream}
                    mudo={showLocalAsMain ? remoteMedia?.micMuted : micMuted}
                    soFalando
                  />
                </span>
                <EtiquetaDoNome
                  nome={showLocalAsMain ? peerLabel : 'Você'}
                  mao={showLocalAsMain ? outraMao : call.minhaMao}
                />
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPrimaryView((v) => (v === 'remote' ? 'local' : 'remote'));
                  }}
                  className={`absolute right-2 top-2 rounded-full p-1.5 ${glassBtnClass}`}
                  aria-label={showLocalAsMain ? 'Voltar foco para contato' : 'Focar na sua câmera'}
                >
                  {showLocalAsMain ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
              </div>
            )}
            {isCallChatOpen && (
              <ConversaDaChamada
                mensagens={callMessages}
                euId={user?.id}
                texto={callMessage}
                onTexto={setCallMessage}
                enviando={sendMessageMutation.isPending}
                onEnviar={() => sendMessageMutation.mutate()}
                onFechar={() => setIsCallChatOpen(false)}
              />
            )}
            {addParticipantOpen && phase === 'connected' && (
              <AdicionarNaChamada
                pessoas={eligibleAddParticipants.map((p) => ({
                  id: p.userId,
                  nome: p.user?.name?.trim() || 'Usuário',
                  foto: fotoDe(p.userId),
                }))}
                carregando={needsOpenInviteList ? !openInviteUsers : !groupChatForInvite}
                onFechar={() => setAddParticipantOpen(false)}
                onConvidar={convidar}
              />
            )}
            {isGroupPanelOpen && (
              <ParticipantesDaChamada
                pessoas={pessoasNaChamada}
                souAnfitriao={isGroupCall && amHost}
                pendentes={groupPendingJoinIds.map((id) => ({
                  id,
                  nome: pessoas?.find((p) => p.id === id)?.name ?? 'Alguém',
                  foto: fotoDe(id),
                }))}
                trancada={groupCallLocked}
                onFechar={() => setIsGroupPanelOpen(false)}
                onAdicionar={phase === 'connected' ? () => abrirPainel('adicionar') : undefined}
                onCopiarLink={
                  groupInviteLink
                    ? () => {
                        void navigator.clipboard.writeText(groupInviteLink);
                        toast.success('Link da chamada copiado');
                      }
                    : undefined
                }
                onTrancar={() => setGroupLock(!groupCallLocked)}
                onAprovar={approveGroupJoin}
                onSilenciar={muteGroupPeer}
                onRemover={kickGroupPeer}
              />
            )}
          </div>

          {/* Emojis subindo pelo canto, com o nome de quem mandou. */}
          <div className="pointer-events-none absolute bottom-24 left-6 z-40 h-0 w-40" aria-live="polite">
            {call.reacoes.map((r, i) => (
              <div key={r.id} className="ligacao-reacao absolute bottom-0 flex flex-col items-center gap-1" style={{ left: (i % 4) * 34 }}>
                <span className="text-4xl">{r.emoji}</span>
                <span className="max-w-[7rem] truncate rounded-full bg-black/60 px-2 py-0.5 text-[11px]">
                  {r.de === 'eu' ? 'Você' : (groupPeers[r.de]?.name ?? peerLabel).split(' ')[0]}
                </span>
              </div>
            ))}
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex min-h-24 flex-wrap items-center justify-center gap-3 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <BarraDaChamada
              call={call}
              semCamera={cameraIndisponivel}
              onMinimizar={minimizar}
              onConversa={canUseCallChat ? () => abrirPainel('conversa') : undefined}
              onPessoas={() => abrirPainel('participantes')}
            />

            <div className="pointer-events-auto flex items-center gap-1 sm:absolute sm:right-4">
              {canUseCallChat && (
                <button type="button" onClick={() => abrirPainel('conversa')} className={ladoBtnClass(isCallChatOpen)} aria-label="Abrir chat da ligação" title="Chat da ligação">
                  <MessageSquare size={21} />
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </AppModalOverlay>,
    document.body
  );
}
