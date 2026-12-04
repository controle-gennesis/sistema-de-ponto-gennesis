import React, { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import {
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  type LucideIcon,
} from 'lucide-react-native';
import { navigationRef } from '../navigation/navigationRef';
import { ChatAvatar } from '../chat/ui';
import { webrtc } from './webrtc';
import { useLigacoes } from './CallProvider';

const FUNDO = '#0b141a';
const VERMELHO = '#ef4444';
const VERDE = '#22c55e';

const relogio = (segundos: number) => {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = String(segundos % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

function Redondo({
  icon: Icone,
  rotulo,
  onPress,
  ligado,
  cor,
  legenda,
  pequeno,
}: {
  icon: LucideIcon;
  rotulo: string;
  onPress: () => void;
  /** Botão aceso: fundo branco com ícone escuro. */
  ligado?: boolean;
  cor?: string;
  legenda?: boolean;
  pequeno?: boolean;
}) {
  const lado = pequeno ? 44 : 58;
  return (
    <View style={styles.redondoCaixa}>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityLabel={rotulo}
        accessibilityState={{ selected: ligado }}
        style={[
          styles.redondo,
          { width: lado, height: lado, borderRadius: lado / 2 },
          { backgroundColor: cor ?? (ligado ? '#ffffff' : 'rgba(255,255,255,0.14)') },
        ]}
      >
        <Icone size={pequeno ? 21 : 26} color={ligado && !cor ? FUNDO : '#ffffff'} strokeWidth={2.1} />
      </TouchableOpacity>
      {legenda ? <Text style={styles.legenda}>{rotulo}</Text> : null}
    </View>
  );
}

/** Tela da ligação: por cima de tudo, no padrão do WhatsApp. */
export default function TelaDeLigacao() {
  const chamada = useLigacoes();
  const { ligacao, local, remoto, mudo, semCamera, cameraFrontal, altoFalante, minimizada } = chamada;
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
  }, [ligacao?.callId]);

  if (!ligacao) return null;

  const { fase, video, nome, foto } = ligacao;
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
  const emVideo = video && fase !== 'encerrada' && fase !== 'recebendo';
  const temRemoto = emVideo && !!remoto && remoto.getVideoTracks().length > 0;
  const temLocal = emVideo && !!local && !semCamera;
  // Enquanto o outro não aparece, a própria câmera ocupa a tela; depois ela vira a miniatura.
  const grande = temRemoto ? (trocado && temLocal ? local : remoto) : temLocal ? local : null;
  const pequeno = temRemoto && temLocal ? (trocado ? remoto : local) : null;
  const controles = !limpa || !emVideo;
  const semBotoesNoTopo = fase === 'recebendo' || fase === 'encerrada';

  const abrirConversa = () => {
    chamada.minimizar(true);
    if (navigationRef.isReady()) navigationRef.navigate('ChatConversa', { chatId: ligacao.chatId });
  };

  const tela = (
    <View style={styles.tela}>
      {RTCView && grande ? (
        <RTCView
          streamURL={grande.toURL()}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
          mirror={grande === local && cameraFrontal}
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
          <Redondo pequeno icon={Minimize2} rotulo="Minimizar" onPress={() => chamada.minimizar(true)} />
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
          <Redondo pequeno icon={MessageCircle} rotulo="Abrir conversa" onPress={abrirConversa} />
        )}
      </View>

      {controles && temLocal ? (
        <View style={[styles.lateral, { top: insets.top + 74 }]}>
          <Redondo pequeno icon={SwitchCamera} rotulo="Virar câmera" onPress={chamada.virarCamera} />
        </View>
      ) : null}

      <View style={styles.meio} pointerEvents="none">
        {grande ? null : <ChatAvatar uri={foto} size={188} />}
      </View>

      {RTCView && pequeno ? (
        <TouchableOpacity
          style={[styles.miniatura, { bottom: insets.bottom + (controles ? 108 : 18) }]}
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
        <View style={[styles.atender, { paddingBottom: insets.bottom + 34 }]}>
          <Redondo legenda icon={PhoneOff} rotulo="Recusar" cor={VERMELHO} onPress={chamada.desligar} />
          <Redondo legenda icon={video ? Video : Phone} rotulo="Atender" cor={VERDE} onPress={chamada.atender} />
        </View>
      ) : fase === 'encerrada' || !controles ? (
        <View style={{ height: insets.bottom }} />
      ) : video ? (
        <View style={[styles.pilula, { marginBottom: insets.bottom + 14 }]}>
          <Redondo icon={Volume2} rotulo="Alto-falante" ligado={altoFalante} onPress={chamada.alternarAltoFalante} />
          <Redondo
            icon={semCamera ? VideoOff : Video}
            rotulo="Câmera"
            ligado={!semCamera}
            onPress={chamada.alternarCamera}
          />
          <Redondo icon={mudo ? MicOff : Mic} rotulo="Silenciar" ligado={mudo} onPress={chamada.alternarMudo} />
          <Redondo icon={PhoneOff} rotulo="Encerrar" cor={VERMELHO} onPress={chamada.desligar} />
        </View>
      ) : (
        <View style={[styles.painel, { paddingBottom: insets.bottom + 22 }]}>
          <Redondo
            legenda
            icon={Volume2}
            rotulo="Alto-falante"
            ligado={altoFalante}
            onPress={chamada.alternarAltoFalante}
          />
          <Redondo legenda icon={mudo ? MicOff : Mic} rotulo="Silenciar" ligado={mudo} onPress={chamada.alternarMudo} />
          <Redondo legenda icon={PhoneOff} rotulo="Encerrar" cor={VERMELHO} onPress={chamada.desligar} />
        </View>
      )}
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
  vaga: { width: 44 },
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
  redondoCaixa: { alignItems: 'center', gap: 8 },
  redondo: { alignItems: 'center', justifyContent: 'center' },
  legenda: { color: '#ffffff', fontSize: 12.5 },
  atender: { flexDirection: 'row', justifyContent: 'space-around' },
  pilula: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 16,
    padding: 10,
    borderRadius: 40,
    backgroundColor: 'rgba(32,44,51,0.82)',
  },
  painel: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 22,
    paddingHorizontal: 12,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: '#1c272d',
  },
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
