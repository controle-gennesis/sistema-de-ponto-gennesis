import React, { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

export type AcaoDaLinha = { icon: LucideIcon; label: string; cor: string; onPress: () => void };

const LARGURA = 84;

/**
 * Linha que desliza para os dois lados e mostra as ações, como na lista de conversas do WhatsApp:
 * para a direita aparecem as de `antes`, para a esquerda as de `depois`.
 */
export default function LinhaArrastavel({
  aberta,
  onAbrir,
  onFechar,
  antes,
  depois,
  children,
}: {
  aberta: boolean;
  onAbrir: () => void;
  onFechar: () => void;
  antes: AcaoDaLinha[];
  depois: AcaoDaLinha[];
  children: React.ReactNode;
}) {
  const esquerda = LARGURA * antes.length;
  const direita = LARGURA * depois.length;
  const x = useRef(new Animated.Value(0)).current;
  // Para que lado está aberta: 1 mostra `antes`, -1 mostra `depois`.
  const [lado, setLado] = useState<1 | -1>(-1);
  const posicao = aberta ? (lado === 1 ? esquerda : -direita) : 0;
  // O PanResponder é criado uma vez só: lê daqui o estado atual.
  const atual = useRef({ posicao, esquerda, direita, onAbrir, onFechar });
  atual.current = { posicao, esquerda, direita, onAbrir, onFechar };

  const levar = (para: number) =>
    Animated.spring(x, { toValue: para, useNativeDriver: false, damping: 24, stiffness: 260, mass: 0.8 }).start();

  useEffect(() => {
    levar(posicao);
  }, [posicao]);

  const gesto = useRef(
    PanResponder.create({
      // Só pega o dedo quando o movimento é claramente para o lado; para cima e baixo é a lista que rola.
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const { posicao, esquerda, direita } = atual.current;
        x.setValue(Math.max(-direita, Math.min(esquerda, posicao + g.dx)));
      },
      onPanResponderRelease: (_, g) => {
        const { posicao, esquerda, direita, onAbrir, onFechar } = atual.current;
        const fim = posicao + g.dx;
        // Um empurrão de volta fecha, mesmo que a linha ainda esteja longe do começo.
        const novo = fim > esquerda / 3 && g.vx > -0.3 ? 1 : fim < -direita / 3 && g.vx < 0.3 ? -1 : 0;
        levar(novo === 1 ? esquerda : novo === -1 ? -direita : 0);
        if (novo === 0) return onFechar();
        setLado(novo);
        onAbrir();
      },
      onPanResponderTerminate: () => levar(atual.current.posicao),
    }),
  ).current;

  const botoes = (acoes: AcaoDaLinha[]) =>
    acoes.map(({ icon: Icone, label, cor, onPress }) => (
      <TouchableOpacity
        key={label}
        style={[styles.acao, { backgroundColor: cor }]}
        activeOpacity={0.8}
        onPress={() => {
          onFechar();
          onPress();
        }}
      >
        <Icone size={22} color="#fff" strokeWidth={2.2} />
        <Text style={styles.texto} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>
    ));

  return (
    <View style={styles.caixa} {...gesto.panHandlers}>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
      <Animated.View
        style={[
          styles.acoes,
          styles.naEsquerda,
          { width: x.interpolate({ inputRange: [0, esquerda], outputRange: [0, esquerda], extrapolate: 'clamp' }) },
        ]}
      >
        {botoes(antes)}
      </Animated.View>
      <Animated.View
        style={[
          styles.acoes,
          styles.naDireita,
          { width: x.interpolate({ inputRange: [-direita, 0], outputRange: [direita, 0], extrapolate: 'clamp' }) },
        ]}
      >
        {botoes(depois)}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  caixa: { overflow: 'hidden' },
  acoes: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' },
  naEsquerda: { left: 0 },
  naDireita: { right: 0 },
  acao: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
  texto: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
