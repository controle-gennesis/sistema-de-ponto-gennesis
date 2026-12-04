import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { ChevronLeft, Ellipsis, Plus, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export type ItemDaMensagem = { icon: LucideIcon; label: string; onPress: () => void; perigo?: boolean };
/** Onde a mensagem estava na tela quando o dedo segurou. */
export type LugarNaTela = { y: number; altura: number };

const BARRA = 56;
const ITEM = 48;
const VAO = 8;

type Props = {
  lugar: LugarNaTela;
  minha: boolean;
  /** Sem reações (mensagem apagada), não passe `onReagir`. */
  emojis: string[];
  reacao?: string;
  onReagir?: (emoji: string) => void;
  onMaisEmojis: () => void;
  itens: ItemDaMensagem[];
  /** O que fica atrás de "Mais...". */
  mais: ItemDaMensagem[];
  onClose: () => void;
  /** Cópia da mensagem, que fica em destaque. */
  children: React.ReactNode;
};

/** Segurar a mensagem: fundo desfocado, reações em cima e ações embaixo. */
export default function MenuDaMensagem({
  lugar,
  minha,
  emojis,
  reacao,
  onReagir,
  onMaisEmojis,
  itens,
  mais,
  onClose,
  children,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [expandido, setExpandido] = useState(false);
  const aberto = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(aberto, { toValue: 1, useNativeDriver: true, damping: 22, stiffness: 260, mass: 0.8 }).start();
  }, [aberto]);

  const topo = insets.top + VAO;
  const base = height - Math.max(insets.bottom, VAO) - VAO;
  const barra = onReagir ? BARRA + VAO : 0;
  const alturaMenu = (itens.length + (mais.length ? 1 : 0)) * ITEM + 20;
  const sobra = base - topo - barra - alturaMenu - VAO;
  // Mensagem muito comprida mostra só o começo.
  const alturaMensagem = Math.max(80, Math.min(lugar.altura + (reacao ? 14 : 0), sobra));
  const y = Math.max(topo + barra, Math.min(lugar.y, base - alturaMenu - VAO - alturaMensagem));

  const vidro = isDark ? 'rgba(31,41,55,0.9)' : 'rgba(255,255,255,0.92)';
  const lado = { alignSelf: minha ? 'flex-end' : 'flex-start' } as const;
  const surgir = {
    opacity: aberto,
    transform: [{ scale: aberto.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
  };

  const linha = ({ icon: Icone, label, onPress, perigo }: ItemDaMensagem) => {
    const cor = perigo ? colors.error : colors.text;
    return (
      <TouchableOpacity
        key={label}
        style={styles.item}
        activeOpacity={0.6}
        onPress={() => {
          onClose();
          onPress();
        }}
      >
        <Icone size={21} color={cor} strokeWidth={2} />
        <Text style={[styles.texto, { color: cor }]} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>
    );
  };
  const trocar = (icon: LucideIcon, label: string, para: boolean) => {
    const Icone = icon;
    return (
      <View style={{ borderTopWidth: para ? StyleSheet.hairlineWidth : 0, borderTopColor: 'rgba(127,127,127,0.35)' }}>
        <TouchableOpacity style={styles.item} activeOpacity={0.6} onPress={() => setExpandido(para)}>
          <Icone size={21} color={colors.text} strokeWidth={2} />
          <Text style={[styles.texto, { color: colors.text }]}>{label}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: aberto }]}>
        {Platform.OS === 'ios' ? (
          <BlurView intensity={30} tint={isDark ? 'dark' : 'default'} style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.3)' }]} />
      </Animated.View>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />

      <View pointerEvents="box-none" style={[styles.coluna, { top: y - barra }]}>
        {onReagir ? (
          <Animated.View style={[styles.barra, lado, surgir, { backgroundColor: vidro }]}>
            {emojis.map((emoji) => (
              <TouchableOpacity
                key={emoji}
                style={[styles.emoji, reacao === emoji && { backgroundColor: 'rgba(127,127,127,0.28)' }]}
                onPress={() => {
                  onClose();
                  onReagir(emoji);
                }}
              >
                <Text style={styles.emojiTexto}>{emoji}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[styles.emoji, styles.maisEmojis]}
              accessibilityLabel="Mais reações"
              onPress={() => {
                onClose();
                onMaisEmojis();
              }}
            >
              <Plus size={21} color={colors.text} />
            </TouchableOpacity>
          </Animated.View>
        ) : null}

        <Animated.View
          pointerEvents="none"
          style={{
            height: alturaMensagem,
            overflow: 'hidden',
            transform: [{ translateY: aberto.interpolate({ inputRange: [0, 1], outputRange: [lugar.y - y, 0] }) }],
          }}
        >
          {children}
        </Animated.View>

        <Animated.View
          style={[
            styles.menu,
            lado,
            surgir,
            { backgroundColor: vidro, maxHeight: base - y - alturaMensagem - VAO },
          ]}
        >
          <ScrollView bounces={false} contentContainerStyle={styles.menuConteudo}>
            {expandido ? (
              <>
                {trocar(ChevronLeft, 'Voltar', false)}
                {mais.map(linha)}
              </>
            ) : (
              <>
                {itens.map(linha)}
                {mais.length ? trocar(Ellipsis, 'Mais...', true) : null}
              </>
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  coluna: { position: 'absolute', left: 0, right: 0, gap: VAO },
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    height: BARRA,
    borderRadius: BARRA / 2,
    paddingHorizontal: 8,
    marginHorizontal: 10,
  },
  emoji: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emojiTexto: { fontSize: 28 },
  maisEmojis: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(127,127,127,0.2)', marginLeft: 2 },
  menu: { width: 262, borderRadius: 26, overflow: 'hidden', marginHorizontal: 10 },
  menuConteudo: { paddingVertical: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, height: ITEM },
  texto: { flexShrink: 1, fontSize: 16.5 },
});
