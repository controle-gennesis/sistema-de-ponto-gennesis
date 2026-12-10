import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import {
  Hand,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MoreVertical,
  Phone,
  PhoneOff,
  SmilePlus,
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
import { webrtc } from './webrtc';
import { useLigacoes, type Pessoa, type Reacao } from './CallProvider';
import { PainelAdicionar, PainelPessoas } from './PaineisDaLigacao';
import { useAuth } from '../context/AuthContext';

const FUNDO = '#0b141a';
const VERMELHO = '#dc2626';
const VERDE = '#16a34a';
const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🎉'];

/** A câmera ou a tela da pessoa estão chegando? */
const mostraVideo = (p?: Pessoa) => !!p?.stream && p.stream.getVideoTracks().length > 0 && (p.tela || !p.semCamera);

const relogio = (segundos: number) => {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = String(segundos % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** Botão quadrado de cantos arredondados, o mesmo da barra do site. */
function Quadrado({
  icon: Icone,
  rotulo,
  onPress,
  ligado,
  cor,
}: {
  icon: LucideIcon;
  rotulo: string;
  onPress: () => void;
  /** Botão aceso: azul claro com ícone azul escuro. */
  ligado?: boolean;
  cor?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityLabel={rotulo}
      accessibilityState={{ selected: ligado }}
      style={[styles.quadrado, { backgroundColor: cor ?? (ligado ? '#a8c7fa' : '#333537') }]}
    >
      <Icone size={22} color={ligado && !cor ? '#062e6f' : '#ffffff'} strokeWidth={2.1} />
    </TouchableOpacity>
  );
}

/** Linha do menu «Mais opções», igual ao do site. */
function ItemDoMenu({ icon: Icone, texto, onPress }: { icon: LucideIcon; texto: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.itemMenu} onPress={onPress} activeOpacity={0.7}>
      <Icone size={18} color="#ffffff" />
      <Text style={styles.itemMenuTexto}>{texto}</Text>
    </TouchableOpacity>
  );
}

/** Chave de microfone e câmera: o ícone desliza para a direita ligado e para a esquerda desligado. */
function Chave({
  ligada,
  icon: Icone,
  rotulo,
  onPress,
}: {
  ligada: boolean;
  icon: LucideIcon;
  rotulo: string;
  onPress: () => void;
}) {
  const posicao = useRef(new Animated.Value(ligada ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(posicao, { toValue: ligada ? 1 : 0, duration: 200, useNativeDriver: true }).start();
  }, [ligada, posicao]);

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="switch"
      accessibilityLabel={rotulo}
      accessibilityState={{ checked: ligada }}
      style={[styles.chave, { backgroundColor: ligada ? '#04704f' : '#6e1717' }]}
    >
      <Animated.View
        style={[
          styles.pino,
          {
            backgroundColor: ligada ? '#d1fae5' : '#fee2e2',
            transform: [{ translateX: posicao.interpolate({ inputRange: [0, 1], outputRange: [0, 36] }) }],
          },
        ]}
      >
        <Icone size={21} color={ligada ? '#047857' : '#b91c1c'} strokeWidth={2.1} />
      </Animated.View>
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

/** Tela da ligação: por cima de tudo, no padrão do WhatsApp. */
export default function TelaDeLigacao() {
  const chamada = useLigacoes();
  const { ligacao, local, pessoas, reacoes, minhaMao, mudo, semCamera, cameraFrontal, altoFalante, minimizada } = chamada;
  const [reagindo, setReagindo] = useState(false);
  /** Menu «Mais» e os painéis laterais do site (Pessoas e Adicionar pessoas). */
  const [mais, setMais] = useState(false);
  const [painel, setPainel] = useState<'pessoas' | 'adicionar' | null>(null);
  const [convite, setConvite] = useState<string | null>(null);
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [segundos, setSegundos] = useState(0);
  /** Controles escondidos com um toque no vídeo. */
  const [limpa, setLimpa] = useState(false);
  const [trocado, setTrocado] = useState(false);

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
    setLimpa(false);
    setTrocado(false);
    setReagindo(false);
    setMais(false);
    setPainel(null);
  }, [ligacao?.callId]);

  useEffect(() => {
    if (!convite) return;
    const t = setTimeout(() => setConvite(null), 2500);
    return () => clearTimeout(t);
  }, [convite]);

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

  if (minimizada && fase !== 'recebendo') {
    return (
      <TouchableOpacity
        style={[styles.minimizada, { top: insets.top + 2 }]}
        activeOpacity={0.85}
        onPress={() => chamada.minimizar(false)}
        accessibilityLabel="Voltar para a ligação"
      >
        <Phone size={15} color="#ffffff" fill="#ffffff" />
        <Text style={styles.minimizadaTexto} numberOfLines={1}>
          {nome} · {estado}
        </Text>
      </TouchableOpacity>
    );
  }

  const RTCView = webrtc?.RTCView;
  const emCurso = fase !== 'encerrada' && fase !== 'recebendo';
  const outro = grupo ? undefined : pessoas[ligacao.peerId];
  const remoto = outro?.stream ?? null;
  const temRemoto = emCurso && !grupo && mostraVideo(outro);
  // A câmera pode ter vindo ligada (vídeo) ou ter sido ligada no meio de uma ligação de voz.
  const cameraAberta = !!local && local.getVideoTracks().length > 0;
  const temLocal = emCurso && cameraAberta && !semCamera;
  // Numa ligação de voz a tela vira de vídeo quando alguém liga a câmera ou apresenta.
  const emVideo = emCurso && !grupo && (video || temRemoto || temLocal);
  const lista = Object.entries(pessoas);
  const quadros = lista.length + 1;
  const colunas = quadros <= 2 ? 1 : 2;
  const linhas = Math.ceil(quadros / colunas);
  const maos = lista.filter(([, p]) => p.mao).map(([, p]) => p.nome);
  // Enquanto o outro não aparece, a própria câmera ocupa a tela; depois ela vira a miniatura.
  const grande = temRemoto ? (trocado && temLocal ? local : remoto) : temLocal ? local : null;
  const pequeno = temRemoto && temLocal ? (trocado ? remoto : local) : null;
  const controles = !limpa || !emVideo;
  const semBotoesNoTopo = fase === 'recebendo' || fase === 'encerrada';

  const abrirConversa = () => {
    chamada.minimizar(true);
    if (navigationRef.isReady()) navigationRef.navigate('ChatConversa', { chatId: ligacao.sideChatId ?? ligacao.chatId });
  };

  const tela = (
    <View style={styles.tela}>
      {RTCView && grande ? (
        <RTCView
          streamURL={grande.toURL()}
          key={`${grande.toURL()}-${outro?.faixas ?? 0}`}
          style={StyleSheet.absoluteFill}
          mirror={grande === local && cameraFrontal}
          objectFit={grande === remoto && outro?.tela ? 'contain' : 'cover'}
          zOrder={0}
        />
      ) : null}
      {emVideo ? (
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setLimpa((v) => !v)} />
      ) : null}

      <View style={[styles.topo, { paddingTop: insets.top + 8, opacity: controles ? 1 : 0 }]} pointerEvents={controles ? 'box-none' : 'none'}>
        {semBotoesNoTopo ? (
          <View style={styles.vaga} />
        ) : (
          <Quadrado icon={Minimize2} rotulo="Minimizar" onPress={() => chamada.minimizar(true)} />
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
          <Quadrado icon={MessageCircle} rotulo="Abrir conversa" onPress={abrirConversa} />
        )}
      </View>

      {controles && temLocal ? (
        <View style={[styles.lateral, { top: insets.top + 74 }]}>
          <Quadrado icon={SwitchCamera} rotulo="Virar câmera" onPress={chamada.virarCamera} />
        </View>
      ) : null}

      {grupo && emCurso ? (
        <View style={styles.grade}>
          <Quadro
            nome="Você"
            video={cameraAberta && local && !semCamera ? local.toURL() : null}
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
        <View style={[styles.aviso, { top: insets.top + 74 }]} pointerEvents="none">
          <Hand size={15} color="#422006" />
          <Text style={styles.avisoTexto} numberOfLines={1}>
            {maos.length ? `${maos[0]} levantou a mão` : 'Você levantou a mão'}
          </Text>
        </View>
      ) : null}

      <View style={[styles.reacoes, { bottom: insets.bottom + 90 }]} pointerEvents="none">
        {reacoes.map((r) => (
          <Subindo key={r.id} reacao={r} nome={r.de === 'eu' ? 'Você' : (pessoas[r.de]?.nome ?? '')} />
        ))}
      </View>

      {reagindo && emCurso && controles ? (
        <View style={styles.bandeja}>
          {EMOJIS.map((emoji) => (
            <TouchableOpacity
              key={emoji}
              style={styles.emoji}
              onPress={() => chamada.enviarReacao(emoji)}
              accessibilityLabel={`Reagir com ${emoji}`}
            >
              <Text style={styles.emojiTexto}>{emoji}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {mais && emCurso && controles ? (
        <View style={styles.menuMais}>
          <ItemDoMenu
            icon={Minimize2}
            texto="Minimizar chamada"
            onPress={() => {
              setMais(false);
              chamada.minimizar(true);
            }}
          />
          <ItemDoMenu
            icon={MessageCircle}
            texto="Conversa"
            onPress={() => {
              setMais(false);
              abrirConversa();
            }}
          />
          <ItemDoMenu
            icon={Users}
            texto="Pessoas"
            onPress={() => {
              setMais(false);
              setPainel('pessoas');
            }}
          />
          {temLocal ? (
            <ItemDoMenu
              icon={SwitchCamera}
              texto="Virar câmera"
              onPress={() => {
                setMais(false);
                chamada.virarCamera();
              }}
            />
          ) : null}
        </View>
      ) : null}

      {convite ? (
        <View style={[styles.aviso, { top: insets.top + 74 }]} pointerEvents="none">
          <UserPlus size={15} color="#422006" />
          <Text style={styles.avisoTexto} numberOfLines={1}>
            {convite}
          </Text>
        </View>
      ) : null}

      {RTCView && pequeno ? (
        <TouchableOpacity
          style={[styles.miniatura, { bottom: insets.bottom + (controles ? 100 : 18) }]}
          activeOpacity={0.9}
          onPress={() => setTrocado((v) => !v)}
          accessibilityLabel="Trocar os vídeos"
        >
          <View style={styles.miniaturaVideo} pointerEvents="none">
            <RTCView
              streamURL={pequeno.toURL()}
              style={styles.miniaturaVideo}
              objectFit="cover"
              mirror={pequeno === local && cameraFrontal}
              zOrder={1}
            />
          </View>
        </TouchableOpacity>
      ) : null}

      {fase === 'recebendo' ? (
        <View style={[styles.atender, { paddingBottom: insets.bottom + 28 }]}>
          <TouchableOpacity style={[styles.responder, { backgroundColor: VERMELHO }]} onPress={chamada.desligar}>
            <Text style={styles.responderTexto}>Recusar</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.responder, { backgroundColor: VERDE }]} onPress={chamada.atender}>
            <Text style={styles.responderTexto}>Atender</Text>
          </TouchableOpacity>
        </View>
      ) : fase === 'encerrada' && ligacao.recusada ? (
        <View style={[styles.atender, { paddingBottom: insets.bottom + 28 }]}>
          <TouchableOpacity style={[styles.responder, { backgroundColor: '#333537' }]} onPress={chamada.desligar}>
            <Text style={styles.responderTexto}>Fechar</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.responder, { backgroundColor: VERDE }]} onPress={chamada.ligarDeNovo}>
            <Text style={styles.responderTexto}>Ligar de novo</Text>
          </TouchableOpacity>
        </View>
      ) : fase === 'encerrada' || !controles ? (
        <View style={{ height: insets.bottom }} />
      ) : (
        <View style={[styles.barra, { marginBottom: insets.bottom + 18 }]}>
          {/* Mesmos botões da barra do site (+ alto-falante, que só existe no celular). */}
          <Quadrado icon={Volume2} rotulo="Alto-falante" ligado={altoFalante} onPress={chamada.alternarAltoFalante} />
          <Chave ligada={!mudo} icon={mudo ? MicOff : Mic} rotulo="Microfone" onPress={chamada.alternarMudo} />
          <Chave
            ligada={cameraAberta && !semCamera}
            icon={cameraAberta && !semCamera ? Video : VideoOff}
            rotulo="Câmera"
            onPress={chamada.alternarCamera}
          />
          <Quadrado
            icon={SmilePlus}
            rotulo="Enviar reação"
            ligado={reagindo}
            onPress={() => {
              setMais(false);
              setReagindo((v) => !v);
            }}
          />
          <Quadrado icon={Hand} rotulo={minhaMao ? 'Baixar a mão' : 'Levantar a mão'} ligado={minhaMao} onPress={chamada.alternarMao} />
          <Quadrado
            icon={MoreVertical}
            rotulo="Mais opções"
            ligado={mais}
            onPress={() => {
              setReagindo(false);
              setMais((v) => !v);
            }}
          />
          <Quadrado icon={PhoneOff} rotulo="Encerrar" cor={VERMELHO} onPress={chamada.desligar} />
        </View>
      )}

      {painel === 'pessoas' && emCurso ? (
        <PainelPessoas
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
          onFechar={() => setPainel('pessoas')}
          onConvidar={(ids) => {
            chamada.convidar(ids);
            setPainel(null);
            setConvite(ids.length === 1 ? 'Convite enviado' : `${ids.length} convites enviados`);
          }}
        />
      ) : null}
    </View>
  );

  // No iOS a camada por cima da janela aparece mesmo com outro modal aberto.
  if (Platform.OS === 'ios') {
    return (
      <FullWindowOverlay>
        <View style={StyleSheet.absoluteFill}>{tela}</View>
      </FullWindowOverlay>
    );
  }
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => chamada.minimizar(true)}>
      {tela}
    </Modal>
  );
}

const sombra = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 6 } as const;

const styles = StyleSheet.create({
  tela: { flex: 1, backgroundColor: FUNDO },
  topo: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 14, gap: 10 },
  vaga: { width: 48 },
  titulos: { flex: 1, alignItems: 'center', gap: 2, paddingTop: 2 },
  nome: { color: '#ffffff', fontSize: 20, fontWeight: '700', ...sombra },
  estado: { color: 'rgba(255,255,255,0.82)', fontSize: 14.5, textAlign: 'center', fontVariant: ['tabular-nums'], ...sombra },
  lateral: { position: 'absolute', right: 14, zIndex: 2 },
  meio: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  miniatura: {
    position: 'absolute',
    right: 14,
    width: 108,
    height: 162,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  miniaturaVideo: { width: '100%', height: '100%' },
  quadrado: { width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  chave: { width: 84, height: 48, borderRadius: 8, padding: 4 },
  pino: { width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  atender: { flexDirection: 'row', gap: 12, paddingHorizontal: 24 },
  responder: { flex: 1, height: 52, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  responderTexto: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  barra: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    maxWidth: 316,
    alignSelf: 'center',
    gap: 8,
    padding: 6,
    borderRadius: 12,
    backgroundColor: '#1e1f20',
  },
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
    maxWidth: '75%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#fcd34d',
  },
  avisoTexto: { flexShrink: 1, color: '#422006', fontSize: 13, fontWeight: '700' },
  reacoes: { position: 'absolute', left: 0, width: 160 },
  subindo: { position: 'absolute', bottom: 0, alignItems: 'center', maxWidth: 90 },
  subindoEmoji: { fontSize: 34 },
  subindoNome: { color: '#ffffff', fontSize: 11, fontWeight: '600', ...sombra },
  bandeja: {
    flexDirection: 'row',
    alignSelf: 'center',
    marginBottom: 8,
    padding: 4,
    borderRadius: 12,
    backgroundColor: '#1e1f20',
  },
  emoji: { width: 46, height: 46, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  emojiTexto: { fontSize: 26 },
  menuMais: {
    alignSelf: 'center',
    width: 240,
    marginBottom: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#2b2d2f',
    overflow: 'hidden',
  },
  itemMenu: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 44 },
  itemMenuTexto: { color: '#ffffff', fontSize: 15 },
  minimizada: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '80%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#16a34a',
    zIndex: 1000,
    elevation: 12,
  },
  minimizadaTexto: { flexShrink: 1, color: '#ffffff', fontSize: 13, fontWeight: '700' },
});
