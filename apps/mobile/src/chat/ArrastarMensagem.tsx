import React, { useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { Info, Reply, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

const DISPARO = 60;
const MAXIMO = 90;

/** Arrastar a mensagem: para a direita responde, para a esquerda abre os dados. Sem a ação, não se mexe. */
export default function ArrastarMensagem({
  onResponder,
  onDados,
  children,
}: {
  onResponder?: () => void;
  onDados?: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  // O PanResponder é criado uma vez só: lê daqui as ações atuais.
  const atual = useRef({ onResponder, onDados });
  atual.current = { onResponder, onDados };

  const voltar = () =>
    Animated.spring(x, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 260, mass: 0.7 }).start();
  const limitar = (dx: number) =>
    Math.max(atual.current.onDados ? -MAXIMO : 0, Math.min(atual.current.onResponder ? MAXIMO : 0, dx));

  const gesto = useRef(
    PanResponder.create({
      // Só pega o dedo quando o movimento é claramente para o lado; para cima e baixo a lista rola.
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8 && limitar(g.dx) !== 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(limitar(g.dx)),
      onPanResponderRelease: (_, g) => {
        voltar();
        if (g.dx >= DISPARO) atual.current.onResponder?.();
        else if (g.dx <= -DISPARO) atual.current.onDados?.();
      },
      onPanResponderTerminate: voltar,
    }),
  ).current;

  // O ícone aparece no lado que a mensagem vai deixando livre.
  const icone = (Icone: LucideIcon, sentido: 1 | -1) => {
    const faixa = sentido === 1 ? [10, DISPARO] : [-DISPARO, -10];
    const de = (a: number, b: number) =>
      x.interpolate({ inputRange: faixa, outputRange: sentido === 1 ? [a, b] : [b, a], extrapolate: 'clamp' });
    return (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.icone,
          sentido === 1 ? { left: 12 } : { right: 12 },
          { opacity: de(0, 1), transform: [{ scale: de(0.5, 1) }] },
        ]}
      >
        <View style={styles.circulo}>
          <Icone size={18} color={colors.text} strokeWidth={2.2} />
        </View>
      </Animated.View>
    );
  };

  return (
    <View {...gesto.panHandlers}>
      {onResponder ? icone(Reply, 1) : null}
      {onDados ? icone(Info, -1) : null}
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icone: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  circulo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.25)',
  },
});
