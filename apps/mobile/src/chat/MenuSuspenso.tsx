import React, { useEffect, useRef } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import type { LucideIcon } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export type ItemDoMenu = { icon: LucideIcon; label: string; onPress: () => void; perigo?: boolean };

/** Menu dos três pontos no padrão do iPhone: cartão de vidro que cresce a partir do botão. */
export default function MenuSuspenso({
  visible,
  onClose,
  itens,
}: {
  visible: boolean;
  onClose: () => void;
  itens: ItemDoMenu[];
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const aberto = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      aberto.setValue(0);
      return;
    }
    Animated.spring(aberto, { toValue: 1, useNativeDriver: true, damping: 22, stiffness: 320, mass: 0.8 }).start();
  }, [visible, aberto]);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar menu" />
      <Animated.View
        style={[
          styles.cartao,
          {
            top: insets.top + 6,
            opacity: aberto,
            // Cresce a partir do canto de cima, onde está o botão.
            transformOrigin: 'top right',
            transform: [{ scale: aberto.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
          },
        ]}
      >
        <View style={styles.recorte}>
          {Platform.OS === 'ios' ? (
            <BlurView
              intensity={90}
              tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor:
                  Platform.OS === 'ios'
                    ? isDark
                      ? 'rgba(31,41,55,0.45)'
                      : 'rgba(255,255,255,0.55)'
                    : isDark
                      ? '#1f2937'
                      : '#ffffff',
              },
            ]}
          />
          {itens.map(({ icon: Icone, label, onPress, perigo }) => {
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
                <Icone size={20} color={cor} strokeWidth={2} />
                <Text style={[styles.texto, { color: cor }]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  cartao: {
    position: 'absolute',
    right: 12,
    minWidth: 240,
    maxWidth: 290,
    borderRadius: 28,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  recorte: {
    overflow: 'hidden',
    borderRadius: 28,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.25)',
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, minHeight: 48, paddingVertical: 10 },
  texto: { flexShrink: 1, fontSize: 16.5 },
});
