'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, Video, VideoOff, PhoneOff, Minimize2, Maximize2, Minus, MessageSquare, Send, Users, Copy, Lock, Unlock, VolumeX, UserX, UserPlus } from 'lucide-react';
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

function CallAvatar({ photoUrl, sizeClass, ringClass = '' }: { photoUrl?: string | null; sizeClass: string; ringClass?: string }) {
  return <FotoPessoa foto={photoUrl} className={`shadow-lg ${sizeClass} ${ringClass}`} />;
}

function GroupMeshTile({
  name,
  stream,
  callIsVideo,
  muted,
  videoClassName,
  photoUrl,
  mao,
  espelhar
}: {
  name: string;
  stream: MediaStream | null;
  callIsVideo: boolean;
  muted?: boolean;
  videoClassName?: string;
  photoUrl?: string | null;
  mao?: boolean;
  /** A própria câmera aparece como num espelho. */
  espelhar?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoLive, setVideoLive] = useState(false);

  useEffect(() => {
    if (!stream) {
      setVideoLive(false);
      return;
    }
    const sync = () => {
      setVideoLive(
        stream.getVideoTracks().some((t) => t.kind === 'video' && t.readyState === 'live' && t.enabled && !t.muted)
      );
    };
    sync();
    const cleanups: (() => void)[] = [];
    stream.getVideoTracks().forEach((t) => {
      t.addEventListener('mute', sync);
      t.addEventListener('unmute', sync);
      t.addEventListener('ended', sync);
      cleanups.push(() => {
        t.removeEventListener('mute', sync);
        t.removeEventListener('unmute', sync);
        t.removeEventListener('ended', sync);
      });
    });
    return () => cleanups.forEach((c) => c());
  }, [stream]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
    const raf = requestAnimationFrame(() => {
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [stream]);

  const vtLive = callIsVideo && videoLive;

  return (
    <div
      className={`relative flex aspect-video min-h-0 w-full items-center justify-center overflow-hidden rounded-2xl bg-[#3c4043] ${videoClassName ?? ''}`}
    >
      {stream ? (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted={muted}
          className={
            vtLive
              ? `absolute inset-0 h-full w-full object-cover ${espelhar ? '-scale-x-100' : ''}`
              : 'pointer-events-none absolute left-0 top-0 h-px w-px opacity-0'
          }
        />
      ) : null}
      {!vtLive && (
        <>
          <FundoDaFoto foto={photoUrl} />
          <CallAvatar photoUrl={photoUrl} sizeClass="relative h-20 w-20" />
        </>
      )}
      <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 max-w-[85%] truncate text-sm font-medium text-white drop-shadow">
        {name}
      </div>
      {mao ? <MaoLevantada /> : null}
    </div>
  );
}

function MaoLevantada() {
  return (
    <span
      className="absolute left-3 top-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[#a8c7fa] text-xl shadow-lg"
      title="Mão levantada"
      role="img"
      aria-label="Mão levantada"
    >
      ✋
    </span>
  );
}

/** A foto borrada tinge o quadrado, como no Meet. */
function FundoDaFoto({ foto }: { foto?: string | null }) {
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

  const localPipRef = useRef<HTMLVideoElement>(null);
  const localMainRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const remotePipRef = useRef<HTMLVideoElement>(null);
  const dragStateRef = useRef<{ active: boolean; dx: number; dy: number }>({ active: false, dx: 0, dy: 0 });
  const [primaryView, setPrimaryView] = useState<'remote' | 'local'>('remote');
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [minimizedPos, setMinimizedPos] = useState<{ x: number; y: number } | null>(null);
  const [isCallChatOpen, setIsCallChatOpen] = useState(false);
  const [isGroupPanelOpen, setIsGroupPanelOpen] = useState(false);
  const [addParticipantOpen, setAddParticipantOpen] = useState(false);
  const [addParticipantPick, setAddParticipantPick] = useState<string[]>([]);
  const [callMessage, setCallMessage] = useState('');
  const [addPeopleSearch, setAddPeopleSearch] = useState('');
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

  const showRemoteVideo = remoteHasLiveVideo;
  const semCameraLocal = !localStream || localStream.getVideoTracks().length === 0;
  /** Em grupo de voz não há como ligar a câmera. */
  const cameraIndisponivel = !localStream || (isGroupCall && !callIsVideo);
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
      setIsMinimized(false);
      setMinimizedPos(null);
      setDoca(null);
      setIsCallChatOpen(false);
      setCallMessage('');
      setAddParticipantOpen(false);
      setAddParticipantPick([]);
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
    refetchInterval: canUseCallChat ? 3000 : false,
  });

  const { data: groupChatForInvite } = useQuery({
    queryKey: ['native-call-group-invite', activeChatId],
    queryFn: async () => {
      if (!activeChatId) return null;
      const res = await api.get(`/chats/direct/${activeChatId}`);
      return res.data?.data as {
        chatType?: string;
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

  const callMessages = useMemo(() => {
    const raw = (callChatData?.messages ?? []) as Array<{
      id: string;
      content?: string;
      senderId?: string;
      sender?: { name?: string | null } | null;
    }>;
    return raw.filter((m) => !!m?.content?.trim()).slice(-30);
  }, [callChatData]);

  const durationLabel = useMemo(() => {
    const mm = Math.floor(callDurationSec / 60).toString().padStart(2, '0');
    const ss = (callDurationSec % 60).toString().padStart(2, '0');
    return `${mm}:${ss}`;
  }, [callDurationSec]);

  const footerTextClass = 'text-white/60';
  const glassBtnClass = 'bg-black/50 hover:bg-black/70 text-white';
  const controlBtnClass = 'bg-[#333537] hover:bg-[#444648] text-white';
  const ladoBtnClass = (aberto: boolean) =>
    `flex size-11 items-center justify-center rounded-lg ${aberto ? 'bg-white text-gray-900' : 'text-white hover:bg-white/10'}`;

  const sortedGroupEntries = useMemo(
    () => Object.entries(groupPeers).sort(([a], [b]) => a.localeCompare(b)),
    [groupPeers]
  );

  const groupTileCount = 1 + sortedGroupEntries.length;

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
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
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
        className={`fixed bottom-4 right-4 z-[210] w-[min(92vw,360px)] rounded-2xl p-4 shadow-2xl backdrop-blur-md ${isDark ? 'border border-white/10 bg-[#202124] text-white' : 'border border-gray-300 bg-white/95 text-gray-900'}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="native-call-incoming-title"
      >
          <p id="native-call-incoming-title" className={`text-[11px] font-semibold uppercase tracking-wide ${isDark ? 'text-white/55' : 'text-gray-500'}`}>
            Chamada recebida
          </p>
          <div className="mt-3 flex items-center gap-3">
            <CallAvatar photoUrl={peerPhoto} sizeClass="h-14 w-14 text-lg" ringClass="ring-2 ring-white/15" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{incoming!.from.name}</p>
              <p className={`text-xs ${footerTextClass}`}>
                {incoming!.isGroupCall
                  ? `Chamada em grupo (${incoming!.groupExpectedCount ?? 'vários'} pessoas)`
                  : incoming!.video
                    ? 'Videochamada'
                    : 'Somente áudio'}
              </p>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={rejectIncoming}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Recusar
            </button>
            <button
              type="button"
              onClick={() => void acceptIncoming()}
              className="rounded-lg bg-green-600 px-5 py-2 text-sm font-medium text-white hover:bg-green-700"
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
          nome={peerLabel}
          foto={peerPhoto}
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
          <CallAvatar photoUrl={peerPhoto} sizeClass="h-20 w-20" />
          <div className="w-full min-w-0 space-y-1">
            <p className="truncate text-base font-semibold leading-tight">{peerLabel}</p>
            <p className={`text-xs ${footerTextClass}`}>
              {isGroupCall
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
  const painelAberto = isCallChatOpen || (isGroupCall ? isGroupPanelOpen : addParticipantOpen);
  const abrirPainel = (qual: 'conversa' | 'adicionar' | 'participantes') => {
    setIsCallChatOpen((v) => (qual === 'conversa' ? !v : false));
    setIsGroupPanelOpen((v) => (qual === 'participantes' ? !v : false));
    setAddParticipantOpen((v) => (qual === 'adicionar' ? !v : false));
    setAddParticipantPick([]);
    setAddPeopleSearch('');
  };
  const estado =
    phase === 'calling'
      ? isGroupCall
        ? 'Convidando participantes'
        : 'Chamando'
      : durationLabel;
  /** Só a minha visão é espelhada; quem recebe vê normal. A tela compartilhada nunca é invertida. */
  const espelho = isScreenSharing ? '' : '-scale-x-100';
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
          : !remoteHasLiveVideo
            ? `${peerLabel} está com a câmera desligada`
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
                <span className="truncate">{isGroupCall ? 'Chamada em grupo' : peerLabel}</span>
                {alerta ? (
                  <span className="shrink-0 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs text-amber-300" role="status">
                    {alerta}
                  </span>
                ) : null}
              </p>
              <span className="flex h-10 items-center gap-2 rounded-lg bg-[#2b2d2f] pl-2 pr-3 text-sm font-semibold" title="Pessoas na chamada">
                <CallAvatar photoUrl={localAvatarUrl} sizeClass="h-6 w-6" />
                {totalNaChamada}
              </span>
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
              {isGroupCall ? (
                <div
                  className={`mx-auto grid h-full w-full max-w-6xl content-center gap-3 overflow-y-auto ${
                    groupTileCount <= 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : groupTileCount <= 4
                        ? 'grid-cols-2'
                        : 'grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  <GroupMeshTile espelhar name="Você" stream={localStream} callIsVideo={callIsVideo} photoUrl={localAvatarUrl} mao={call.minhaMao} muted />
                  {sortedGroupEntries.map(([pid, pv]) => (
                    <GroupMeshTile key={pid} name={pv.name} stream={pv.stream} callIsVideo={callIsVideo} photoUrl={fotoDe(pid)} mao={call.maosLevantadas.includes(pid)} />
                  ))}
                </div>
              ) : (
                <div className="relative mx-auto flex h-full w-full max-w-[1400px] items-center justify-center overflow-hidden rounded-2xl bg-[#3c4043]">
                  {mostrarAvatar && <FundoDaFoto foto={fotoNaTela} />}
                  {/* Áudio continua saindo do <video> mesmo quando mostramos a foto (vídeo invisível). */}
                  {showLocalAsMain ? (
                    <video ref={localMainRef} playsInline autoPlay muted className={`absolute inset-0 h-full w-full object-cover ${espelho}`} />
                  ) : (
                    <video
                      ref={remoteRef}
                      playsInline
                      autoPlay
                      className={
                        showRemoteVideo
                          ? 'absolute inset-0 h-full w-full object-cover'
                          : 'pointer-events-none absolute left-0 top-0 h-px w-px opacity-0'
                      }
                      aria-hidden={!showRemoteVideo}
                    />
                  )}
                  {mostrarAvatar && (
                    <div className="relative z-10 flex flex-col items-center gap-4 px-6 text-center">
                      <CallAvatar photoUrl={fotoNaTela} sizeClass="h-28 w-28 sm:h-36 sm:w-36" />
                      {avisoDoVideo ? (
                        <p className="text-sm text-white/75">
                          {avisoDoVideo}
                          {phase === 'calling' && !showLocalAsMain ? <Pontinhos /> : null}
                        </p>
                      ) : null}
                    </div>
                  )}
                  <p className="pointer-events-none absolute bottom-3 left-4 z-10 max-w-[70%] truncate text-sm font-medium drop-shadow">
                    {peerNaTela}
                  </p>
                  {call.maosLevantadas.length > 0 && !showLocalAsMain ? <MaoLevantada /> : null}
                </div>
              )}
            </div>

            {/* Chamada de voz: o seu quadrado no canto. */}
            {!callIsVideo && semCameraLocal && !isGroupCall && !painelAberto && (
              <div className="absolute bottom-28 right-7 z-20 hidden h-32 w-52 items-center justify-center overflow-hidden rounded-xl bg-[#2b2d2f] shadow-2xl sm:flex">
                <FundoDaFoto foto={localAvatarUrl} />
                <CallAvatar photoUrl={localAvatarUrl} sizeClass="relative h-14 w-14" />
                {micMuted && (
                  <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-black/55">
                    <MicOff className="h-3.5 w-3.5" aria-label="Microfone desligado" />
                  </span>
                )}
                <p className="absolute bottom-2 left-2.5 max-w-[85%] truncate text-xs font-medium drop-shadow">Você</p>
                {call.minhaMao ? <MaoLevantada /> : null}
              </div>
            )}

            {!isGroupCall && !semCameraLocal && (
              <div
                className="absolute z-20 h-28 w-40 cursor-grab touch-none select-none overflow-hidden rounded-xl bg-[#2b2d2f] shadow-2xl active:cursor-grabbing sm:h-36 sm:w-60"
                style={pipPos ? { left: pipPos.x, top: pipPos.y } : { right: painelAberto ? 408 : 28, bottom: 112 }}
                onPointerDown={startDrag}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
                onDragStart={(e) => e.preventDefault()}
              >
                {showLocalAsMain ? (
                  <>
                    <video ref={remotePipRef} playsInline autoPlay className="h-full w-full object-cover" />
                    {!showRemoteVideo && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#2b2d2f]">
                        <CallAvatar photoUrl={peerPhoto} sizeClass="h-12 w-12" />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <video ref={localPipRef} playsInline autoPlay muted className={`h-full w-full object-cover ${espelho}`} />
                    {camOff && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#2b2d2f]">
                        <CallAvatar photoUrl={localAvatarUrl} sizeClass="h-12 w-12" />
                      </div>
                    )}
                  </>
                )}
                <p className="pointer-events-none absolute bottom-2 left-2.5 max-w-[80%] truncate text-xs font-medium drop-shadow">
                  {showLocalAsMain ? peerLabel : 'Você'}
                </p>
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
              <div className={`absolute bottom-24 right-4 top-16 z-30 flex w-[min(92vw,360px)] flex-col overflow-hidden rounded-2xl backdrop-blur-md ${isDark ? 'bg-[#1f2123]' : 'border border-gray-300 bg-white/90'}`}>
                <div className={`border-b px-3 py-2 text-sm font-semibold ${isDark ? 'border-white/15' : 'border-gray-300'}`}>Chat da ligação</div>
                <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
                  {callMessages.length === 0 ? (
                    <p className={`text-xs ${footerTextClass}`}>Sem mensagens nessa conversa ainda.</p>
                  ) : (
                    callMessages.map((m) => (
                      <div key={m.id} className={`rounded-lg px-2 py-1.5 text-xs ${isDark ? 'bg-white/10' : 'bg-slate-100 border border-gray-300/60'}`}>
                        <p className={`mb-0.5 text-[10px] font-semibold ${isDark ? 'text-white/70' : 'text-gray-600'}`}>
                          {m.senderId === user?.id ? 'Você' : m.sender?.name || 'Contato'}
                        </p>
                        {m.content}
                      </div>
                    ))
                  )}
                </div>
                <form
                  className={`flex items-center gap-2 border-t p-2 ${isDark ? 'border-white/15' : 'border-gray-300'}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!callMessage.trim() || sendMessageMutation.isPending) return;
                    sendMessageMutation.mutate();
                  }}
                >
                  <input
                    value={callMessage}
                    onChange={(e) => setCallMessage(e.target.value)}
                    placeholder="Digite uma mensagem..."
                    className={`h-9 flex-1 rounded-lg px-3 text-sm outline-none ${isDark ? 'border border-white/15 bg-white/10 text-white placeholder:text-white/50 focus:border-white/30' : 'border border-gray-300 bg-white text-gray-900 placeholder:text-gray-500 focus:border-gray-500'}`}
                  />
                  <button
                    type="submit"
                    disabled={!callMessage.trim() || sendMessageMutation.isPending}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50"
                    aria-label="Enviar mensagem"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            )}
            {!isGroupCall && addParticipantOpen && phase === 'connected' && (
              <div className={`absolute right-4 top-16 z-30 flex max-h-[60vh] w-[min(92vw,320px)] flex-col overflow-hidden rounded-2xl backdrop-blur-md ${isDark ? 'bg-[#1f2123]' : 'border border-gray-300 bg-white/90'}`}>
                <div className={`border-b px-3 py-2 text-sm font-semibold ${isDark ? 'border-white/15' : 'border-gray-300'}`}>
                  Adicionar à chamada
                </div>
                <div className="px-3 pt-2">
                  <input
                    value={addPeopleSearch}
                    onChange={(e) => setAddPeopleSearch(e.target.value)}
                    placeholder="Buscar pessoa..."
                    className={`h-8 w-full rounded-lg px-2 text-xs outline-none ${isDark ? 'border border-white/15 bg-white/10 text-white placeholder:text-white/50' : 'border border-gray-300 bg-white text-gray-900'}`}
                  />
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
                  {eligibleAddParticipants
                    .filter((p) => (p.user?.name ?? '').toLowerCase().includes(addPeopleSearch.trim().toLowerCase()))
                    .map((p) => {
                      const checked = addParticipantPick.includes(p.userId);
                      return (
                        <label
                          key={p.userId}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${isDark ? 'hover:bg-white/10' : 'hover:bg-white'}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAddParticipantPick((prev) =>
                                checked ? prev.filter((id) => id !== p.userId) : [...prev, p.userId]
                              )
                            }
                            className="rounded border-gray-400"
                          />
                          <span className="truncate">{p.user?.name?.trim() || 'Usuário'}</span>
                        </label>
                      );
                    })}
                  {eligibleAddParticipants.length === 0 && (
                    <p className="text-xs opacity-80">Carregando pessoas…</p>
                  )}
                </div>
                <div className="px-3 pb-3">
                  <button
                    type="button"
                    disabled={addParticipantPick.length === 0}
                    onClick={() => {
                      if (addParticipantPick.length === 0) return;
                      addPeopleToCall(addParticipantPick);
                      toast.success(
                        addParticipantPick.length === 1 ? 'Convite enviado' : `${addParticipantPick.length} convites enviados`
                      );
                      setAddParticipantPick([]);
                      setAddParticipantOpen(false);
                    }}
                    className="w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Convidar selecionados
                  </button>
                </div>
              </div>
            )}
            {isGroupCall && isGroupPanelOpen && (
              <div className={`absolute bottom-24 right-4 top-16 z-30 flex w-[min(92vw,340px)] flex-col overflow-hidden rounded-2xl backdrop-blur-md ${isDark ? 'bg-[#1f2123]' : 'border border-gray-300 bg-white/90'}`}>
                <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-sm font-semibold ${isDark ? 'border-white/15' : 'border-gray-300'}`}>
                  <span>Participantes</span>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {phase === 'connected' && eligibleAddParticipants.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddParticipantOpen((v) => !v);
                          setAddParticipantPick([]);
                        }}
                        className={`rounded-md px-2 py-1 text-xs ${addParticipantOpen ? 'bg-emerald-700 text-white' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}
                      >
                        <UserPlus className="mr-1 inline h-3 w-3" />
                        Adicionar
                      </button>
                    )}
                    {groupInviteLink && (
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(groupInviteLink);
                          toast.success('Link da chamada copiado');
                        }}
                        className="rounded-md bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-700"
                      >
                        <Copy className="mr-1 inline h-3 w-3" />
                        Copiar link
                      </button>
                    )}
                  </div>
                </div>
                {addParticipantOpen && phase === 'connected' && (
                  <div className={`max-h-48 space-y-2 overflow-y-auto border-b px-3 py-2 ${isDark ? 'border-white/15 bg-white/5' : 'border-gray-300 bg-slate-50'}`}>
                    <p className={`text-[11px] ${footerTextClass}`}>Membros do grupo ainda fora desta chamada:</p>
                    {eligibleAddParticipants.length === 0 ? (
                      <p className="text-xs opacity-80">Ninguém disponível para adicionar.</p>
                    ) : (
                      <>
                        {eligibleAddParticipants.map((p) => {
                          const checked = addParticipantPick.includes(p.userId);
                          return (
                            <label
                              key={p.userId}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${isDark ? 'hover:bg-white/10' : 'hover:bg-white'}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setAddParticipantPick((prev) =>
                                    checked ? prev.filter((id) => id !== p.userId) : [...prev, p.userId]
                                  );
                                }}
                                className="rounded border-gray-400"
                              />
                              <span className="truncate">{p.user?.name?.trim() || 'Membro'}</span>
                            </label>
                          );
                        })}
                        <button
                          type="button"
                          disabled={addParticipantPick.length === 0}
                          onClick={() => {
                            if (addParticipantPick.length === 0) return;
                            inviteMoreToGroupCall(addParticipantPick);
                            toast.success(
                              addParticipantPick.length === 1
                                ? 'Convite enviado'
                                : `${addParticipantPick.length} convites enviados`
                            );
                            setAddParticipantPick([]);
                            setAddParticipantOpen(false);
                          }}
                          className="mt-1 w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Convidar selecionados
                        </button>
                      </>
                    )}
                  </div>
                )}
                <div className="space-y-2 overflow-y-auto px-3 py-3">
                  <div className={`rounded-lg border px-2 py-1.5 text-xs ${isDark ? 'border-white/20 bg-white/5' : 'border-gray-300 bg-white'}`}>
                    <div className="flex items-center justify-between">
                      <span>{localLabel} (você)</span>
                      {amHost ? <span className="text-[10px] text-amber-500">Host</span> : null}
                    </div>
                    <p className={`${footerTextClass}`}>Mic: {micMuted ? 'mutado' : 'ativo'} · Câmera: {camOff ? 'off' : 'on'}</p>
                  </div>
                  {sortedGroupEntries.map(([pid, p]) => (
                    <div key={pid} className={`rounded-lg border px-2 py-1.5 text-xs ${isDark ? 'border-white/20 bg-white/5' : 'border-gray-300 bg-white'}`}>
                      <div className="flex items-center justify-between">
                        <span className="truncate">{p.name}</span>
                        {p.isHost ? <span className="text-[10px] text-amber-500">Host</span> : null}
                      </div>
                      <p className={`${footerTextClass}`}>Mic: {p.micMuted ? 'mutado' : 'ativo'} · Câmera: {p.camOff ? 'off' : 'on'}</p>
                      {amHost && (
                        <div className="mt-1 flex gap-1">
                          <button type="button" onClick={() => muteGroupPeer(pid)} className="rounded bg-slate-700 px-2 py-1 text-[10px] text-white hover:bg-slate-600">
                            <VolumeX className="mr-1 inline h-3 w-3" />
                            Silenciar
                          </button>
                          <button type="button" onClick={() => kickGroupPeer(pid)} className="rounded bg-red-700 px-2 py-1 text-[10px] text-white hover:bg-red-600">
                            <UserX className="mr-1 inline h-3 w-3" />
                            Remover
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {amHost && (
                  <div className={`space-y-2 border-t px-3 py-2 ${isDark ? 'border-white/15' : 'border-gray-300'}`}>
                    <button
                      type="button"
                      onClick={() => setGroupLock(!groupCallLocked)}
                      className="w-full rounded bg-indigo-600 px-2 py-1 text-xs text-white hover:bg-indigo-700"
                    >
                      {groupCallLocked ? <Unlock className="mr-1 inline h-3 w-3" /> : <Lock className="mr-1 inline h-3 w-3" />}
                      {groupCallLocked ? 'Desbloquear entradas' : 'Bloquear novas entradas'}
                    </button>
                    {groupPendingJoinIds.length > 0 && (
                      <div className="space-y-1">
                        <p className={`text-[11px] font-medium ${footerTextClass}`}>Aguardando aprovação</p>
                        {groupPendingJoinIds.map((uid) => (
                          <button
                            key={uid}
                            type="button"
                            onClick={() => approveGroupJoin(uid)}
                            className="w-full rounded bg-emerald-600 px-2 py-1 text-xs text-white hover:bg-emerald-700"
                          >
                            Aprovar {uid.slice(0, 8)}...
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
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
              onPessoas={
                isGroupCall
                  ? () => abrirPainel('participantes')
                  : phase === 'connected'
                    ? () => abrirPainel('adicionar')
                    : undefined
              }
            />

            <div className="pointer-events-auto flex items-center gap-1 sm:absolute sm:right-4">
              {canUseCallChat && (
                <button type="button" onClick={() => abrirPainel('conversa')} className={ladoBtnClass(isCallChatOpen)} aria-label="Abrir chat da ligação" title="Chat da ligação">
                  <MessageSquare size={20} />
                </button>
              )}
              {isGroupCall ? (
                <button type="button" onClick={() => abrirPainel('participantes')} className={ladoBtnClass(isGroupPanelOpen)} aria-label="Painel de participantes" title="Participantes">
                  <Users size={20} />
                </button>
              ) : phase === 'connected' ? (
                <button type="button" onClick={() => abrirPainel('adicionar')} className={ladoBtnClass(addParticipantOpen)} aria-label="Adicionar pessoas à chamada" title="Adicionar pessoas">
                  <UserPlus size={20} />
                </button>
              ) : null}
            </div>
          </div>
        </>
      )}
    </AppModalOverlay>,
    document.body
  );
}
