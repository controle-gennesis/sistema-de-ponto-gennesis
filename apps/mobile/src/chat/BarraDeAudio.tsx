import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mic, Pause, Play, X } from 'lucide-react-native';
import { navigationRef } from '../navigation/navigationRef';
import { useTheme } from '../context/ThemeContext';
import { GlassBlur } from '../components/GlassBg';
import { ChatAvatar } from './ui';
import { alternarAudio, pararAudio, useTocando } from './tocador';

/**
 * Cápsula flutuante no topo enquanto um áudio do chat toca fora da conversa dele, no visual do app
 * (vidro/branco com borda fina, botão vermelho, sombra leve): pausar/continuar, de quem é (tocar abre a
 * conversa), quanto já tocou e fechar. As telas descem para dar lugar a ela.
 */

const ALTURA = 56;
/** Folga entre a cápsula e o topo seguro, e entre ela e o cabeçalho das telas. */
const FOLGA = 6;

type Rota = { nome?: string; chatId?: string };

function rotaAtual(): Rota {
  if (!navigationRef.isReady()) return {};
  const r = navigationRef.getCurrentRoute();
  return { nome: r?.name, chatId: (r?.params as { chatId?: string } | undefined)?.chatId };
}

function useRotaAtual() {
  const [rota, setRota] = useState<Rota>(rotaAtual);
  useEffect(() => {
    const atualizar = () => setRota(rotaAtual());
    atualizar();
    return navigationRef.addListener('state', atualizar);
  }, []);
  return rota;
}

export default function ComBarraDeAudio({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const audio = useTocando();
  const rota = useRotaAtual();

  const naPropriaConversa = rota.nome === 'ChatConversa' && rota.chatId === audio.origem?.chatId;
  const mostrar = Boolean(audio.id) && !naPropriaConversa;

  // Guarda o último áudio para a cápsula sair animada com o conteúdo ainda nela.
  const [ultimo, setUltimo] = useState(audio);
  useEffect(() => {
    if (audio.id) setUltimo(audio);
  }, [audio]);

  const entrada = useRef(new Animated.Value(0)).current;
  const [montada, setMontada] = useState(false);
  useEffect(() => {
    if (mostrar) setMontada(true);
    Animated.timing(entrada, {
      toValue: mostrar ? 1 : 0,
      duration: mostrar ? 260 : 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !mostrar) setMontada(false);
    });
  }, [mostrar, entrada]);

  const topo = Platform.OS === 'android' && insets.top === 0 ? StatusBar.currentHeight ?? 24 : insets.top;
  // As telas usam o topo seguro para o cabeçalho: somar a cápsula faz todas descerem juntas.
  const insetsDasTelas = useMemo(
    () => (mostrar ? { ...insets, top: topo + FOLGA + ALTURA } : insets),
    [mostrar, insets, topo],
  );

  const abrirConversa = () => {
    const chatId = ultimo.origem?.chatId;
    if (chatId && navigationRef.isReady()) navigationRef.navigate('ChatConversa', { chatId });
  };

  const trilho = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)';

  return (
    <View style={styles.raiz}>
      <SafeAreaInsetsContext.Provider value={insetsDasTelas}>{children}</SafeAreaInsetsContext.Provider>
      {montada ? (
        <Animated.View
          style={[
            styles.capsula,
            {
              top: topo + FOLGA,
              opacity: entrada,
              transform: [{ translateY: entrada.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
            },
          ]}
          pointerEvents={mostrar ? 'auto' : 'none'}
        >
          {/* O vidro fica só de fundo: não pode pegar o toque dos botões. */}
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <GlassBlur radius={ALTURA / 2} white glassOnIos />
          </View>

          <TouchableOpacity
            onPress={alternarAudio}
            style={[styles.play, { backgroundColor: colors.primary }]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={ultimo.tocando ? 'Pausar áudio' : 'Continuar áudio'}
          >
            {ultimo.tocando ? (
              <Pause size={18} color="#fff" fill="#fff" />
            ) : (
              <Play size={18} color="#fff" fill="#fff" style={styles.playIcone} />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.meio}
            onPress={abrirConversa}
            activeOpacity={0.7}
            accessibilityLabel="Abrir conversa do áudio"
          >
            <View>
              <ChatAvatar uri={ultimo.origem?.foto} size={34} />
              <View style={[styles.mic, { backgroundColor: isDark ? colors.card : '#fff' }]}>
                <Mic size={9} color={colors.primary} strokeWidth={2.6} />
              </View>
            </View>
            <View style={styles.textos}>
              <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                {ultimo.origem?.nome || 'Mensagem de voz'}
              </Text>
              <View style={[styles.trilho, { backgroundColor: trilho }]}>
                <View
                  style={[
                    styles.preenchido,
                    { backgroundColor: colors.primary, width: `${Math.round(ultimo.progresso * 100)}%` },
                  ]}
                />
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={pararAudio}
            style={styles.fechar}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Parar áudio"
          >
            <X size={20} color={colors.textSecondary} strokeWidth={2.2} />
          </TouchableOpacity>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  capsula: {
    position: 'absolute',
    left: 14,
    right: 14,
    height: ALTURA,
    borderRadius: ALTURA / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 6,
    gap: 10,
    zIndex: 100,
    // Mesma sombra leve dos botões do topo.
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  play: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // O triângulo do play parece fora do centro sem esse empurrão.
  playIcone: { marginLeft: 2 },
  meio: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mic: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textos: { flex: 1, minWidth: 0, gap: 6 },
  nome: { fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  trilho: { height: 3, borderRadius: 2, overflow: 'hidden' },
  preenchido: { height: 3, borderRadius: 2 },
  fechar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
