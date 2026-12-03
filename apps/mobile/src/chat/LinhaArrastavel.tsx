import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

export type AcaoDaLinha = { icon: LucideIcon; label: string; cor: string; onPress: () => void };

const LARGURA = 84;

/** Linha que desliza para a esquerda e mostra as ações, como na lista de conversas do iPhone. */
export default function LinhaArrastavel({
  aberta,
  onAbrir,
  onFechar,
  acoes,
  children,
}: {
  aberta: boolean;
  onAbrir: () => void;
  onFechar: () => void;
  acoes: AcaoDaLinha[];
  children: React.ReactNode;
}) {
  const total = LARGURA * acoes.length;
  const x = useRef(new Animated.Value(0)).current;
  // O PanResponder é criado uma vez só: lê daqui o estado atual.
  const atual = useRef({ aberta, total, onAbrir, onFechar });
  atual.current = { aberta, total, onAbrir, onFechar };

  const levar = (para: number) =>
    Animated.spring(x, { toValue: para, useNativeDriver: false, damping: 24, stiffness: 260, mass: 0.8 }).start();

  useEffect(() => {
    levar(aberta ? -total : 0);
  }, [aberta, total]);

  const gesto = useRef(
    PanResponder.create({
      // Só pega o dedo quando o movimento é claramente para o lado; para cima e baixo é a lista que rola.
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const base = atual.current.aberta ? -atual.current.total : 0;
        x.setValue(Math.max(-atual.current.total, Math.min(0, base + g.dx)));
      },
      onPanResponderRelease: (_, g) => {
        const base = atual.current.aberta ? -atual.current.total : 0;
        const abrir = base + g.dx < -atual.current.total / 3 && g.vx < 0.3;
        levar(abrir ? -atual.current.total : 0);
        if (abrir) atual.current.onAbrir();
        else atual.current.onFechar();
      },
      onPanResponderTerminate: () => levar(atual.current.aberta ? -atual.current.total : 0),
    }),
  ).current;

  const largura = x.interpolate({ inputRange: [-total, 0], outputRange: [total, 0], extrapolate: 'clamp' });

  return (
    <View style={styles.caixa} {...gesto.panHandlers}>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
      <Animated.View style={[styles.acoes, { width: largura }]}>
        {acoes.map(({ icon: Icone, label, cor, onPress }) => (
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
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  caixa: { overflow: 'hidden' },
  acoes: { position: 'absolute', top: 0, right: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' },
  acao: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
  texto: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
