import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { Phone, Video } from 'lucide-react-native';
import { showAppToast } from '../components/AppToast';
import { chatApi } from '../chat/api';
import { ChatAvatar } from '../chat/ui';
import { useLigacoes } from './CallProvider';

const VERDE = '#16a34a';
const FOTOS = 3;

export type Participante = { id: string; name?: string | null; profilePhotoUrl?: string | null };

type Props = {
  chatId: string;
  nomeDoGrupo: string;
  /** Membros do grupo, para mostrar quem já está na chamada. */
  pessoas: Participante[];
  meuId: string;
  corDoTexto: string;
  corDoApoio: string;
  corDaLinha: string;
  escuro: boolean;
};

/** «Ana», «Ana e Bruno», «Ana, Bruno e mais 2». */
function quemEsta(nomes: string[]) {
  const [a, b, ...resto] = nomes;
  if (!a) return 'Toque em Entrar para participar';
  if (!b) return `${a} está na chamada`;
  if (!resto.length) return `${a} e ${b} estão na chamada`;
  return `${a}, ${b} e mais ${resto.length} na chamada`;
}

/** Bolinha que pulsa: é o que diz que a chamada está acontecendo agora. */
function Pulsando() {
  const onda = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animacao = Animated.loop(
      Animated.timing(onda, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    animacao.start();
    return () => animacao.stop();
  }, [onda]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.onda,
        {
          opacity: onda.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
          transform: [{ scale: onda.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] }) }],
        },
      ]}
    />
  );
}

/** Faixa no topo da conversa do grupo enquanto há uma chamada: quem está nela e o botão de entrar. */
export default function FaixaDaChamada(p: Props) {
  const focada = useIsFocused();
  const { ligacao, ligar, minimizar } = useLigacoes();
  const emLigacao = Boolean(ligacao && ligacao.fase !== 'encerrada');
  const { data, refetch } = useQuery({
    queryKey: ['chat', 'chamada-ativa', p.chatId],
    queryFn: () => chatApi.chamadaAtiva(p.chatId),
    refetchInterval: focada ? 4_000 : false,
    // Chamada é coisa de agora: nada de mostrar uma resposta guardada de antes.
    gcTime: 0,
  });

  // Saí ou entrei numa ligação (ou voltei para a conversa): confere na hora, sem esperar os 4 s.
  useEffect(() => {
    if (focada) void refetch();
  }, [focada, ligacao?.callId, ligacao?.fase, refetch]);

  // Já estou nela neste aparelho: a tela da ligação (ou a pílula) é quem mostra.
  if (!data?.active || !data.callId || (emLigacao && ligacao?.callId === data.callId)) return null;

  const ids = data.joinedUserIds ?? [];
  const presentes = ids.map((id) => p.pessoas.find((x) => x.id === id) ?? { id });
  const nomes = presentes
    .filter((x) => x.id !== p.meuId)
    .map((x) => x.name?.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean);
  const emOutroAparelho = ids.includes(p.meuId);
  const Icone = data.video ? Video : Phone;

  const entrar = () => {
    if (emLigacao) {
      showAppToast({ type: 'info', text1: 'Encerre a ligação atual para entrar nesta' });
      minimizar(false);
      return;
    }
    ligar({ chatId: p.chatId, nome: p.nomeDoGrupo, video: Boolean(data.video), grupo: true, soEntrar: true });
  };

  return (
    <View
      style={[
        styles.faixa,
        { borderTopColor: p.corDaLinha, backgroundColor: p.escuro ? 'rgba(34,197,94,0.14)' : 'rgba(22,163,74,0.09)' },
      ]}
    >
      <View style={styles.icone}>
        <Pulsando />
        <View style={styles.iconeCheio}>
          <Icone size={17} color="#ffffff" strokeWidth={2.2} fill={data.video ? 'transparent' : '#ffffff'} />
        </View>
      </View>
      <View style={styles.textos}>
        <Text style={[styles.titulo, { color: p.corDoTexto }]} numberOfLines={1}>
          {data.video ? 'Chamada de vídeo em andamento' : 'Ligação em andamento'}
        </Text>
        <View style={styles.quem}>
          {presentes.length ? (
            <View style={styles.fotos}>
              {presentes.slice(0, FOTOS).map((x, i) => (
                <View
                  key={x.id}
                  style={[styles.foto, i > 0 && styles.fotoSobreposta, { borderColor: p.escuro ? '#14301f' : '#e8f5ec' }]}
                >
                  <ChatAvatar uri={x.profilePhotoUrl} size={18} />
                </View>
              ))}
            </View>
          ) : null}
          <Text style={[styles.apoio, { color: p.corDoApoio }]} numberOfLines={1}>
            {emOutroAparelho ? 'Você está nela em outro aparelho' : quemEsta(nomes)}
          </Text>
        </View>
      </View>
      {emOutroAparelho ? null : (
        <TouchableOpacity
          style={styles.entrar}
          onPress={entrar}
          activeOpacity={0.8}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Entrar na chamada"
        >
          <Text style={styles.entrarTexto}>Entrar</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  faixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  icone: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  onda: { position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: VERDE },
  iconeCheio: { width: 36, height: 36, borderRadius: 18, backgroundColor: VERDE, alignItems: 'center', justifyContent: 'center' },
  textos: { flex: 1, minWidth: 0, gap: 2 },
  titulo: { fontSize: 14.5, fontWeight: '700', letterSpacing: -0.2 },
  quem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fotos: { flexDirection: 'row' },
  foto: { borderWidth: 1.5, borderRadius: 11 },
  fotoSobreposta: { marginLeft: -7 },
  apoio: { flex: 1, fontSize: 12.5 },
  entrar: { height: 34, paddingHorizontal: 18, borderRadius: 17, backgroundColor: VERDE, justifyContent: 'center' },
  entrarTexto: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
