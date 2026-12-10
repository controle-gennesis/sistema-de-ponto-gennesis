import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, TouchableOpacity, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

export type AcaoDaLinha = { icon: LucideIcon; label: string; cor: string; onPress: () => void };

/** Botão quadrado de cantos arredondados, só com o ícone. */
const BOTAO = 48;
/** Espaço entre os botões e da borda da tela. */
const VAO = 10;
/** Quanto a linha anda por ação. */
const LARGURA = BOTAO + VAO;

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
  const esquerda = antes.length ? LARGURA * antes.length + VAO : 0;
  const direita = depois.length ? LARGURA * depois.length + VAO : 0;
  const x = useRef(new Animated.Value(0)).current;
  // Para que lado está aberta: 1 mostra `antes`, -1 mostra `depois`.
  const [lado, setLado] = useState<1 | -1>(-1);
  const posicao = aberta ? (lado === 1 ? esquerda : -direita) : 0;
  // O PanResponder é criado uma vez só: lê daqui o estado atual.
  const atual = useRef({ posicao, esquerda, direita, onAbrir, onFechar });
  atual.current = { posicao, esquerda, direita, onAbrir, onFechar };

  // Deslize suave, sem mola: chega e para.
  const levar = (para: number) =>
    Animated.timing(x, { toValue: para, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();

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

  /**
   * Entrada de cada botão, presa ao quanto a linha já andou: vai surgindo devagar (opacidade) e crescendo
   * um pouco no próprio lugar, sem quique nem giro. Ao fechar, o mesmo caminho ao contrário.
   */
  const entrada = (ladoDoBotao: 1 | -1, daBorda: number) => {
    const borda = VAO + daBorda * LARGURA; // lado do botão virado para a borda da tela
    const centro = borda + BOTAO / 2;
    const cheio = borda + BOTAO + VAO / 2; // espaço do botão já todo aberto
    // Na direita a linha anda para o negativo: as faixas e as saídas vêm espelhadas.
    const espelha = (faixa: number[]) => (ladoDoBotao === 1 ? faixa : faixa.map((v) => -v).reverse());
    const ordem = <T,>(saida: T[]) => (ladoDoBotao === 1 ? saida : [...saida].reverse());
    const pela = (faixa: number[], saida: number[]) =>
      x.interpolate({ inputRange: espelha(faixa), outputRange: ordem(saida), extrapolate: 'clamp' });
    return {
      botao: {
        opacity: pela([centro, cheio], [0, 1]),
        transform: [{ scale: pela([centro, cheio], [0.7, 1]) }],
      },
    };
  };

  const botoes = (acoes: AcaoDaLinha[], ladoDoBotao: 1 | -1) =>
    acoes.map(({ icon: Icone, label, cor, onPress }, i) => {
      // Na esquerda o primeiro está na borda; na direita, o último.
      const { botao } = entrada(ladoDoBotao, ladoDoBotao === 1 ? i : acoes.length - 1 - i);
      return (
        <Animated.View key={label} style={botao}>
          <TouchableOpacity
            style={[styles.acao, { backgroundColor: cor }]}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => {
              onFechar();
              onPress();
            }}
          >
            <Icone size={21} color="#fff" strokeWidth={2.2} />
          </TouchableOpacity>
        </Animated.View>
      );
    });

  return (
    <View style={styles.caixa} {...gesto.panHandlers}>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
      {/* Fechada, os botões (invisíveis) não podem pegar o toque que é da conversa. */}
      <View pointerEvents={aberta ? 'box-none' : 'none'} style={[styles.acoes, styles.naEsquerda, { width: esquerda }]}>
        {botoes(antes, 1)}
      </View>
      <View pointerEvents={aberta ? 'box-none' : 'none'} style={[styles.acoes, styles.naDireita, { width: direita }]}>
        {botoes(depois, -1)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caixa: { overflow: 'hidden' },
  // Os botões ficam soltos sobre o fundo da lista, no meio da altura da linha, e vão aparecendo da borda.
  acoes: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: VAO },
  naEsquerda: { left: 0, justifyContent: 'flex-start', paddingLeft: VAO },
  naDireita: { right: 0, justifyContent: 'flex-end', paddingRight: VAO },
  acao: { width: BOTAO, height: BOTAO, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
