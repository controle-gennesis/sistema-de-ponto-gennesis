import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import {
  Hand,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Phone,
  PhoneOff,
  ScreenShare,
  SwitchCamera,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  type LucideIcon,
} from 'lucide-react-native';
import { navigationRef } from '../navigation/navigationRef';
import { ChatAvatar } from '../chat/ui';
import { GlassBlur } from '../components/GlassBg';
import { useTheme } from '../context/ThemeContext';
import { webrtc } from './webrtc';
import { useLigacoes, type Pessoa, type Reacao } from './CallProvider';
import { aoMudarPip, definirPipAtivo } from '../../modules/ligacao-pip';
import { PainelAdicionar, PainelPessoas } from './PaineisDaLigacao';
import { useAuth } from '../context/AuthContext';

/** Fundo liso e bem escuro, como o do WhatsApp (sem o papel de parede das conversas). */
const FUNDO = '#0b0c0e';
const PAINEL = '#1c1d21';
const BOTAO = '#2c2e33';
const VERMELHO = '#e11d48';
const VERDE = '#16a34a';
const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🎉'];

/** Miniatura da própria câmera (ou da do outro, se trocadas). */
const MINI_L = 108;
const MINI_A = 162;
const MARGEM = 14;
/** Retângulo da ligação de vídeo minimizada. */
const PIP_L = 128;
const PIP_A = 190;

/** A câmera ou a tela da pessoa estão chegando? */
const mostraVideo = (p?: Pessoa) => !!p?.stream && p.stream.getVideoTracks().length > 0 && (p.tela || !p.semCamera);

const relogio = (segundos: number) => {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = String(segundos % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** Botão redondo com o nome embaixo, como no WhatsApp. Aceso: fundo branco e ícone escuro. */
function BotaoRedondo({
  icon: Icone,
  rotulo,
  onPress,
  ligado,
  cor,
}: {
  icon: LucideIcon;
  rotulo: string;
  onPress: () => void;
  ligado?: boolean;
  cor?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityLabel={rotulo}
      accessibilityState={{ selected: ligado }}
      style={styles.botaoCaixa}
    >
      <View style={[styles.botao, { backgroundColor: cor ?? (ligado ? '#ffffff' : BOTAO) }]}>
        <Icone size={26} color={ligado && !cor ? '#111827' : '#ffffff'} strokeWidth={2} />
      </View>
      <Text style={styles.botaoTexto} numberOfLines={1}>
        {rotulo}
      </Text>
    </TouchableOpacity>
  );
}

/** Botão da barra do iPhone (padrão do iOS): só o ícone, dentro de uma pílula. */
function BotaoDaPilula({
  icon: Icone,
  rotulo,
  onPress,
  ligado,
  cor,
}: {
  icon: LucideIcon;
  rotulo: string;
  onPress: () => void;
  ligado?: boolean;
  cor?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityLabel={rotulo}
      accessibilityState={{ selected: ligado }}
      style={[styles.botaoPilula, { backgroundColor: cor ?? (ligado ? '#ffffff' : 'rgba(255,255,255,0.16)') }]}
    >
      <Icone size={24} color={ligado && !cor ? '#111827' : '#ffffff'} strokeWidth={2} />
    </TouchableOpacity>
  );
}

/** Botão redondo do topo (minimizar, adicionar pessoa, conversa). */
function BotaoTopo({ icon: Icone, rotulo, onPress }: { icon: LucideIcon; rotulo: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityLabel={rotulo} style={styles.botaoTopo}>
      <Icone size={22} color="#ffffff" strokeWidth={2.1} />
    </TouchableOpacity>
  );
}

/** Linha do menu «Mais». */
function ItemDoMenu({ icon: Icone, texto, onPress }: { icon: LucideIcon; texto: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.itemMenu} onPress={onPress} activeOpacity={0.7}>
      <Icone size={20} color="#ffffff" />
      <Text style={styles.itemMenuTexto}>{texto}</Text>
    </TouchableOpacity>
  );
}

/** Quadro de uma pessoa na chamada em grupo. */
function Quadro({
  nome,
  foto,
  video,
  mudo,
  mao,
  espelhar,
  inteiro,
  colunas,
  linhas,
}: {
  nome: string;
  foto?: string | null;
  video: string | null;
  mudo: boolean;
  mao: boolean;
  espelhar?: boolean;
  /** Tela compartilhada: mostra inteira, sem cortar. */
  inteiro?: boolean;
  colunas: number;
  linhas: number;
}) {
  const RTCView = webrtc?.RTCView;
  return (
    <View style={{ width: `${100 / colunas}%`, height: `${100 / linhas}%`, padding: 4 }}>
      <View style={styles.quadro}>
        {RTCView && video ? (
          <RTCView
            streamURL={video}
            style={StyleSheet.absoluteFill}
            objectFit={inteiro ? 'contain' : 'cover'}
            mirror={espelhar}
            zOrder={0}
          />
        ) : (
          <ChatAvatar uri={foto} size={linhas > 3 ? 40 : 72} />
        )}
        <View style={styles.quadroNome}>
          {mudo ? <MicOff size={13} color="#fca5a5" /> : null}
          <Text style={styles.quadroTexto} numberOfLines={1}>
            {nome}
          </Text>
        </View>
        {mao ? (
          <View style={styles.quadroMao}>
            <Hand size={16} color="#422006" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Emoji que sobe e some, com o nome de quem mandou. */
function Subindo({ reacao, nome }: { reacao: Reacao; nome: string }) {
  const andamento = useRef(new Animated.Value(0)).current;
  const [esquerda] = useState(() => 16 + Math.random() * 90);
  useEffect(() => {
    Animated.timing(andamento, { toValue: 1, duration: 3200, useNativeDriver: true }).start();
  }, [andamento]);
  return (
    <Animated.View
      style={[
        styles.subindo,
        {
          left: esquerda,
          opacity: andamento.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateY: andamento.interpolate({ inputRange: [0, 1], outputRange: [0, -300] }) }],
        },
      ]}
    >
      <Text style={styles.subindoEmoji}>{reacao.emoji}</Text>
      <Text style={styles.subindoNome} numberOfLines={1}>
        {nome}
      </Text>
    </Animated.View>
  );
}

/**
 * Miniatura que dá para arrastar e que gruda no canto mais perto ao soltar. Um toque troca os vídeos.
 * Anda por left/top (e não por transform) porque, no Android, o vídeo não acompanha o transform.
 */
function MiniaturaArrastavel({
  streamURL,
  espelhar,
  topo,
  base,
  onTrocar,
  largura = MINI_L,
  altura = MINI_A,
  foto,
}: {
  /** Sem vídeo para mostrar ainda: aparece a foto da pessoa. */
  streamURL: string | null;
  espelhar: boolean;
  largura?: number;
  altura?: number;
  foto?: string | null;
  /** Limites de onde ela pode ficar: abaixo do cabeçalho e acima dos botões. */
  topo: number;
  base: number;
  onTrocar: () => void;
}) {
  const RTCView = webrtc?.RTCView;
  const { width } = useWindowDimensions();
  const cantos = useMemo(() => {
    const esquerda = MARGEM;
    const direita = width - largura - MARGEM;
    const cima = topo;
    const baixo = Math.max(topo, base - altura);
    return { esquerda, direita, cima, baixo };
  }, [width, topo, base, largura, altura]);

  /** Canto onde ela está: começa embaixo à direita. */
  const lado = useRef({ direita: true, baixo: true });
  const pos = useRef(new Animated.ValueXY({ x: cantos.direita, y: cantos.baixo })).current;
  const atual = useRef({ x: cantos.direita, y: cantos.baixo });
  const cantosRef = useRef(cantos);
  cantosRef.current = cantos;
  const trocarRef = useRef(onTrocar);
  trocarRef.current = onTrocar;

  const irParaCanto = (animar: boolean) => {
    const c = cantosRef.current;
    const alvo = {
      x: lado.current.direita ? c.direita : c.esquerda,
      y: lado.current.baixo ? c.baixo : c.cima,
    };
    atual.current = alvo;
    if (animar) Animated.spring(pos, { toValue: alvo, useNativeDriver: false, friction: 7 }).start();
    else pos.setValue(alvo);
  };

  // A tela girou ou os botões mudaram de altura: volta para o mesmo canto.
  useEffect(() => {
    irParaCanto(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cantos]);

  const arrasto = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          // Pegou no meio do deslize até o canto: continua de onde ela está, sem pular.
          pos.stopAnimation((v) => {
            atual.current = v;
          });
          pos.setOffset(atual.current);
          pos.setValue({ x: 0, y: 0 });
        },
        onPanResponderMove: Animated.event([null, { dx: pos.x, dy: pos.y }], { useNativeDriver: false }),
        onPanResponderRelease: (_e, g) => {
          pos.flattenOffset();
          if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) {
            pos.setValue(atual.current);
            trocarRef.current();
            return;
          }
          const c = cantosRef.current;
          const x = atual.current.x + g.dx;
          const y = atual.current.y + g.dy;
          lado.current = {
            direita: x + largura / 2 > (c.esquerda + c.direita + largura) / 2,
            baixo: y + altura / 2 > (c.cima + c.baixo + altura) / 2,
          };
          irParaCanto(true);
        },
        onPanResponderTerminate: () => {
          pos.flattenOffset();
          irParaCanto(true);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pos],
  );

  if (!RTCView && streamURL) return null;
  return (
    <Animated.View
      {...arrasto.panHandlers}
      accessibilityLabel="Arraste para mover. Toque para trocar os vídeos"
      style={[styles.miniatura, { left: pos.x, top: pos.y, width: largura, height: altura }]}
    >
      <View style={[StyleSheet.absoluteFill, !streamURL && styles.miniaturaSemVideo]} pointerEvents="none">
        {RTCView && streamURL ? (
          <RTCView
            streamURL={streamURL}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror={espelhar}
            // Android: cada vídeo em um nível diferente (a miniatura sempre acima do grande, que fica no 1).
            // No mesmo nível uma das duas superfícies ficava preta.
            zOrder={Platform.OS === 'android' ? 2 : 1}
            // Android: a superfície do vídeo ignora o borderRadius do RN; o raio vai por um ajuste nativo (patches/).
            {...({ cornerRadius: 18 } as object)}
          />
        ) : (
          <ChatAvatar uri={foto} size={56} />
        )}
      </View>
    </Animated.View>
  );
}

/** Tela da ligação: por cima de tudo, no padrão do WhatsApp. */
export default function TelaDeLigacao() {
  const chamada = useLigacoes();
  const { ligacao, local, pessoas, reacoes, minhaMao, mudo, semCamera, cameraFrontal, altoFalante, minimizada } = chamada;
  /** Menu «Mais» (reações, mão, pessoas, virar câmera) e os painéis de pessoas. */
  const [mais, setMais] = useState(false);
  const [painel, setPainel] = useState<'pessoas' | 'adicionar' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { colors } = useTheme();
  const [segundos, setSegundos] = useState(0);
  const [trocado, setTrocado] = useState(false);
  /** Altura do painel de botões, para o menu e a miniatura ficarem logo acima dele. */
  const [alturaPainel, setAlturaPainel] = useState(260);

  // Janelinha flutuante (PiP): só em vídeo individual em curso, com o vídeo do outro (ou a câmera) no ar.
  // No Android o módulo entra no PiP ao apertar Início; no iPhone é o próprio RTCView (iosPIP, abaixo).
  const pipPossivel =
    !!ligacao &&
    ligacao.video &&
    ligacao.fase === 'emCurso' &&
    !ligacao.grupo &&
    ligacao.callId !== 'simulacao' &&
    (mostraVideo(pessoas[ligacao.peerId]) || (!!local && local.getVideoTracks().length > 0 && !semCamera));
  const [emPip, setEmPip] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    definirPipAtivo(pipPossivel);
    return () => definirPipAtivo(false);
  }, [pipPossivel]);
  useEffect(() => aoMudarPip(setEmPip), []);
  // Se estava minimizada (retângulo no app) e virou janelinha, abre a tela cheia para mostrar o vídeo.
  useEffect(() => {
    if (emPip && minimizada) chamada.minimizar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emPip]);

  const desde = ligacao?.desde;
  useEffect(() => {
    setSegundos(0);
    if (!desde) return;
    const contar = () => setSegundos(Math.floor((Date.now() - desde) / 1000));
    contar();
    const id = setInterval(contar, 1000);
    return () => clearInterval(id);
  }, [desde]);

  useEffect(() => {
    setTrocado(false);
    setMais(false);
    setPainel(null);
  }, [ligacao?.callId]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 2500);
    return () => clearTimeout(t);
  }, [aviso]);

  if (!ligacao) return null;

  const { fase, video, nome, foto, grupo } = ligacao;
  const estado =
    fase === 'recebendo'
      ? video
        ? 'Chamada de vídeo recebida'
        : 'Ligação de voz recebida'
      : fase === 'chamando'
        ? 'Chamando...'
        : fase === 'conectando'
          ? 'Conectando...'
          : fase === 'encerrada'
            ? (ligacao.motivo ?? 'Chamada encerrada')
            : ligacao.instavel
              ? 'Reconectando...'
              : relogio(segundos);

  // Minimizada: ligação de voz vira a barra do topo do app (BarraDaLigacao.tsx); a de vídeo vira este retângulo.
  if (minimizada && fase !== 'recebendo') {
    if (!video || fase === 'encerrada') return null;
    const doOutro = Object.values(pessoas).find((p) => mostraVideo(p));
    const aoVivo = doOutro?.stream ?? (local && local.getVideoTracks().length > 0 && !semCamera ? local : null);
    const retangulo = (
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <MiniaturaArrastavel
          streamURL={aoVivo ? aoVivo.toURL() : null}
          espelhar={aoVivo === local && cameraFrontal}
          largura={PIP_L}
          altura={PIP_A}
          foto={foto}
          topo={insets.top + 8}
          base={height - insets.bottom - 100}
          onTrocar={() => chamada.minimizar(false)}
        />
      </View>
    );
    return Platform.OS === 'ios' ? <FullWindowOverlay>{retangulo}</FullWindowOverlay> : retangulo;
  }

  const RTCView = webrtc?.RTCView;
  const emCurso = fase !== 'encerrada' && fase !== 'recebendo';
  const outro = grupo ? undefined : pessoas[ligacao.peerId];
  const remoto = outro?.stream ?? null;
  const temRemoto = emCurso && !grupo && mostraVideo(outro);
  // A câmera pode ter vindo ligada (vídeo) ou ter sido ligada no meio de uma ligação de voz.
  const cameraAberta = !!local && local.getVideoTracks().length > 0;
  const { compartilhandoTela } = chamada;
  // Compartilhando, a trilha local é a própria tela: não mostro (viraria um espelho dentro do outro).
  const temLocal = emCurso && cameraAberta && !semCamera && !compartilhandoTela;
  const lista = Object.entries(pessoas);
  const quadros = lista.length + 1;
  const colunas = quadros <= 2 ? 1 : 2;
  const linhas = Math.ceil(quadros / colunas);
  const maos = lista.filter(([, p]) => p.mao).map(([, p]) => p.nome);
  // Enquanto o outro não aparece, a própria câmera ocupa a tela; depois ela vira a miniatura.
  const grande = temRemoto ? (trocado && temLocal ? local : remoto) : temLocal ? local : null;
  const pequeno = temRemoto && temLocal ? (trocado ? remoto : local) : null;
  // Na chamada de vídeo (iPhone e Android) os botões vão numa barra só com os ícones, em pílula.
  const pilula = video || (cameraAberta && !compartilhandoTela);
  const semBotoesNoTopo = fase === 'recebendo' || fase === 'encerrada';
  const topoDosAvisos = insets.top + 128;

  const abrirConversa = () => {
    chamada.minimizar(true);
    if (navigationRef.isReady()) navigationRef.navigate('ChatConversa', { chatId: ligacao.sideChatId ?? ligacao.chatId });
  };

  const fecharMenu = () => setMais(false);
  const compartilharTela = () => {
    fecharMenu();
    if (compartilhandoTela) void chamada.pararTela();
    else if (fase === 'emCurso') void chamada.iniciarTela();
    else setAviso('Aguarde a ligação conectar para compartilhar a tela');
  };
  const textoDaTela = compartilhandoTela ? 'Parar de compartilhar' : 'Compartilhar a tela';
  const controlesDoDono =
    grupo && chamada.souDono
      ? {
          trancada: chamada.trancada,
          aguardando: chamada.aguardando,
          onTrancar: chamada.trancar,
          onSilenciar: chamada.silenciarPessoa,
          onRemover: chamada.removerPessoa,
          onAceitar: chamada.aceitarEntrada,
        }
      : undefined;

  // O vídeo grande fica sozinho numa camada própria. No iPhone a vista nativa do vídeo desenha por cima
  // dos botões quando está na mesma camada (na chamada de saída só a câmera aparecia), então no iOS ela
  // vai numa janela separada, por baixo da janela dos botões.
  const videoGrande =
    RTCView && grande ? (
      <RTCView
        streamURL={grande.toURL()}
        // A chave inclui as trilhas de vídeo: ligar a câmera no meio da ligação de voz muda a trilha e o Android
        // ficava preso no quadro preto da vista criada antes dela existir.
        key={`${grande.toURL()}-${outro?.faixas ?? 0}-${grande.getVideoTracks().map((t) => t.id).join(',')}`}
        style={StyleSheet.absoluteFill}
        mirror={grande === local && cameraFrontal}
        objectFit={grande === remoto && outro?.tela ? 'contain' : 'cover'}
        // Android: nível 1 (acima do fundo da janela, que esconderia o nível 0) e abaixo da miniatura (nível 2).
        zOrder={Platform.OS === 'android' ? 1 : 0}
        // iPhone: ao ir para a tela inicial o vídeo do outro continua na janelinha do sistema (iOS 15+).
        iosPIP={
          Platform.OS === 'ios' && pipPossivel && grande === remoto
            ? { enabled: true, startAutomatically: true, stopAutomatically: true, preferredSize: { width: 720, height: 1280 } }
            : undefined
        }
      />
    ) : null;

  const conteudo = (
    <View style={styles.conteudo}>
      <View style={[styles.topo, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {semBotoesNoTopo ? (
          <View style={styles.vaga} />
        ) : (
          <BotaoTopo icon={Minimize2} rotulo="Minimizar" onPress={() => chamada.minimizar(true)} />
        )}
        <View style={styles.titulos} pointerEvents="none">
          <Text style={styles.nome} numberOfLines={1}>
            {nome}
          </Text>
          <Text style={styles.estado} numberOfLines={2}>
            {estado}
          </Text>
        </View>
        {semBotoesNoTopo ? (
          <View style={styles.vaga} />
        ) : (
          <View style={styles.colunaTopo}>
            <BotaoTopo
              icon={UserPlus}
              rotulo="Adicionar pessoas"
              onPress={() => {
                fecharMenu();
                setPainel('adicionar');
              }}
            />
            <BotaoTopo icon={MessageCircle} rotulo="Abrir conversa" onPress={abrirConversa} />
            {pilula && temLocal ? <BotaoTopo icon={SwitchCamera} rotulo="Virar câmera" onPress={chamada.virarCamera} /> : null}
          </View>
        )}
      </View>

      {grupo && emCurso ? (
        <View style={styles.grade}>
          <Quadro
            nome="Você"
            video={temLocal && local ? local.toURL() : null}
            mudo={mudo}
            mao={minhaMao}
            espelhar={cameraFrontal}
            colunas={colunas}
            linhas={linhas}
          />
          {lista.map(([id, p]) => (
            <Quadro
              key={`${id}-${p.faixas}`}
              nome={p.nome}
              foto={p.foto}
              video={mostraVideo(p) ? p.stream!.toURL() : null}
              mudo={p.mudo}
              mao={p.mao}
              inteiro={p.tela}
              colunas={colunas}
              linhas={linhas}
            />
          ))}
        </View>
      ) : (
        <View style={styles.meio} pointerEvents="none">
          {grande ? null : <ChatAvatar uri={foto} size={188} />}
        </View>
      )}

      {!grupo && emCurso && (maos.length || minhaMao) ? (
        <View style={[styles.aviso, { top: topoDosAvisos }]} pointerEvents="none">
          <Hand size={15} color="#422006" />
          <Text style={styles.avisoTexto} numberOfLines={1}>
            {maos.length ? `${maos[0]} levantou a mão` : 'Você levantou a mão'}
          </Text>
        </View>
      ) : null}

      {emCurso && compartilhandoTela ? (
        <TouchableOpacity
          style={[styles.faixa, { top: insets.top + 60 }]}
          onPress={() => void chamada.pararTela()}
          activeOpacity={0.8}
        >
          <ScreenShare size={16} color="#ffffff" />
          <Text style={styles.faixaTexto}>Compartilhando a tela · Parar</Text>
        </TouchableOpacity>
      ) : emCurso && controlesDoDono?.aguardando.length ? (
        <TouchableOpacity
          style={[styles.faixa, { top: insets.top + 60 }]}
          onPress={() => setPainel('pessoas')}
          activeOpacity={0.8}
        >
          <Users size={16} color="#ffffff" />
          <Text style={styles.faixaTexto}>
            {controlesDoDono.aguardando.length === 1
              ? `${controlesDoDono.aguardando[0].nome} quer entrar · Ver`
              : `${controlesDoDono.aguardando.length} pessoas querem entrar · Ver`}
          </Text>
        </TouchableOpacity>
      ) : null}

      {aviso ? (
        <View style={[styles.aviso, { top: topoDosAvisos }]} pointerEvents="none">
          <Text style={styles.avisoTexto} numberOfLines={2}>
            {aviso}
          </Text>
        </View>
      ) : null}

      <View style={[styles.reacoes, { bottom: alturaPainel + 24 }]} pointerEvents="none">
        {reacoes.map((r) => (
          <Subindo key={r.id} reacao={r} nome={r.de === 'eu' ? 'Você' : (pessoas[r.de]?.nome ?? '')} />
        ))}
      </View>

      {pequeno ? (
        <MiniaturaArrastavel
          streamURL={pequeno.toURL()}
          espelhar={pequeno === local && cameraFrontal}
          topo={insets.top + 130}
          base={height - alturaPainel - 16}
          onTrocar={() => setTrocado((v) => !v)}
        />
      ) : null}

      {fase === 'recebendo' ? (
        <View style={[styles.atender, { paddingBottom: insets.bottom + 36 }]}>
          <BotaoRedondo icon={PhoneOff} rotulo="Recusar" cor={VERMELHO} onPress={chamada.desligar} />
          <BotaoRedondo icon={video ? Video : Phone} rotulo="Atender" cor={VERDE} onPress={chamada.atender} />
        </View>
      ) : fase === 'encerrada' && ligacao.recusada ? (
        <View style={[styles.atender, { paddingBottom: insets.bottom + 36 }]}>
          <BotaoRedondo icon={PhoneOff} rotulo="Fechar" onPress={chamada.desligar} />
          <BotaoRedondo icon={Phone} rotulo="Ligar de novo" cor={VERDE} onPress={chamada.ligarDeNovo} />
        </View>
      ) : fase === 'encerrada' ? (
        <View style={{ height: insets.bottom }} />
      ) : pilula ? (
        <View
          style={[styles.pilula, { marginBottom: insets.bottom + 8 }]}
          onLayout={(e) => setAlturaPainel(e.nativeEvent.layout.height + insets.bottom + 8)}
        >
          <BotaoDaPilula icon={MoreHorizontal} rotulo="Mais" ligado={mais} onPress={() => setMais((v) => !v)} />
          <BotaoDaPilula icon={Volume2} rotulo="Alto-falante" ligado={altoFalante} onPress={chamada.alternarAltoFalante} />
          <BotaoDaPilula icon={temLocal ? Video : VideoOff} rotulo="Vídeo" ligado={temLocal} onPress={chamada.alternarCamera} />
          <BotaoDaPilula icon={mudo ? MicOff : Mic} rotulo={mudo ? 'Ativar som' : 'Silenciar'} ligado={mudo} onPress={chamada.alternarMudo} />
          <BotaoDaPilula icon={PhoneOff} rotulo="Encerrar" cor={VERMELHO} onPress={chamada.desligar} />
        </View>
      ) : (
        <View
          style={[styles.painel, { marginBottom: insets.bottom + 12 }]}
          onLayout={(e) => setAlturaPainel(e.nativeEvent.layout.height + insets.bottom + 12)}
        >
          <View style={styles.fileira}>
            <BotaoRedondo icon={Volume2} rotulo="Alto-falante" ligado={altoFalante} onPress={chamada.alternarAltoFalante} />
            <BotaoRedondo
              icon={temLocal ? Video : VideoOff}
              rotulo="Vídeo"
              ligado={temLocal}
              onPress={chamada.alternarCamera}
            />
            <BotaoRedondo
              icon={mudo ? MicOff : Mic}
              rotulo={mudo ? 'Ativar som' : 'Silenciar'}
              ligado={mudo}
              onPress={chamada.alternarMudo}
            />
          </View>
          <View style={styles.fileira}>
            <BotaoRedondo icon={MoreHorizontal} rotulo="Mais" ligado={mais} onPress={() => setMais((v) => !v)} />
            <BotaoRedondo icon={PhoneOff} rotulo="Encerrar" cor={VERMELHO} onPress={chamada.desligar} />
            <BotaoRedondo
              icon={ScreenShare}
              rotulo={compartilhandoTela ? 'Parar tela' : 'Compartilhar'}
              ligado={compartilhandoTela}
              onPress={compartilharTela}
            />
          </View>
        </View>
      )}

      {/* «Mais» aparece por cima, sem empurrar a foto: toque fora para fechar. */}
      {mais && emCurso ? (
        <>
          {/* Fundo para fechar: cobre só até os botões, para o Encerrar funcionar no primeiro toque. */}
          <TouchableOpacity
            style={[styles.fundoDoMenu, { bottom: alturaPainel }]}
            activeOpacity={1}
            onPress={fecharMenu}
            accessibilityLabel="Fechar menu"
          />
          <View style={[styles.menuMais, { bottom: alturaPainel + 10 }]}>
            <View style={styles.emojis}>
              {EMOJIS.map((emoji) => (
                <TouchableOpacity
                  key={emoji}
                  style={styles.emoji}
                  onPress={() => {
                    chamada.enviarReacao(emoji);
                    fecharMenu();
                  }}
                  accessibilityLabel={`Reagir com ${emoji}`}
                >
                  <Text style={styles.emojiTexto}>{emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.divisor} />
            <ItemDoMenu
              icon={Hand}
              texto={minhaMao ? 'Baixar a mão' : 'Levantar a mão'}
              onPress={() => {
                chamada.alternarMao();
                fecharMenu();
              }}
            />
            <ItemDoMenu
              icon={Users}
              texto="Pessoas na chamada"
              onPress={() => {
                fecharMenu();
                setPainel('pessoas');
              }}
            />
            {pilula ? <ItemDoMenu icon={ScreenShare} texto={textoDaTela} onPress={compartilharTela} /> : null}
            {temLocal && !pilula ? (
              <ItemDoMenu
                icon={SwitchCamera}
                texto="Virar câmera"
                onPress={() => {
                  fecharMenu();
                  chamada.virarCamera();
                }}
              />
            ) : null}
          </View>
        </>
      ) : null}

      {painel === 'pessoas' && emCurso ? (
        <PainelPessoas
          dono={controlesDoDono}
          pessoas={[
            { id: user?.id ?? 'eu', nome: user?.name?.trim() || 'Você', foto: user?.profilePhotoUrl, mudo, mao: minhaMao, eu: true },
            ...lista.map(([id, p]) => ({ id, nome: p.nome, foto: p.foto, mudo: p.mudo, mao: p.mao })),
          ]}
          onAdicionar={fase === 'emCurso' ? () => setPainel('adicionar') : undefined}
          onFechar={() => setPainel(null)}
        />
      ) : null}
      {painel === 'adicionar' && emCurso ? (
        <PainelAdicionar
          naChamada={[user?.id ?? '', ...lista.map(([id]) => id)]}
          onFechar={() => setPainel(null)}
          onConvidar={(ids) => {
            chamada.convidar(ids);
            setPainel(null);
            setAviso(ids.length === 1 ? 'Convite enviado' : `${ids.length} convites enviados`);
          }}
        />
      ) : null}
    </View>
  );

  // No iOS a camada por cima da janela aparece mesmo com outro modal aberto. São duas: a de baixo só com
  // o fundo e o vídeo, e a de cima com os botões (a segunda montada fica por cima da primeira).
  if (Platform.OS === 'ios') {
    return (
      <>
        <FullWindowOverlay>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: FUNDO }]} pointerEvents="none">
            {videoGrande}
          </View>
        </FullWindowOverlay>
        <FullWindowOverlay>
          <View style={StyleSheet.absoluteFill}>{conteudo}</View>
        </FullWindowOverlay>
      </>
    );
  }
  const tela = (
    <View style={styles.tela}>
      {/* Android: a vista do vídeo é uma superfície nativa; embrulhada com zIndex negativo ela ficava preta.
          Aqui ela entra direto, como a miniatura (que aparece), antes dos botões. */}
      {videoGrande ? (
        Platform.OS === 'android' ? (
          videoGrande
        ) : (
          <View style={[StyleSheet.absoluteFill, { zIndex: -1 }]} pointerEvents="none">
            {videoGrande}
          </View>
        )
      ) : null}
      {emPip ? null : conteudo}
    </View>
  );
  // Android em janelinha (PiP): o sistema encolhe só a janela do app; o Modal é outra janela e ficava de fora
  // (aparecia o app inteiro, ou nada, na janelinha). Então ali o vídeo vai direto na janela do app.
  if (Platform.OS === 'android' && emPip) {
    return <View style={[StyleSheet.absoluteFill, { zIndex: 9999, elevation: 99 }]}>{tela}</View>;
  }
  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      // Tocando, o voltar não faz nada (minimizar ali faria a ligação começar minimizada).
      onRequestClose={() => (fase === 'recebendo' ? undefined : chamada.minimizar(true))}
    >
      {tela}
    </Modal>
  );
}

const sombra = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 6 } as const;

const styles = StyleSheet.create({
  faixa: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '90%',
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#1a73e8',
    zIndex: 5,
  },
  faixaTexto: { color: '#ffffff', fontSize: 13.5, fontWeight: '700', flexShrink: 1 },
  tela: { flex: 1, backgroundColor: FUNDO },
  conteudo: { flex: 1 },
  topo: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16, gap: 10 },
  vaga: { width: 52 },
  titulos: { flex: 1, alignItems: 'center', gap: 2, paddingTop: 6 },
  nome: { color: '#ffffff', fontSize: 22, fontWeight: '700', ...sombra },
  estado: { color: 'rgba(255,255,255,0.75)', fontSize: 15, textAlign: 'center', fontVariant: ['tabular-nums'], ...sombra },
  colunaTopo: { gap: 12 },
  botaoTopo: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  meio: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  miniatura: {
    position: 'absolute',
    width: MINI_L,
    height: MINI_A,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#000000',
    zIndex: 5,
    elevation: 5,
  },
  miniaturaSemVideo: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1c1c1e' },
  painel: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    paddingVertical: 20,
    paddingHorizontal: 8,
    gap: 18,
    borderRadius: 32,
    backgroundColor: PAINEL,
  },
  pilula: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
    marginHorizontal: 16,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 10,
    borderRadius: 40,
    backgroundColor: 'rgba(38,38,42,0.82)',
  },
  botaoPilula: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  fileira: { flexDirection: 'row', justifyContent: 'space-around' },
  botaoCaixa: { width: 96, alignItems: 'center', gap: 8 },
  botao: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  botaoTexto: { color: '#ffffff', fontSize: 13.5, fontWeight: '500' },
  atender: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 40 },
  grade: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', padding: 6 },
  quadro: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1e1f20',
  },
  quadroNome: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  quadroTexto: { flexShrink: 1, color: '#ffffff', fontSize: 12.5, fontWeight: '600' },
  quadroMao: { position: 'absolute', top: 6, right: 6, padding: 5, borderRadius: 6, backgroundColor: '#fcd34d' },
  aviso: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '80%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#fcd34d',
  },
  avisoTexto: { flexShrink: 1, color: '#422006', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  reacoes: { position: 'absolute', left: 0, width: 160 },
  subindo: { position: 'absolute', bottom: 0, alignItems: 'center', maxWidth: 90 },
  subindoEmoji: { fontSize: 34 },
  subindoNome: { color: '#ffffff', fontSize: 11, fontWeight: '600', ...sombra },
  fundoDoMenu: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 8, elevation: 8 },
  menuMais: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingVertical: 6,
    borderRadius: 22,
    backgroundColor: '#26282d',
    overflow: 'hidden',
    zIndex: 10,
    elevation: 10,
  },
  emojis: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 8, paddingVertical: 4 },
  emoji: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  emojiTexto: { fontSize: 28 },
  divisor: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 4 },
  itemMenu: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, height: 48 },
  itemMenuTexto: { color: '#ffffff', fontSize: 15.5 },
  minimizada: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '78%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingLeft: 7,
    paddingRight: 7,
    borderRadius: 24,
    zIndex: 1000,
    elevation: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  minimizadaToque: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  minimizadaSelo: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: VERDE,
  },
  minimizadaTextos: { flexShrink: 1, minWidth: 70 },
  minimizadaNome: { fontSize: 14, fontWeight: '700' },
  minimizadaEstado: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  minimizadaDesligar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: VERMELHO,
  },
});
