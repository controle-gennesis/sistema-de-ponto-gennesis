import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { rotuloDoDia } from './format';

export type DataFlutuanteRef = {
  /**
   * Dia que está no alto da tela ('' quando não há nenhum). `empurrao` (zero ou negativo) é o quanto
   * a data do dia seguinte já empurrou esta para fora.
   */
  definir: (createdAt: string, empurrao: number) => void;
  mostrar: () => void;
  /** Some um instante depois que a rolagem para. */
  esconder: () => void;
};

/** Altura da pílula mais o respiro entre duas datas. */
export const PASSO_DA_DATA = 31;

/** A datinha que aparece no alto enquanto a conversa rola. Fica à parte para não redesenhar a lista. */
const DataFlutuante = forwardRef<DataFlutuanteRef, { topo: number }>(function DataFlutuante({ topo }, ref) {
  const { colors, isDark } = useTheme();
  const [data, setData] = useState('');
  const opacidade = useRef(new Animated.Value(0)).current;
  const subida = useRef(new Animated.Value(0)).current;
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelar = () => {
    if (espera.current) clearTimeout(espera.current);
    espera.current = null;
  };
  const animar = (para: number) =>
    Animated.timing(opacidade, { toValue: para, duration: 160, useNativeDriver: true }).start();

  useEffect(() => cancelar, []);

  useImperativeHandle(ref, () => ({
    definir: (createdAt, empurrao) => {
      setData(createdAt);
      subida.setValue(empurrao);
    },
    mostrar: () => {
      cancelar();
      animar(1);
    },
    esconder: () => {
      cancelar();
      espera.current = setTimeout(() => animar(0), 900);
    },
  }));

  if (!data) return null;
  return (
    // A caixa começa na borda do vidro e corta o que sobe além dela.
    <Animated.View pointerEvents="none" style={[styles.lugar, { top: topo, opacity: opacidade }]}>
      <Animated.View style={{ transform: [{ translateY: subida }] }}>
        <Text style={[styles.pilula, { color: colors.textSecondary, backgroundColor: isDark ? '#1f2937' : '#ffffff' }]}>
          {rotuloDoDia(data)}
        </Text>
      </Animated.View>
    </Animated.View>
  );
});

export default DataFlutuante;

const styles = StyleSheet.create({
  lugar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 38,
    paddingTop: 6,
    overflow: 'hidden',
    alignItems: 'center',
    zIndex: 9,
  },
  pilula: {
    overflow: 'hidden',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    fontSize: 12,
    fontWeight: '600',
  },
});
