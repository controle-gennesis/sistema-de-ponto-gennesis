import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BarChart3, CalendarClock, CalendarDays, Camera, ClipboardList, FileSpreadsheet, FileText, Images, MapPin, Megaphone, UserRound } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export type OrigemAnexo = 'galeria' | 'camera' | 'arquivo' | 'location' | 'contact' | 'poll' | 'event' | 'announcement' | 'agendar' | 'ficha' | 'orcamento';

/** Grade de anexos que abre no lugar do teclado, como no iPhone. */
export default function PainelAnexos({
  folga,
  grupo,
  onEscolher,
}: {
  /** Comunicado só existe em grupos. */
  grupo?: boolean;
  /** Espaço da faixa do gesto, embaixo. */
  folga: number;
  onEscolher: (origem: OrigemAnexo) => void;
}) {
  const { colors, isDark } = useTheme();
  const itens = [
    ['galeria', Images, 'Fotos', '#0a7cff'],
    ['camera', Camera, 'Câmera', isDark ? '#e5e7eb' : '#3a444d'],
    ['location', MapPin, 'Localização', '#06c995'],
    ['contact', UserRound, 'Contato', isDark ? '#cbd5e1' : '#6b7280'],
    ['arquivo', FileText, 'Documento', '#0a9bd6'],
    ['poll', BarChart3, 'Enquete', '#f7b12f'],
    ['event', CalendarDays, 'Evento', '#e4113c'],
    ['ficha', ClipboardList, 'FD', '#f97316'],
    ['orcamento', FileSpreadsheet, 'Orçamento', '#dc2626'],
    ...(grupo ? [['announcement', Megaphone, 'Comunicado', '#7c3aed'] as const] : []),
    ['agendar', CalendarClock, 'Agendar', '#0d9488'],
  ] as const;

  return (
    <View
      style={[
        styles.painel,
        { paddingBottom: folga + 8, backgroundColor: isDark ? colors.card : '#eceef2' },
      ]}
    >
      {itens.map(([origem, Icone, rotulo, cor]) => (
        <TouchableOpacity key={origem} style={styles.item} onPress={() => onEscolher(origem)} activeOpacity={0.7}>
          <View style={[styles.circulo, { backgroundColor: isDark ? colors.card : '#ffffff' }]}>
            <Icone size={26} color={cor} strokeWidth={2.2} />
          </View>
          <Text style={[styles.rotulo, { color: colors.text }]}>{rotulo}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Ocupa o lugar do teclado inteiro, de borda a borda, com os cantos de cima arredondados.
  painel: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    rowGap: 16,
    paddingTop: 20,
    paddingHorizontal: 6,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  item: { width: '25%', alignItems: 'center', gap: 7 },
  circulo: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  rotulo: { fontSize: 13 },
});
