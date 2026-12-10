import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Apple, Car, Clock, Delete, Heart, Lightbulb, PawPrint, Search, Smile, Trophy, X } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { CATEGORIAS_EMOJI } from './emojis';
import { combina } from './format';

/**
 * Emojis no lugar do teclado, no jeito do teclado de emojis do iPhone: busca no alto, emojis grandes em
 * grade e, embaixo, "ABC" (volta ao teclado), as categorias e o apagar.
 */

const ICONES: Record<string, LucideIcon> = {
  recentes: Clock,
  pessoas: Smile,
  natureza: PawPrint,
  comida: Apple,
  atividades: Trophy,
  viagens: Car,
  objetos: Lightbulb,
  simbolos: Heart,
};

const COLUNAS = 7;

export function fundoDoPainel(isDark: boolean, card: string) {
  return isDark ? card : '#eceef2';
}

export default function PainelEmojis({
  folga,
  recentes,
  onEscolher,
  onApagar,
  onBuscar,
}: {
  /** Espaço da faixa do gesto, embaixo. */
  folga: number;
  recentes: string[];
  onEscolher: (emoji: string) => void;
  onApagar: () => void;
  /** A busca usa o teclado: quem chama mostra o campo acima dele. */
  onBuscar: () => void;
}) {
  const { colors, isDark } = useTheme();
  const rolagem = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const posicoes = useRef<Record<string, number>>({});
  // Tamanho de cada emoji medido em pixels: com porcentagem, o arredondamento jogava a 7ª coluna para baixo.
  const [lado, setLado] = useState(0);
  const [ativa, setAtiva] = useState(recentes.length ? 'recentes' : 'pessoas');

  // Os recentes chegam do armazenamento depois da primeira tela: aí eles passam a ser a seção do topo.
  const tinhaRecentes = useRef(recentes.length > 0);
  useEffect(() => {
    if (!tinhaRecentes.current && recentes.length) setAtiva('recentes');
    tinhaRecentes.current = recentes.length > 0;
  }, [recentes.length]);

  const secoes = useMemo(
    () => [
      ...(recentes.length ? [{ id: 'recentes', nome: 'Usados com frequência', itens: recentes.map((emoji) => ({ emoji })) }] : []),
      ...CATEGORIAS_EMOJI.map((c) => ({ id: c.id, nome: c.nome, itens: c.itens })),
    ],
    [recentes],
  );

  // Depois de tocar numa categoria, a rolagem que o toque causou não muda a marcada.
  const pulando = useRef(false);
  const irPara = (id: string) => {
    pulando.current = true;
    setTimeout(() => (pulando.current = false), 250);
    setAtiva(id);
    rolagem.current?.scrollTo({ y: posicoes.current[id] ?? 0, animated: false });
  };

  const suave = colors.textSecondary;

  return (
    <View style={[styles.painel, { paddingBottom: folga + 4, backgroundColor: fundoDoPainel(isDark, colors.card) }]}>
      <TouchableOpacity
        style={[styles.busca, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}
        onPress={onBuscar}
        activeOpacity={0.7}
        accessibilityLabel="Buscar emoji"
      >
        <Search size={19} color={suave} strokeWidth={2} />
        <Text style={[styles.buscaTexto, { color: suave }]}>Buscar emoji</Text>
      </TouchableOpacity>

      <ScrollView
        ref={rolagem}
        style={styles.cheio}
        onLayout={(e) => setLado(Math.floor(((e.nativeEvent.layout.width - 12) / COLUNAS) * 100) / 100)}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={(e) => {
          // A categoria marcada embaixo acompanha a rolagem.
          if (pulando.current) return;
          const y = e.nativeEvent.contentOffset.y + 8;
          let atual = secoes[0]?.id;
          for (const s of secoes) if ((posicoes.current[s.id] ?? Infinity) <= y) atual = s.id;
          if (atual && atual !== ativa) setAtiva(atual);
        }}
      >
        {secoes.map((s) => (
          <View key={s.id} onLayout={(e) => (posicoes.current[s.id] = e.nativeEvent.layout.y)}>
            <View style={styles.grade}>
              {s.itens.map((i, n) => (
                <TouchableOpacity key={`${i.emoji}-${n}`} style={[styles.emoji, lado ? { width: lado, height: lado } : null]} onPress={() => onEscolher(i.emoji)} activeOpacity={0.5}>
                  <Text style={styles.emojiTexto}>{i.emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.barra}>
        <View style={styles.categorias}>
          {secoes.map((s) => {
            const Icone = ICONES[s.id] ?? Smile;
            const marcada = s.id === ativa;
            return (
              <Pressable
                key={s.id}
                onPress={() => irPara(s.id)}
                hitSlop={6}
                style={[styles.categoria, marcada && { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)' }]}
                accessibilityLabel={s.nome}
              >
                <Icone size={19} color={marcada ? colors.text : suave} strokeWidth={1.9} />
              </Pressable>
            );
          })}
        </View>
        <TouchableOpacity onPress={onApagar} style={styles.apagar} accessibilityLabel="Apagar">
          <Delete size={24} color={colors.text} strokeWidth={1.8} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Busca de emoji acima do teclado: campo e uma fileira com o que achou. */
export function BuscaDeEmoji({ onEscolher, onFechar }: { onEscolher: (emoji: string) => void; onFechar: () => void }) {
  const { colors, isDark } = useTheme();
  const [busca, setBusca] = useState('');
  const achados = busca.trim()
    ? CATEGORIAS_EMOJI.flatMap((c) => c.itens).filter((i) => combina(i.busca, busca)).slice(0, 60)
    : [];
  return (
    <View style={styles.buscaAberta}>
      <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.achados}>
        {achados.map((i, n) => (
          <TouchableOpacity key={`${i.emoji}-${n}`} onPress={() => onEscolher(i.emoji)} style={styles.achado}>
            <Text style={styles.achadoTexto}>{i.emoji}</Text>
          </TouchableOpacity>
        ))}
        {!achados.length ? (
          <Text style={[styles.dica, { color: colors.textSecondary }]}>{busca.trim() ? 'Nada encontrado' : 'Digite para buscar'}</Text>
        ) : null}
      </ScrollView>
      <View style={[styles.busca, styles.buscaCampo, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}>
        <Search size={19} color={colors.textSecondary} strokeWidth={2} />
        <TextInput
          autoFocus
          value={busca}
          onChangeText={setBusca}
          placeholder="Buscar emoji"
          placeholderTextColor={colors.textSecondary}
          style={[styles.buscaEntrada, { color: colors.text }]}
          returnKeyType="done"
          onSubmitEditing={onFechar}
        />
        <TouchableOpacity onPress={onFechar} hitSlop={8} accessibilityLabel="Fechar busca">
          <X size={18} color={colors.textSecondary} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Tira o último caractere visível (um emoji inteiro, mesmo os compostos). */
export function apagarUltimo(texto: string) {
  const partes = Array.from(texto);
  const ultimo = () => partes[partes.length - 1];
  // Seletores de variação, tons de pele e marcas de bandeira fazem parte do emoji anterior.
  const modificador = (c?: string) => !!c && /[\ufe0f\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(c);
  const regional = (c?: string) => !!c && /[\u{1f1e6}-\u{1f1ff}]/u.test(c);
  const tirarBase = () => {
    while (modificador(ultimo())) partes.pop();
    const base = partes.pop();
    // Bandeira: duas letras regionais.
    if (regional(base) && regional(ultimo())) partes.pop();
  };
  tirarBase();
  // Emojis juntados (família, profissões): cada junção traz mais um pedaço.
  while (ultimo() === '\u200d') {
    partes.pop();
    tirarBase();
  }
  return partes.join('');
}

const styles = StyleSheet.create({
  painel: {
    flex: 1,
    paddingTop: 12,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  cheio: { flex: 1 },
  busca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
    marginHorizontal: 12,
    marginBottom: 6,
  },
  buscaTexto: { fontSize: 16 },
  grade: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 6 },
  emoji: { width: `${100 / COLUNAS}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  emojiTexto: { fontSize: 32 },
  barra: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingTop: 4, height: 44 },
  categorias: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  categoria: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  apagar: { paddingHorizontal: 8, height: 36, justifyContent: 'center' },
  buscaAberta: { gap: 6, paddingBottom: 8 },
  buscaCampo: { marginHorizontal: 0, marginBottom: 0 },
  buscaEntrada: { flex: 1, fontSize: 16, paddingVertical: 0 },
  achados: { alignItems: 'center', minHeight: 44, paddingHorizontal: 4 },
  achado: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  achadoTexto: { fontSize: 30 },
  dica: { fontSize: 14, paddingHorizontal: 8 },
});
