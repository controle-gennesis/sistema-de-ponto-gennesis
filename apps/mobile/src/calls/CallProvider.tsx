import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Keyboard, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MediaStream } from 'react-native-webrtc';
import { useAuth } from '../context/AuthContext';
import { API_CONFIG } from '../config/api';
import { chatApi } from '../chat/api';
import { showAppToast } from '../components/AppToast';
import { audioDaChamada, chamadasDisponiveis, webrtc } from './webrtc';
import TelaDeLigacao from './TelaDeLigacao';

// Mesma sinalização do site (`/ws/calls`), para um ligar para o outro.
const SERVIDORES_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const SEM_RESPOSTA_MS = 45_000;
const SEM_CONEXAO_MS = 30_000;
const PING_MS = 25_000;

export type FaseDaLigacao = 'recebendo' | 'chamando' | 'conectando' | 'emCurso' | 'encerrada';

export type Ligacao = {
  callId: string;
  chatId: string;
  peerId: string;
  nome: string;
  foto?: string | null;
  video: boolean;
  euLiguei: boolean;
  fase: FaseDaLigacao;
  /** Por que acabou, mostrado por um instante antes de fechar. */
  motivo?: string;
  /** Quando as duas pontas se conectaram. */
  desde?: number;
  instavel?: boolean;
};

export type NovaLigacao = { chatId: string; peerId: string; nome: string; foto?: string | null; video: boolean };

type Contexto = {
  ligacao: Ligacao | null;
  local: MediaStream | null;
  remoto: MediaStream | null;
  mudo: boolean;
  semCamera: boolean;
  cameraFrontal: boolean;
  altoFalante: boolean;
  minimizada: boolean;
  ligar: (nova: NovaLigacao) => void;
  atender: () => void;
  desligar: () => void;
  alternarMudo: () => void;
  alternarCamera: () => void;
  virarCamera: () => void;
  alternarAltoFalante: () => void;
  minimizar: (valor: boolean) => void;
};

const CallContext = createContext<Contexto | null>(null);

export function useLigacoes() {
  const contexto = useContext(CallContext);
  if (!contexto) throw new Error('useLigacoes fora do CallProvider');
  return contexto;
}

const novoId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [ligacao, setLigacao] = useState<Ligacao | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remoto, setRemoto] = useState<MediaStream | null>(null);
  const [mudo, setMudo] = useState(false);
  const [semCamera, setSemCamera] = useState(false);
  const [cameraFrontal, setCameraFrontal] = useState(true);
  const [altoFalante, setAltoFalante] = useState(false);
  const [minimizada, setMinimizada] = useState(false);

  const atual = useRef<Ligacao | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const fila = useRef<string[]>([]);
  const pc = useRef<any>(null);
  const localRef = useRef<MediaStream | null>(null);
  /** Candidatos que chegaram antes da descrição do outro lado. */
  const candidatos = useRef<any[]>([]);
  const prazo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fechamento = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mudar = useCallback((nova: Ligacao | null) => {
    atual.current = nova;
    setLigacao(nova);
  }, []);
  const ajustar = useCallback(
    (parte: Partial<Ligacao>) => {
      if (atual.current) mudar({ ...atual.current, ...parte });
    },
    [mudar],
  );

  const enviar = useCallback((dados: Record<string, unknown>) => {
    const texto = JSON.stringify(dados);
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(texto);
    // Sem conexão agora: vai assim que reconectar (o "desligar" não pode se perder).
    else fila.current.push(texto);
  }, []);

  const pararPrazo = () => {
    if (prazo.current) clearTimeout(prazo.current);
    prazo.current = null;
  };

  const pararToques = () => {
    audioDaChamada?.stopRingtone();
    audioDaChamada?.stopRingback();
    Vibration.cancel();
  };

  const soltarMidia = useCallback(() => {
    pararPrazo();
    pararToques();
    try {
      pc.current?.close();
    } catch {
      /* já fechada */
    }
    pc.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    candidatos.current = [];
    audioDaChamada?.setKeepScreenOn(false);
    audioDaChamada?.stop();
    setLocal(null);
    setRemoto(null);
  }, []);

  /** Fecha tudo; com `motivo`, a tela mostra o porquê antes de sumir. */
  const encerrar = useCallback(
    (motivo?: string) => {
      const c = atual.current;
      if (!c) return;
      if (c.fase === 'encerrada') {
        if (!motivo) mudar(null);
        return;
      }
      soltarMidia();
      if (!motivo) {
        mudar(null);
        return;
      }
      mudar({ ...c, fase: 'encerrada', motivo });
      setMinimizada(false);
      fechamento.current = setTimeout(() => mudar(null), 1800);
    },
    [mudar, soltarMidia],
  );

  /** Desliga ou, tocando, recusa. */
  const desligar = useCallback(() => {
    const c = atual.current;
    if (!c) return;
    if (c.fase !== 'encerrada') enviar({ type: c.fase === 'recebendo' ? 'call:reject' : 'call:end', callId: c.callId });
    encerrar();
  }, [encerrar, enviar]);

  const falhar = useCallback(
    (motivo: string) => {
      const c = atual.current;
      if (!c || c.fase === 'encerrada') return;
      enviar({ type: 'call:end', callId: c.callId });
      encerrar(motivo);
    },
    [encerrar, enviar],
  );

  const abrirMidia = useCallback(async (video: boolean) => {
    const stream = await webrtc!.mediaDevices.getUserMedia({
      audio: true,
      video: video ? { facingMode: 'user' } : false,
    });
    localRef.current = stream;
    setLocal(stream);
    return stream;
  }, []);

  const prepararTela = useCallback((video: boolean) => {
    if (fechamento.current) clearTimeout(fechamento.current);
    Keyboard.dismiss();
    setMudo(false);
    setSemCamera(false);
    setCameraFrontal(true);
    setAltoFalante(video);
    setMinimizada(false);
  }, []);

  /** Liga o áudio no modo de chamada. */
  const iniciarAudio = useCallback((video: boolean, chamando: boolean) => {
    audioDaChamada?.start({ media: video ? 'video' : 'audio', ringback: chamando ? '_DEFAULT_' : '' });
    audioDaChamada?.setForceSpeakerphoneOn(video);
    audioDaChamada?.setKeepScreenOn(true);
  }, []);

  const criarConexao = useCallback(
    (c: Ligacao, stream: MediaStream) => {
      const conexao: any = new webrtc!.RTCPeerConnection({ iceServers: SERVIDORES_ICE });
      pc.current = conexao;
      stream.getTracks().forEach((t) => conexao.addTrack(t, stream));
      conexao.addEventListener('track', (ev: any) => {
        const [recebido] = ev.streams;
        if (recebido) setRemoto(recebido);
      });
      conexao.addEventListener('icecandidate', (ev: any) => {
        if (ev.candidate) {
          enviar({ type: 'rtc:candidate', callId: c.callId, to: c.peerId, candidate: ev.candidate.toJSON() });
        }
      });
      conexao.addEventListener('connectionstatechange', () => {
        if (pc.current !== conexao) return;
        const estado = conexao.connectionState;
        if (estado === 'connected') {
          pararPrazo();
          pararToques();
          ajustar({ fase: 'emCurso', desde: atual.current?.desde ?? Date.now(), instavel: false });
        } else if (estado === 'disconnected') {
          ajustar({ instavel: true });
        } else if (estado === 'failed') {
          falhar('Não foi possível conectar nesta rede');
        }
      });
      return conexao;
    },
    [ajustar, enviar, falhar],
  );

  const aplicarCandidatos = async () => {
    const pendentes = candidatos.current.splice(0);
    for (const candidato of pendentes) {
      try {
        await pc.current?.addIceCandidate(new webrtc!.RTCIceCandidate(candidato));
      } catch {
        /* candidato que não serve para esta rede */
      }
    }
  };

  const esperarConexao = useCallback(() => {
    pararPrazo();
    prazo.current = setTimeout(() => falhar('Não foi possível conectar nesta rede'), SEM_CONEXAO_MS);
  }, [falhar]);

  const ligar = useCallback(
    async ({ chatId, peerId, nome, foto, video }: NovaLigacao) => {
      if (!chamadasDisponiveis) {
        Alert.alert('Ligações', 'Atualize o app para fazer ligações por aqui.');
        return;
      }
      if (atual.current && atual.current.fase !== 'encerrada') {
        setMinimizada(false);
        return;
      }
      if (ws.current?.readyState !== WebSocket.OPEN) {
        showAppToast({ type: 'error', text1: 'Sem conexão', text2: 'Aguarde um instante e tente de novo.' });
        return;
      }
      const c: Ligacao = { callId: novoId(), chatId, peerId, nome, foto, video, euLiguei: true, fase: 'chamando' };
      prepararTela(video);
      mudar(c);
      try {
        await abrirMidia(video);
      } catch {
        mudar(null);
        Alert.alert('Ligação', 'Libere o microfone e a câmera nos ajustes do aparelho.');
        return;
      }
      // Desistiu enquanto a permissão era pedida.
      if (atual.current?.callId !== c.callId) {
        soltarMidia();
        return;
      }
      iniciarAudio(video, true);
      enviar({ type: 'call:invite', callId: c.callId, chatId, video, targetUserId: peerId });
      prazo.current = setTimeout(() => falhar('Sem resposta'), SEM_RESPOSTA_MS);
    },
    [abrirMidia, enviar, falhar, iniciarAudio, mudar, prepararTela, soltarMidia],
  );

  const atender = useCallback(async () => {
    const c = atual.current;
    if (!c || c.fase !== 'recebendo') return;
    pararPrazo();
    pararToques();
    ajustar({ fase: 'conectando' });
    try {
      await abrirMidia(c.video);
    } catch {
      enviar({ type: 'call:reject', callId: c.callId });
      encerrar();
      Alert.alert('Ligação', 'Libere o microfone e a câmera nos ajustes do aparelho.');
      return;
    }
    if (atual.current?.callId !== c.callId) {
      soltarMidia();
      return;
    }
    iniciarAudio(c.video, false);
    enviar({ type: 'call:accept', callId: c.callId });
    esperarConexao();
  }, [abrirMidia, ajustar, encerrar, enviar, esperarConexao, iniciarAudio, soltarMidia]);

  /** Mensagem do servidor de ligações. */
  const receber = useCallback(
    async (msg: any) => {
      const c = atual.current;
      if (msg.type === 'call:incoming') {
        if (c && c.fase !== 'encerrada') return;
        if (msg.isGroupCall) {
          showAppToast({ type: 'info', text1: 'Chamada em grupo', text2: 'Por enquanto, atenda pelo computador.' });
          return;
        }
        const nova: Ligacao = {
          callId: msg.callId,
          chatId: msg.chatId,
          peerId: msg.from.id,
          nome: msg.from.name,
          video: Boolean(msg.video),
          euLiguei: false,
          fase: 'recebendo',
        };
        prepararTela(nova.video);
        mudar(nova);
        audioDaChamada?.startRingtone('_DEFAULT_', [0, 800, 400, 800], 'playback', 45);
        prazo.current = setTimeout(() => encerrar('Chamada perdida'), SEM_RESPOSTA_MS);
        chatApi
          .conversa(nova.chatId)
          .then((conversa) => {
            const pessoa = [
              conversa.initiator,
              conversa.recipient,
              ...(conversa.participants ?? []).map((p) => p.user),
            ].find((p) => p?.id === nova.peerId);
            if (atual.current?.callId === nova.callId) ajustar({ foto: pessoa?.profilePhotoUrl });
          })
          .catch(() => {});
        return;
      }

      if (!c || msg.callId !== c.callId || c.fase === 'encerrada') return;
      switch (msg.type) {
        case 'call:accepted': {
          if (!c.euLiguei || pc.current || !localRef.current) return;
          audioDaChamada?.stopRingback();
          ajustar({ fase: 'conectando' });
          esperarConexao();
          const conexao = criarConexao(c, localRef.current);
          const oferta = await conexao.createOffer({});
          await conexao.setLocalDescription(oferta);
          enviar({ type: 'rtc:offer', callId: c.callId, sdp: conexao.localDescription ?? oferta });
          break;
        }
        case 'rtc:offer': {
          if (c.euLiguei || pc.current || !localRef.current) return;
          const conexao = criarConexao(c, localRef.current);
          await conexao.setRemoteDescription(new webrtc!.RTCSessionDescription(msg.sdp));
          await aplicarCandidatos();
          const resposta = await conexao.createAnswer();
          await conexao.setLocalDescription(resposta);
          enviar({ type: 'rtc:answer', callId: c.callId, to: c.peerId, sdp: conexao.localDescription ?? resposta });
          break;
        }
        case 'rtc:answer':
          if (!c.euLiguei || !pc.current) return;
          await pc.current.setRemoteDescription(new webrtc!.RTCSessionDescription(msg.sdp));
          await aplicarCandidatos();
          break;
        case 'rtc:candidate':
          if (!msg.candidate) return;
          candidatos.current.push(msg.candidate);
          if (pc.current?.remoteDescription) await aplicarCandidatos();
          break;
        case 'call:busy':
          encerrar('Ocupado em outra ligação');
          break;
        case 'call:rejected':
          encerrar('Chamada recusada');
          break;
        case 'call:ended':
          encerrar('Chamada encerrada');
          break;
        case 'call:upgraded-to-group':
          falhar('Virou chamada em grupo: continue pelo computador');
          break;
      }
    },
    [ajustar, criarConexao, encerrar, enviar, esperarConexao, falhar, mudar, prepararTela],
  );

  const receberRef = useRef(receber);
  receberRef.current = receber;

  // Conexão com o servidor: é por ela que as ligações chegam enquanto o app está aberto.
  useEffect(() => {
    if (!chamadasDisponiveis || !isAuthenticated || !user?.id) return;
    let parado = false;
    let tentativas = 0;
    let versao = 0;
    let espera: ReturnType<typeof setTimeout> | null = null;
    let ping: ReturnType<typeof setInterval> | null = null;

    const soltar = () => {
      if (ping) clearInterval(ping);
      if (espera) clearTimeout(espera);
      ping = null;
      espera = null;
      const socket = ws.current;
      ws.current = null;
      if (!socket) return;
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
    };

    const conectar = async () => {
      soltar();
      const minha = ++versao;
      const token = await AsyncStorage.getItem('token');
      if (parado || !token || minha !== versao) return;
      const base = API_CONFIG.BASE_URL.replace(/\/$/, '').replace(/^http/i, 'ws');
      const socket = new WebSocket(`${base}/ws/calls?token=${encodeURIComponent(token)}`);
      ws.current = socket;
      socket.onopen = () => {
        tentativas = 0;
        fila.current.splice(0).forEach((texto) => socket.send(texto));
        ping = setInterval(() => socket.send('ping'), PING_MS);
      };
      // Uma de cada vez e na ordem: a resposta depende da oferta, os candidatos das duas.
      let vez: Promise<void> = Promise.resolve();
      socket.onmessage = (evento) => {
        vez = vez.then(async () => {
          try {
            await receberRef.current(JSON.parse(String(evento.data)));
          } catch (erro) {
            console.warn('[ligação]', erro);
          }
        });
      };
      socket.onclose = () => {
        if (parado) return;
        if (ping) clearInterval(ping);
        tentativas += 1;
        espera = setTimeout(() => void conectar(), Math.min(1000 * 2 ** (tentativas - 1), 30_000));
      };
    };

    void conectar();
    // Voltando do segundo plano a conexão pode estar morta sem avisar.
    const aoVoltar = AppState.addEventListener('change', (estado) => {
      if (estado === 'active' && (!atual.current || ws.current?.readyState !== WebSocket.OPEN)) void conectar();
    });

    return () => {
      parado = true;
      aoVoltar.remove();
      if (atual.current && ws.current?.readyState === WebSocket.OPEN) {
        ws.current.send(JSON.stringify({ type: 'call:end', callId: atual.current.callId }));
      }
      soltar();
      fila.current = [];
      soltarMidia();
      mudar(null);
    };
  }, [isAuthenticated, user?.id, mudar, soltarMidia]);

  const alternarMudo = useCallback(() => {
    setMudo((antes) => {
      localRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = antes;
      });
      return !antes;
    });
  }, []);

  const alternarCamera = useCallback(() => {
    setSemCamera((antes) => {
      localRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = antes;
      });
      return !antes;
    });
  }, []);

  const virarCamera = useCallback(() => {
    const trilha: any = localRef.current?.getVideoTracks()[0];
    if (!trilha) return;
    trilha._switchCamera();
    setCameraFrontal((v) => !v);
  }, []);

  const alternarAltoFalante = useCallback(() => {
    setAltoFalante((antes) => {
      audioDaChamada?.setForceSpeakerphoneOn(!antes);
      return !antes;
    });
  }, []);

  const valor = useMemo<Contexto>(
    () => ({
      ligacao,
      local,
      remoto,
      mudo,
      semCamera,
      cameraFrontal,
      altoFalante,
      minimizada,
      ligar: (nova) => void ligar(nova),
      atender: () => void atender(),
      desligar,
      alternarMudo,
      alternarCamera,
      virarCamera,
      alternarAltoFalante,
      minimizar: setMinimizada,
    }),
    [
      ligacao,
      local,
      remoto,
      mudo,
      semCamera,
      cameraFrontal,
      altoFalante,
      minimizada,
      ligar,
      atender,
      desligar,
      alternarMudo,
      alternarCamera,
      virarCamera,
      alternarAltoFalante,
    ],
  );

  return (
    <CallContext.Provider value={valor}>
      {children}
      <TelaDeLigacao />
    </CallContext.Provider>
  );
}
