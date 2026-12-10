import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { CalendarSearch, ChevronDown, ChevronUp, Search, X } from 'lucide-react-native';
import { HeaderIconButton } from '../components/AppHeader';
import { GlassBlur } from '../components/GlassBg';
import { SheetPrimaryButton } from '../components/SheetModal';
import { useTheme } from '../context/ThemeContext';

/** Em cima, no lugar do cabeçalho: campo de pesquisa e o X. */
export function TopoDaBusca({
  valor,
  onMudar,
  onFechar,
}: {
  valor: string;
  onMudar: (texto: string) => void;
  onFechar: () => void;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.campo}>
        <GlassBlur white glassOnIos radius={22} />
        <Search size={19} color={colors.text} strokeWidth={2.2} />
        <TextInput
          style={[styles.texto, { color: colors.text }]}
          value={valor}
          onChangeText={onMudar}
          placeholder="Pesquisar"
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          autoFocus
        />
      </View>
      <HeaderIconButton onPress={onFechar} accessibilityLabel="Fechar pesquisa">
        <X size={22} color={colors.text} strokeWidth={2.1} />
      </HeaderIconButton>
    </>
  );
}

/** Embaixo, no lugar do campo de mensagem: setas entre os resultados e ir para uma data. */
export function RodapeDaBusca({
  total,
  atual,
  procurando,
  onIr,
  onData,
}: {
  total: number;
  /** 0 é o resultado mais novo. */
  atual: number;
  procurando: boolean;
  onIr: (indice: number) => void;
  onData: (data: Date) => void;
}) {
  const { colors, isDark } = useTheme();
  const [calendario, setCalendario] = useState(false);
  const [data, setData] = useState(new Date());
  const antiga = atual + 1 < total;
  const nova = atual > 0;

  return (
    <View style={styles.rodape}>
      <View style={styles.setas}>
        <GlassBlur white glassOnIos radius={22} />
        <TouchableOpacity style={styles.seta} disabled={!antiga} onPress={() => onIr(atual + 1)} accessibilityLabel="Resultado anterior">
          <ChevronUp size={24} color={antiga ? colors.text : colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.seta} disabled={!nova} onPress={() => onIr(atual - 1)} accessibilityLabel="Próximo resultado">
          <ChevronDown size={24} color={nova ? colors.text : colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <Text style={[styles.contagem, { color: colors.textSecondary }]} numberOfLines={1}>
        {procurando ? (total ? `${atual + 1} de ${total}` : 'Nada encontrado') : ''}
      </Text>
      <HeaderIconButton onPress={() => setCalendario(true)} accessibilityLabel="Ir para uma data">
        <CalendarSearch size={22} color={colors.text} strokeWidth={2} />
      </HeaderIconButton>

      {calendario && Platform.OS !== 'ios' ? (
        <DateTimePicker
          value={data}
          mode="date"
          maximumDate={new Date()}
          onChange={(evento, escolhida) => {
            setCalendario(false);
            if (evento.type === 'set' && escolhida) {
              setData(escolhida);
              onData(escolhida);
            }
          }}
        />
      ) : null}
      {Platform.OS === 'ios' ? (
        <Modal visible={calendario} transparent animationType="fade" onRequestClose={() => setCalendario(false)}>
          <View style={styles.fundo}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setCalendario(false)} />
            <View style={[styles.folha, { backgroundColor: isDark ? '#111827' : '#ffffff' }]}>
              <DateTimePicker
                value={data}
                mode="date"
                display="inline"
                locale="pt-BR"
                maximumDate={new Date()}
                themeVariant={isDark ? 'dark' : 'light'}
                accentColor={colors.primary}
                onChange={(_, escolhida) => escolhida && setData(escolhida)}
              />
              <SheetPrimaryButton
                label="Ir para a data"
                onPress={() => {
                  setCalendario(false);
                  onData(data);
                }}
              />
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  campo: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14 },
  texto: { flex: 1, fontSize: 17, paddingVertical: 0 },
  rodape: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  setas: { flexDirection: 'row', height: 44, borderRadius: 22 },
  seta: { width: 50, alignItems: 'center', justifyContent: 'center' },
  contagem: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '600' },
  fundo: { flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.45)' },
  folha: { borderRadius: 24, padding: 14, gap: 8 },
});
