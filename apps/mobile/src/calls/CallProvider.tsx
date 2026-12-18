import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, findNodeHandle, Keyboard, NativeModules, Platform, Vibration, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MediaStream } from 'react-native-webrtc';
import { useAuth } from '../context/AuthContext';
import { API_CONFIG } from '../config/api';
import { chatApi } from '../chat/api';
import { showAppToast } from '../components/AppToast';
import { audioDaChamada, chamadasDisponiveis, webrtc } from './webrtc';
import TelaDeLigacao from './TelaDeLigacao';
import ComBarraDaLigacao from './BarraDaLigacao';
import {
  aoDesligarPelaNotificacao,
  esconderLigacaoEmAndamento,
  mostrarLigacaoEmAndamento,
} from '../../modules/ligacao-em-andamento';
import {
  aoAcaoDeChamada as aoAcaoDoCallKit,
  aoAudioDoCallKit,
  aoDesligarPeloCallKit,
  esconderLigacaoCallKit,
  mostrarLigacaoCallKit,
  tomarAcaoPendente as tomarAcaoDoCallKit,
  terminarRecebendo,
} from '../../modules/ligacao-callkit';
import {
  aoAcaoDeChamada as aoAcaoDaNotificacao,
  cancelarChamadaRecebida,
  tomarAcaoPendente as tomarAcaoDaNotificacao,
} from '../../modules/ligacao-recebendo';

// Mesma sinalização do site (`/ws/calls`), para um ligar para o outro.
const SERVIDORES_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const SEM_RESPOSTA_MS = 45_000;
const SEM_CONEXAO_MS = 30_000;
const PING_MS = 25_000;
const REACAO_MS = 3_500;
const ID_SIMULACAO = 'simulacao';

export type FaseDaLigacao = 'recebendo' | 'chamando' | 'conectando' | 'emCurso' | 'encerrada';

export type Ligacao = {
  callId: string;
  chatId: string;
  /** A outra pessoa; em grupo, quem chamou. */
  peerId: string;
  nome: string;
  foto?: string | null;
  video: boolean;
  grupo: boolean;
  /** Sala de mensagens da chamada em grupo. */
  sideChatId?: string;
  euLiguei: boolean;
  fase: FaseDaLigacao;
  /** Por que acabou, mostrado por um instante antes de fechar. */
  motivo?: string;
  /** Recusaram: a tela fica aberta oferecendo ligar de novo. */
  recusada?: boolean;
  /** Quando as pontas se conectaram. */
  desde?: number;
  instavel?: boolean;
};

/** Quem está do outro lado: uma pessoa na ligação comum, várias no grupo. */
export type Pessoa = {
  nome: string;
  foto?: string | null;
  stream: MediaStream | null;
  /** Muda a cada faixa recebida, para o vídeo ser redesenhado. */
  faixas: number;
  mudo: boolean;
  semCamera: boolean;
  tela: boolean;
  mao: boolean;
};

export type Reacao = { id: string; de: string; emoji: string };

export type NovaLigacao = {
  chatId: string;
  peerId?: string;
  nome: string;
  foto?: string | null;
  video: boolean;
  grupo?: boolean;
  /** Só entra numa chamada em andamento; se ela já acabou, não começa outra. */
  soEntrar?: boolean;
};

type Contexto = {
  ligacao: Ligacao | null;
  local: MediaStream | null;
  pessoas: Record<string, Pessoa>;
  reacoes: Reacao[];
  minhaMao: boolean;
  mudo: boolean;
  semCamera: boolean;
  cameraFrontal: boolean;
  altoFalante: boolean;
  minimizada: boolean;
  ligar: (nova: NovaLigacao) => void;
  ligarDeNovo: () => void;
  atender: () => void;
  desligar: () => void;
  alternarMudo: () => void;
  alternarCamera: () => void;
  virarCamera: () => void;
  /** Chama mais gente: na ligação a dois, ela vira em grupo (igual ao site). */
  convidar: (ids: string[]) => void;
  alternarAltoFalante: () => void;
  enviarReacao: (emoji: string) => void;
  alternarMao: () => void;
  minimizar: (valor: boolean) => void;
  /** Só para ver como fica: liga uma ligação de mentira, já minimizada (sem falar com o servidor). */
  simular: (video: boolean) => void;
  /** Criei a ligação em grupo: posso silenciar, remover, bloquear entradas e aceitar quem pede. */
  souDono: boolean;
  trancada: boolean;
  /** Quem pediu para entrar na chamada bloqueada. */
  aguardando: { id: string; nome: string; foto?: string | null }[];
  trancar: (valor: boolean) => void;
  silenciarPessoa: (id: string) => void;
  removerPessoa: (id: string) => void;
  aceitarEntrada: (id: string) => void;
  compartilhandoTela: boolean;
  /** Começa a mandar a tela e minimiza a ligação; no iPhone abre o seletor do sistema. */
  iniciarTela: () => Promise<void>;
  pararTela: () => Promise<void>;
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

const novaPessoa = (nome: string, video: boolean, foto?: string | null): Pessoa => ({
  nome,
  foto,
  stream: null,
  faixas: 0,
  mudo: false,
  semCamera: !video,
  tela: false,
  mao: false,
});

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [ligacao, setLigacao] = useState<Ligacao | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [pessoas, setPessoas] = useState<Record<string, Pessoa>>({});
  const [reacoes, setReacoes] = useState<Reacao[]>([]);
  const [minhaMao, setMinhaMao] = useState(false);
  const [mudo, setMudo] = useState(false);
  const [semCamera, setSemCamera] = useState(false);
  const [cameraFrontal, setCameraFrontal] = useState(true);
  const [altoFalante, setAltoFalante] = useState(false);
  const [minimizada, setMinimizada] = useState(false);
  const [souDono, setSouDono] = useState(false);
  const [trancada, setTrancada] = useState(false);
  const [aguardando, setAguardando] = useState<string[]>([]);
  const [compartilhandoTela, setCompartilhandoTela] = useState(false);
  const nomes = useRef(new Map<string, string>());
  /** Vista escondida do iPhone que abre o seletor de transmissão do sistema. */
  const seletorRef = useRef(null);
  /** Trilha da tela enquanto compartilho; a da câmera fica guardada para voltar depois. */
  const telaRef = useRef<any>(null);
  const cameraGuardada = useRef<any>(null);

  const atual = useRef<Ligacao | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const fila = useRef<string[]>([]);
  /** Uma conexão por pessoa. */
  const conexoes = useRef(new Map<string, any>());
  /** Candidatos que chegaram antes da descrição do outro lado. */
  const candidatos = useRef(new Map<string, any[]>());
  const localRef = useRef<MediaStream | null>(null);
  const fotos = useRef(new Map<string, string | null | undefined>());
  const mudoRef = useRef(false);
  const semCameraRef = useRef(false);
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
  const ajustarPessoa = useCallback((id: string, parte: Partial<Pessoa>) => {
    setPessoas((antes) => (antes[id] ? { ...antes, [id]: { ...antes[id], ...parte } } : antes));
  }, []);

  const enviar = useCallback((dados: Record<string, unknown>) => {
    const texto = JSON.stringify(dados);
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(texto);
    // Sem conexão agora: vai assim que reconectar (o "desligar" não pode se perder).
    else fila.current.push(texto);
  }, []);

  /** A câmera foi aberta nesta ligação (desde o início, na de vídeo, ou ligada depois, na de voz)? */
  const temCameraLocal = () => (localRef.current?.getVideoTracks().length ?? 0) > 0;

  /** Conta aos outros se meu microfone e minha câmera estão ligados. */
  const avisarMidia = useCallback(() => {
    const c = atual.current;
    if (!c || c.fase === 'recebendo' || c.fase === 'encerrada') return;
    enviar({
      type: 'call:group-media-state',
      callId: c.callId,
      micMuted: mudoRef.current,
      camOff: telaRef.current ? false : !temCameraLocal() || semCameraRef.current,
      screen: Boolean(telaRef.current),
    });
  }, [enviar]);

  const pararPrazo = () => {
    if (prazo.current) clearTimeout(prazo.current);
    prazo.current = null;
  };

  const pararToques = () => {
    audioDaChamada?.stopRingtone();
    audioDaChamada?.stopRingback();
    Vibration.cancel();
  };

  const fecharConexao = (id: string) => {
    const conexao = conexoes.current.get(id);
    conexoes.current.delete(id);
    candidatos.current.delete(id);
    try {
      conexao?.close();
    } catch {
      /* já fechada */
    }
  };

  const fecharConexoes = () => [...conexoes.current.keys()].forEach(fecharConexao);

  const soltarMidia = useCallback(() => {
    pararPrazo();
    pararToques();
    fecharConexoes();
    candidatos.current.clear();
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    // Só parar não solta a captura da tela: sem liberar, o sistema continuaria gravando.
    telaRef.current?.release?.();
    cameraGuardada.current?.stop();
    cameraGuardada.current = null;
    telaRef.current = null;
    setCompartilhandoTela(false);
    setSouDono(false);
    setTrancada(false);
    setAguardando([]);
    audioDaChamada?.setKeepScreenOn(false);
    audioDaChamada?.stop();
    setLocal(null);
    setPessoas({});
    setReacoes([]);
    setMinhaMao(false);
  }, []);

  /** Fecha tudo; com `motivo`, a tela mostra o porquê antes de sumir. */
  const encerrar = useCallback(
    (motivo?: string, recusada?: boolean) => {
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
      mudar({ ...c, fase: 'encerrada', motivo, recusada });
      setMinimizada(false);
      if (!recusada) fechamento.current = setTimeout(() => mudar(null), 1800);
    },
    [mudar, soltarMidia],
  );

  /** Desliga, recusa (tocando) ou fecha o aviso de que acabou. */
  const desligar = useCallback(() => {
    const c = atual.current;
    if (!c) return;
    if (c.callId === ID_SIMULACAO) {
      mudar(null);
      setMinimizada(false);
      return;
    }
    if (c.fase !== 'encerrada') enviar({ type: c.fase === 'recebendo' ? 'call:reject' : 'call:end', callId: c.callId });
    encerrar();
  }, [encerrar, enviar, mudar]);

  const simular = useCallback(
    (video: boolean) => {
      mudar({
        callId: ID_SIMULACAO,
        chatId: ID_SIMULACAO,
        peerId: ID_SIMULACAO,
        nome: 'Davi',
        video,
        grupo: false,
        euLiguei: true,
        fase: 'chamando',
      });
      setMinimizada(true);
    },
    [mudar],
  );

  // Android: notificação fixa da ligação, que também mantém o microfone (e a câmera) funcionando
  // quando o app vai para o segundo plano. Some quando a ligação acaba ou ainda está tocando.
  const cameraAberta = Boolean(local && local.getVideoTracks().length > 0 && !semCamera);
  useEffect(() => {
    const c = ligacao;
    if (!c || c.callId === ID_SIMULACAO || c.fase === 'recebendo' || c.fase === 'encerrada') {
      esconderLigacaoEmAndamento();
      esconderLigacaoCallKit();
      return;
    }
    mostrarLigacaoCallKit(c.nome, c.fase === 'emCurso' ? 'emCurso' : c.fase === 'chamando' ? 'chamando' : 'conectando', c.video || cameraAberta);
    const estado =
      c.fase === 'chamando' ? 'Chamando...' : c.fase === 'conectando' ? 'Conectando...' : c.video ? 'Chamada de vídeo' : 'Ligação de voz';
    mostrarLigacaoEmAndamento(c.nome, estado, c.fase === 'emCurso' ? (c.desde ?? 0) : 0, c.video || cameraAberta);
  }, [ligacao?.callId, ligacao?.fase, ligacao?.nome, ligacao?.desde, ligacao?.video, cameraAberta]);
  useEffect(
    () => () => {
      esconderLigacaoEmAndamento();
      esconderLigacaoCallKit();
    },
    [],
  );
  // "Desligar" na notificação.
  const desligarRef = useRef(desligar);
  desligarRef.current = desligar;
  const atenderRef = useRef<() => void>(() => undefined);

  // Ligação recebida pela tela nativa (iPhone: CallKit; Android: notificação em tela cheia). Atender/Recusar
  // pode chegar antes de a ligação aparecer aqui (app que acabou de abrir): guardo e aplico quando ela chegar.
  const acoesNativas = useRef(new Map<string, 'atender' | 'recusar'>());
  const tratarAcaoNativa = useCallback((a: { tipo: string; callId: string } | null | undefined) => {
    if (!a || (a.tipo !== 'atender' && a.tipo !== 'recusar')) return;
    const c = atual.current;
    if (c && c.callId === a.callId && c.fase === 'recebendo') {
      if (a.tipo === 'atender') atenderRef.current();
      else desligarRef.current();
      return;
    }
    if (!c || c.callId !== a.callId) acoesNativas.current.set(a.callId, a.tipo);
  }, []);
  useEffect(() => {
    tratarAcaoNativa(tomarAcaoDoCallKit());
    tratarAcaoNativa(tomarAcaoDaNotificacao());
    const a = aoAcaoDoCallKit((x) => tratarAcaoNativa(x));
    const b = aoAcaoDaNotificacao((x) => tratarAcaoNativa(x));
    return () => {
      a();
      b();
    };
  }, [tratarAcaoNativa]);
  // Atendeu/recusou/acabou: some a tela nativa de ligação recebida e o toque dela.
  useEffect(() => {
    if (!ligacao || ligacao.fase === 'recebendo') return;
    terminarRecebendo(ligacao.callId);
    cancelarChamadaRecebida(ligacao.callId);
  }, [ligacao?.callId, ligacao?.fase]);
  useEffect(() => aoDesligarPelaNotificacao(() => desligarRef.current()), []);
  // iOS (CallKit): botão de desligar do sistema e aviso ao WebRTC de que o sistema ativou/desativou o áudio.
  useEffect(() => aoDesligarPeloCallKit(() => desligarRef.current()), []);
  useEffect(
    () =>
      aoAudioDoCallKit(
        () => webrtc?.RTCAudioSession?.audioSessionDidActivate(),
        () => webrtc?.RTCAudioSession?.audioSessionDidDeactivate(),
      ),
    [],
  );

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
    mudoRef.current = false;
    semCameraRef.current = false;
    fotos.current.clear();
    setPessoas({});
    setReacoes([]);
    setMinhaMao(false);
    setMudo(false);
    setSemCamera(false);
    setCameraFrontal(true);
    setAltoFalante(video);
    setMinimizada(false);
  }, []);

  /** Liga o áudio no modo de chamada. */
  const iniciarAudio = useCallback((video: boolean, chamando: boolean) => {
    // Quem liga ouve o "tu... tu..." de chamando. Com '_DEFAULT_' o Android tocava o toque de música do próprio
    // aparelho; '_DTMF_' é o tom de chamada no Android e o mesmo som padrão do app no iPhone.
    audioDaChamada?.start({ media: video ? 'video' : 'audio', ringback: chamando ? '_DTMF_' : '' });
    audioDaChamada?.setForceSpeakerphoneOn(video);
    audioDaChamada?.setKeepScreenOn(true);
  }, []);

  /** Busca fotos (e o nome do grupo) para a tela da ligação. */
  const carregarFotos = useCallback(
    (callId: string, chatId: string) => {
      chatApi
        .conversa(chatId)
        .then((conversa) => {
          const c = atual.current;
          if (!c || c.callId !== callId) return;
          [conversa.initiator, conversa.recipient, ...(conversa.participants ?? []).map((p) => p.user)].forEach((p) => {
            if (p) {
              fotos.current.set(p.id, p.profilePhotoUrl);
              nomes.current.set(p.id, p.name?.trim() || 'Participante');
            }
          });
          setPessoas((antes) =>
            Object.fromEntries(Object.entries(antes).map(([id, p]) => [id, { ...p, foto: fotos.current.get(id) }])),
          );
          if (!c.grupo) ajustar({ foto: fotos.current.get(c.peerId) });
          else if (conversa.groupName) ajustar({ nome: conversa.groupName });
        })
        .catch(() => {});
    },
    [ajustar],
  );

  const criarConexao = useCallback(
    (c: Ligacao, peerId: string, stream: MediaStream, ofertando: boolean) => {
      const conexao: any = new webrtc!.RTCPeerConnection({ iceServers: SERVIDORES_ICE });
      conexoes.current.set(peerId, conexao);
      stream.getTracks().forEach((t) => conexao.addTrack(t, stream));
      // Ligação de voz: abre o canal de vídeo nos dois sentidos (como o site), para ver a câmera ou a
      // tela do outro e para ligar a própria câmera depois sem refazer a conexão.
      // O canal leva a mesma transmissão do áudio: sem isso o site recebe o vídeo "solto" e não mostra.
      if (ofertando && stream.getVideoTracks().length === 0) {
        conexao.addTransceiver('video', { direction: 'sendrecv', streams: [stream] });
      }
      conexao.addEventListener('track', (ev: any) => {
        const [recebido] = ev.streams ?? [];
        setPessoas((antes) => {
          const p = antes[peerId] ?? novaPessoa('Participante', c.video, fotos.current.get(peerId));
          // Faixa que chegou sem transmissão (o outro celular não diz a qual pertence) entra junto com
          // as que já existem. Precisa ser uma transmissão nova: acrescentar numa recebida só muda a
          // lista aqui no JS, e o vídeo nativo continuaria só com o áudio (tela preta).
          const antigas = p.stream?.getTracks() ?? [];
          const base = recebido ? recebido.getTracks() : antigas;
          const soltas = recebido ? antigas.filter((t) => !base.includes(t) && t.readyState !== 'ended') : [];
          const todas = [...base, ...soltas];
          if (!todas.includes(ev.track)) todas.push(ev.track);
          const alvo = recebido && todas.length === base.length ? recebido : new webrtc!.MediaStream(todas);
          return { ...antes, [peerId]: { ...p, stream: alvo, faixas: p.faixas + 1 } };
        });
      });
      conexao.addEventListener('icecandidate', (ev: any) => {
        if (ev.candidate) {
          enviar({ type: 'rtc:candidate', callId: c.callId, to: peerId, candidate: ev.candidate.toJSON() });
        }
      });
      conexao.addEventListener('connectionstatechange', () => {
        if (conexoes.current.get(peerId) !== conexao) return;
        const estado = conexao.connectionState;
        const grupo = atual.current?.grupo;
        if (estado === 'connected') {
          pararPrazo();
          pararToques();
          ajustar({ fase: 'emCurso', desde: atual.current?.desde ?? Date.now(), instavel: false });
          avisarMidia();
        } else if (estado === 'disconnected' && !grupo) {
          ajustar({ instavel: true });
        } else if (estado === 'failed') {
          // No grupo, a falha com uma pessoa não derruba a chamada das outras.
          if (grupo) ajustarPessoa(peerId, { stream: null });
          else falhar('Não foi possível conectar nesta rede');
        }
      });
      return conexao;
    },
    [ajustar, ajustarPessoa, avisarMidia, enviar, falhar],
  );

  const aplicarCandidatos = async (peerId: string) => {
    const conexao = conexoes.current.get(peerId);
    if (!conexao?.remoteDescription) return;
    const pendentes = candidatos.current.get(peerId) ?? [];
    candidatos.current.delete(peerId);
    for (const candidato of pendentes) {
      try {
        await conexao.addIceCandidate(new webrtc!.RTCIceCandidate(candidato));
      } catch {
        /* candidato que não serve para esta rede */
      }
    }
  };

  const ofertar = useCallback(
    async (c: Ligacao, peerId: string) => {
      if (conexoes.current.has(peerId) || !localRef.current) return;
      const conexao = criarConexao(c, peerId, localRef.current, true);
      const oferta = await conexao.createOffer({});
      await conexao.setLocalDescription(oferta);
      enviar({ type: 'rtc:offer', callId: c.callId, to: peerId, sdp: conexao.localDescription ?? oferta });
    },
    [criarConexao, enviar],
  );

  const esperarConexao = useCallback(() => {
    pararPrazo();
    prazo.current = setTimeout(() => falhar('Não foi possível conectar nesta rede'), SEM_CONEXAO_MS);
  }, [falhar]);

  const ligar = useCallback(
    async ({ chatId, peerId = '', nome, foto, video, grupo = false, soEntrar = false }: NovaLigacao) => {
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
      // Grupo com chamada em andamento: entra nela em vez de começar outra.
      const andamento = grupo ? await chatApi.chamadaAtiva(chatId).catch(() => null) : null;
      // Enquanto consultava, pode ter chegado outra ligação.
      if (atual.current && atual.current.fase !== 'encerrada') return;
      const entrando = Boolean(andamento?.active && andamento.callId);
      // Tocou em «Entrar» e ela acabou no meio do caminho: não começa outra, que tocaria para todos.
      if (soEntrar && !entrando) {
        showAppToast({ type: 'info', text1: 'Essa chamada já terminou' });
        return;
      }
      const c: Ligacao = {
        callId: entrando ? andamento!.callId! : novoId(),
        chatId,
        peerId,
        nome,
        foto,
        video: entrando ? Boolean(andamento!.video) : video,
        grupo,
        euLiguei: !entrando,
        fase: entrando ? 'conectando' : 'chamando',
      };
      prepararTela(c.video);
      mudar(c);
      if (!grupo) setPessoas({ [peerId]: novaPessoa(nome, c.video, foto) });
      carregarFotos(c.callId, chatId);
      try {
        await abrirMidia(c.video);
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
      iniciarAudio(c.video, !entrando);
      if (entrando) {
        enviar({ type: 'call:request-join', callId: c.callId });
        esperarConexao();
        return;
      }
      if (grupo) enviar({ type: 'call:invite-group', callId: c.callId, chatId, video: c.video });
      else enviar({ type: 'call:invite', callId: c.callId, chatId, video: c.video, targetUserId: peerId });
      prazo.current = setTimeout(() => falhar('Sem resposta'), SEM_RESPOSTA_MS);
    },
    [abrirMidia, carregarFotos, enviar, esperarConexao, falhar, iniciarAudio, mudar, prepararTela, soltarMidia],
  );

  const ligarDeNovo = useCallback(() => {
    const c = atual.current;
    if (!c?.recusada) return;
    void ligar({ chatId: c.chatId, peerId: c.peerId, nome: c.nome, foto: c.foto, video: c.video });
  }, [ligar]);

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
    // Desligaram enquanto o aparelho abria o microfone/câmera: solta tudo e não atende.
    if (atual.current?.callId !== c.callId || atual.current.fase === 'encerrada') {
      localRef.current?.getTracks().forEach((t) => t.stop());
      soltarMidia();
      return;
    }
    // Voltar no Android durante o toque não deixa a ligação começar minimizada.
    setMinimizada(false);
    iniciarAudio(c.video, false);
    enviar({ type: 'call:accept', callId: c.callId });
    esperarConexao();
  }, [abrirMidia, ajustar, encerrar, enviar, esperarConexao, iniciarAudio, soltarMidia]);
  atenderRef.current = atender;

  const mostrarReacao = useCallback((de: string, emoji: string) => {
    const id = novoId();
    setReacoes((antes) => [...antes.slice(-11), { id, de, emoji }]);
    setTimeout(() => setReacoes((antes) => antes.filter((r) => r.id !== id)), REACAO_MS);
  }, []);

  /** Mensagem do servidor de ligações. */
  const receber = useCallback(
    async (msg: any) => {
      const c = atual.current;
      if (msg.type === 'call:incoming') {
        if (c && c.fase !== 'encerrada') return;
        const grupo = Boolean(msg.isGroupCall);
        const nova: Ligacao = {
          callId: msg.callId,
          chatId: msg.chatId,
          peerId: msg.from.id,
          nome: msg.from.name,
          video: Boolean(msg.video),
          grupo,
          sideChatId: msg.callSideChatId,
          euLiguei: false,
          fase: 'recebendo',
        };
        prepararTela(nova.video);
        mudar(nova);
        if (!grupo) setPessoas({ [nova.peerId]: novaPessoa(nova.nome, nova.video) });
        audioDaChamada?.startRingtone('_DEFAULT_', [0, 800, 400, 800], 'playback', 45);
        prazo.current = setTimeout(() => encerrar('Chamada perdida'), SEM_RESPOSTA_MS);
        carregarFotos(nova.callId, nova.chatId);
        // Já atendeu/recusou pela tela nativa antes de a ligação chegar aqui.
        const antes = acoesNativas.current.get(nova.callId);
        if (antes) {
          acoesNativas.current.delete(nova.callId);
          setTimeout(() => (antes === 'atender' ? atenderRef.current() : desligarRef.current()), 0);
        }
        return;
      }

      if (!c || msg.callId !== c.callId || c.fase === 'encerrada') {
        // Quem ligou desistiu e eu nem cheguei a mostrar a ligação: tira a tela nativa que ficou tocando.
        if (msg.type === 'call:ended' && msg.callId) {
          terminarRecebendo(String(msg.callId));
          cancelarChamadaRecebida(String(msg.callId));
        }
        return;
      }
      const de: string = msg.from ?? c.peerId;
      switch (msg.type) {
        case 'call:accepted':
          if (!c.euLiguei || c.grupo || !localRef.current) return;
          audioDaChamada?.stopRingback();
          ajustar({ fase: 'conectando' });
          esperarConexao();
          await ofertar(c, c.peerId);
          break;
        case 'call:invite-link':
          ajustar({ sideChatId: msg.callSideChatId });
          break;
        case 'call:group-progress':
        case 'call:group-signaling-offer':
          if (!c.grupo) return;
          if (c.fase === 'chamando') {
            audioDaChamada?.stopRingback();
            ajustar({ fase: 'conectando' });
            esperarConexao();
          }
          if (msg.remoteUserId) await ofertar(atual.current!, msg.remoteUserId);
          break;
        case 'call:group-sync': {
          if (msg.callSideChatId) ajustar({ sideChatId: msg.callSideChatId });
          const membros: any[] = msg.members ?? [];
          setPessoas((antes) => {
            const depois = { ...antes };
            membros.forEach((m) => {
              if (!m.id || m.id === user?.id) return;
              const p = depois[m.id] ?? novaPessoa('Participante', c.video, fotos.current.get(m.id));
              depois[m.id] = {
                ...p,
                nome: m.name || p.nome,
                mudo: Boolean(m.micMuted),
                semCamera: Boolean(m.camOff),
                tela: Boolean(m.screen),
              };
            });
            return depois;
          });
          setTrancada(Boolean(msg.locked));
          setAguardando((antes) =>
            msg.waitingApprovalCount === 0 ? [] : antes.filter((id) => !membros.some((m) => m.id === id)),
          );
          // O servidor começa com o padrão da chamada; se o meu estado for outro, aviso.
          const eu = membros.find((m) => m.id === user?.id);
          if (eu) setSouDono(Boolean(eu.isHost));
          if (eu && (Boolean(eu.micMuted) !== mudoRef.current || Boolean(eu.camOff) !== (!temCameraLocal() || semCameraRef.current))) {
            avisarMidia();
          }
          break;
        }
        case 'call:group-media-state':
          ajustarPessoa(msg.userId, {
            mudo: Boolean(msg.micMuted),
            semCamera: Boolean(msg.camOff),
            tela: Boolean(msg.screen),
          });
          break;
        case 'call:group-peer-left':
          fecharConexao(msg.userId);
          setPessoas((antes) => {
            const depois = { ...antes };
            delete depois[msg.userId];
            return depois;
          });
          break;
        case 'call:reaction':
          if (!msg.userId) return;
          if (typeof msg.emoji === 'string') mostrarReacao(msg.userId, msg.emoji);
          if (typeof msg.mao === 'boolean') ajustarPessoa(msg.userId, { mao: msg.mao });
          break;
        case 'rtc:offer': {
          if ((!c.grupo && c.euLiguei) || !localRef.current) return;
          const conexao = conexoes.current.get(de) ?? criarConexao(c, de, localRef.current, false);
          await conexao.setRemoteDescription(new webrtc!.RTCSessionDescription(msg.sdp));
          await aplicarCandidatos(de);
          // O canal de vídeo chega só para receber: abre também para enviar, para dar para ligar a
          // câmera no meio da ligação de voz. Sempre, mesmo com a câmera abrindo agora: senão ela
          // ficaria sem sair para o outro lado.
          {
            for (const t of conexao.getTransceivers?.() ?? []) {
              if (t.receiver?.track?.kind === 'video' && t.direction === 'recvonly') {
                try {
                  t.direction = 'sendrecv';
                } catch {
                  /* versão sem troca de direção: fica só recebendo */
                }
              }
            }
          }
          const resposta = await conexao.createAnswer();
          await conexao.setLocalDescription(resposta);
          enviar({ type: 'rtc:answer', callId: c.callId, to: de, sdp: conexao.localDescription ?? resposta });
          break;
        }
        case 'rtc:answer': {
          const conexao = conexoes.current.get(de);
          if (!conexao) return;
          await conexao.setRemoteDescription(new webrtc!.RTCSessionDescription(msg.sdp));
          await aplicarCandidatos(de);
          break;
        }
        case 'rtc:candidate':
          if (!msg.candidate) return;
          candidatos.current.set(de, [...(candidatos.current.get(de) ?? []), msg.candidate]);
          await aplicarCandidatos(de);
          break;
        case 'call:upgraded-to-group':
          // A ligação a dois vira grupo: o servidor manda refazer as conexões.
          fecharConexoes();
          ajustar({ grupo: true, sideChatId: msg.callSideChatId });
          ajustarPessoa(c.peerId, { stream: null });
          break;
        case 'call:group-join-pending':
          pararPrazo();
          showAppToast({ type: 'info', text1: 'Aguardando quem criou a chamada liberar sua entrada' });
          break;
        case 'call:group-join-request':
          if (!msg.userId) return;
          // Só quem criou a chamada recebe o pedido.
          setSouDono(true);
          setAguardando((antes) => (antes.includes(msg.userId) ? antes : [...antes, msg.userId]));
          showAppToast({ type: 'info', text1: `${nomes.current.get(msg.userId) ?? 'Alguém'} quer entrar na chamada` });
          break;
        case 'call:group-lock-state':
          setTrancada(Boolean(msg.locked));
          break;
        case 'call:group-join-approved':
          showAppToast({ type: 'success', text1: 'Entrada liberada' });
          esperarConexao();
          break;
        case 'call:force-mute':
          localRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          mudoRef.current = true;
          setMudo(true);
          showAppToast({ type: 'info', text1: 'Seu microfone foi silenciado' });
          break;
        case 'call:kicked':
          encerrar('Você foi removido da chamada');
          break;
        case 'call:busy':
          encerrar('Ocupado em outra ligação');
          break;
        case 'call:group-busy':
          encerrar('Alguém do grupo já está em outra ligação');
          break;
        case 'call:busy-self':
          encerrar('Você já está em outra ligação');
          break;
        case 'call:error':
          encerrar(msg.code === 'group-too-big' ? 'Grupo grande demais para uma chamada' : 'Não foi possível ligar');
          break;
        case 'call:rejected':
          encerrar('Ligação recusada', true);
          break;
        case 'call:ended':
          encerrar('Chamada encerrada');
          break;
      }
    },
    [
      ajustar,
      ajustarPessoa,
      avisarMidia,
      carregarFotos,
      criarConexao,
      encerrar,
      enviar,
      esperarConexao,
      mostrarReacao,
      mudar,
      ofertar,
      prepararTela,
      user?.id,
    ],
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
    const novo = !mudoRef.current;
    mudoRef.current = novo;
    localRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !novo;
    });
    setMudo(novo);
    avisarMidia();
  }, [avisarMidia]);

  /** Troca o vídeo que sai para cada pessoa (câmera, tela ou nada), sem refazer a conexão. */
  const trocarVideoEnviado = useCallback(async (trilha: any) => {
    await Promise.all(
      Array.from(conexoes.current.values()).map(async (conexao: any) => {
        const canal = (conexao.getTransceivers?.() ?? []).find(
          (t: any) => t.receiver?.track?.kind === 'video' && !t.stopped,
        );
        await canal?.sender?.replaceTrack(trilha).catch(() => {});
      }),
    );
  }, []);

  const pararTela = useCallback(async () => {
    const tela = telaRef.current;
    const stream = localRef.current;
    if (!tela || !stream) return;
    telaRef.current = null;
    const camera = cameraGuardada.current;
    cameraGuardada.current = null;
    stream.removeTrack(tela);
    tela.stop();
    tela.release?.();
    if (camera) stream.addTrack(camera);
    await trocarVideoEnviado(camera);
    setCompartilhandoTela(false);
    setLocal(new webrtc!.MediaStream(stream.getTracks()));
    avisarMidia();
  }, [avisarMidia, trocarVideoEnviado]);

  const iniciarTela = useCallback(async () => {
    const stream = localRef.current;
    if (!stream || telaRef.current) return;
    try {
      const captura: any = await (webrtc!.mediaDevices as any).getDisplayMedia();
      const [tela] = captura.getVideoTracks();
      // A ligação pode ter acabado enquanto o aparelho pedia a permissão.
      if (!tela || localRef.current !== stream) {
        tela?.stop();
        return;
      }
      const camera: any = stream.getVideoTracks()[0] ?? null;
      if (camera) stream.removeTrack(camera);
      cameraGuardada.current = camera;
      telaRef.current = tela;
      stream.addTrack(tela);
      // Parou pelo próprio sistema (barra de status do iPhone, aviso do Android).
      tela.addEventListener?.('ended', () => {
        if (telaRef.current === tela) void pararTela();
      });
      await trocarVideoEnviado(tela);
      setCompartilhandoTela(true);
      setLocal(new webrtc!.MediaStream(stream.getTracks()));
      avisarMidia();
      // Sai da frente: o que a pessoa quer mostrar é o resto do celular.
      setMinimizada(true);
      if (Platform.OS === 'ios') NativeModules.ScreenCapturePickerViewManager?.show(findNodeHandle(seletorRef.current) ?? 0);
    } catch {
      // Recusar a permissão também cai aqui.
      showAppToast({ type: 'error', text1: 'Não foi possível compartilhar a tela' });
    }
  }, [avisarMidia, pararTela, trocarVideoEnviado]);

  const abrindoCamera = useRef(false);
  /** Ligação de voz: abre a câmera e manda o vídeo pelo canal que já existe, sem refazer a conexão. */
  const ligarCamera = useCallback(async () => {
    const stream = localRef.current;
    if (!stream || abrindoCamera.current || telaRef.current) return;
    abrindoCamera.current = true;
    try {
      const novo = await webrtc!.mediaDevices.getUserMedia({ video: { facingMode: 'user' } } as any);
      const [trilha] = novo.getVideoTracks();
      if (!trilha) return;
      // A ligação pode ter acabado enquanto o aparelho pedia a permissão.
      if (localRef.current !== stream) {
        trilha.stop();
        return;
      }
      stream.addTrack(trilha);
      await Promise.all(
        Array.from(conexoes.current.values()).map(async (conexao: any) => {
          const canal = (conexao.getTransceivers?.() ?? []).find(
            (t: any) => t.receiver?.track?.kind === 'video' && !t.stopped,
          );
          await canal?.sender?.replaceTrack(trilha).catch(() => {});
        }),
      );
      semCameraRef.current = false;
      setSemCamera(false);
      setCameraFrontal(true);
      // Objeto novo para a tela redesenhar com o vídeo.
      setLocal(new webrtc!.MediaStream(stream.getTracks()));
      avisarMidia();
    } catch {
      Alert.alert('Câmera', 'Não foi possível abrir a câmera.');
    } finally {
      abrindoCamera.current = false;
    }
  }, [avisarMidia]);

  const alternarCamera = useCallback(() => {
    // Compartilhando: o botão da câmera encerra a tela e volta para a câmera.
    if (telaRef.current) {
      void pararTela().then(() => {
        const camera: any = localRef.current?.getVideoTracks()[0];
        if (!camera) return ligarCamera();
        camera.enabled = true;
        semCameraRef.current = false;
        setSemCamera(false);
        avisarMidia();
      });
      return;
    }
    if (!temCameraLocal()) {
      void ligarCamera();
      return;
    }
    const novo = !semCameraRef.current;
    semCameraRef.current = novo;
    localRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !novo;
    });
    setSemCamera(novo);
    avisarMidia();
  }, [avisarMidia, ligarCamera, pararTela]);

  const virarCamera = useCallback(() => {
    const trilha: any = localRef.current?.getVideoTracks()[0];
    if (!trilha || telaRef.current) return;
    trilha._switchCamera();
    setCameraFrontal((v) => !v);
  }, []);

  const alternarAltoFalante = useCallback(() => {
    setAltoFalante((antes) => {
      audioDaChamada?.setForceSpeakerphoneOn(!antes);
      return !antes;
    });
  }, []);

  const enviarReacao = useCallback(
    (emoji: string) => {
      const c = atual.current;
      if (!c) return;
      enviar({ type: 'call:reaction', callId: c.callId, emoji });
      mostrarReacao('eu', emoji);
    },
    [enviar, mostrarReacao],
  );

  const alternarMao = useCallback(() => {
    const c = atual.current;
    if (!c) return;
    enviar({ type: 'call:reaction', callId: c.callId, mao: !minhaMao });
    setMinhaMao(!minhaMao);
  }, [enviar, minhaMao]);

  const convidar = useCallback(
    (ids: string[]) => {
      const c = atual.current;
      const unicos = Array.from(new Set(ids.filter(Boolean)));
      if (!c || unicos.length === 0) return;
      if (c.grupo) enviar({ type: 'call:group-add-invite', callId: c.callId, targetUserIds: unicos });
      else enviar({ type: 'call:upgrade-to-group', callId: c.callId, targetUserIds: unicos });
    },
    [enviar],
  );

  const acaoDoDono = useCallback(
    (acao: string, parte: Record<string, unknown>) => {
      const c = atual.current;
      if (c?.grupo) enviar({ type: 'call:group-host-action', callId: c.callId, action: acao, ...parte });
    },
    [enviar],
  );
  const trancar = useCallback((locked: boolean) => acaoDoDono('set-lock', { locked }), [acaoDoDono]);
  const silenciarPessoa = useCallback((targetUserId: string) => acaoDoDono('mute', { targetUserId }), [acaoDoDono]);
  const removerPessoa = useCallback((targetUserId: string) => acaoDoDono('kick', { targetUserId }), [acaoDoDono]);
  const aceitarEntrada = useCallback(
    (targetUserId: string) => {
      acaoDoDono('approve-join', { targetUserId });
      setAguardando((antes) => antes.filter((id) => id !== targetUserId));
    },
    [acaoDoDono],
  );

  const valor = useMemo<Contexto>(
    () => ({
      ligacao,
      local,
      pessoas,
      reacoes,
      minhaMao,
      mudo,
      semCamera,
      cameraFrontal,
      altoFalante,
      minimizada,
      ligar: (nova) => void ligar(nova),
      ligarDeNovo,
      atender: () => void atender(),
      desligar,
      alternarMudo,
      alternarCamera,
      virarCamera,
      convidar,
      alternarAltoFalante,
      enviarReacao,
      alternarMao,
      minimizar: setMinimizada,
      simular,
      souDono,
      trancada,
      aguardando: aguardando.map((id) => ({ id, nome: nomes.current.get(id) ?? 'Alguém', foto: fotos.current.get(id) })),
      trancar,
      silenciarPessoa,
      removerPessoa,
      aceitarEntrada,
      compartilhandoTela,
      iniciarTela,
      pararTela,
    }),
    [
      ligacao,
      local,
      pessoas,
      reacoes,
      minhaMao,
      mudo,
      semCamera,
      cameraFrontal,
      altoFalante,
      minimizada,
      ligar,
      ligarDeNovo,
      atender,
      desligar,
      alternarMudo,
      alternarCamera,
      virarCamera,
      convidar,
      alternarAltoFalante,
      enviarReacao,
      alternarMao,
      souDono,
      trancada,
      aguardando,
      trancar,
      silenciarPessoa,
      removerPessoa,
      aceitarEntrada,
      compartilhandoTela,
      iniciarTela,
      pararTela,
    ],
  );

  return (
    <CallContext.Provider value={valor}>
      <ComBarraDaLigacao>{children}</ComBarraDaLigacao>
      <TelaDeLigacao />
      {Platform.OS === 'ios' && webrtc ? (
        <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} pointerEvents="none">
          <webrtc.ScreenCapturePickerView ref={seletorRef} />
        </View>
      ) : null}
    </CallContext.Provider>
  );
}
