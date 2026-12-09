import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BarChart3, CalendarClock, CalendarDays, Camera, ClipboardList, FileText, Images, MapPin, Megaphone, UserRound } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

export type OrigemAnexo = 'galeria' | 'camera' | 'arquivo' | 'location' | 'contact' | 'poll' | 'event' | 'announcement' | 'agendar' | 'ficha';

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
    ['ficha', ClipboardList, 'Ficha', '#f97316'],
    ...(grupo ? [['announcement', Megaphone, 'Comunicado', '#7c3aed'] as const] : []),
    ['agendar', CalendarClock, 'Agendar', '#0d9488'],
  ] as const;

  return (
    <View
      style={[
        styles.painel,
        { paddingBottom: folga + 20, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)' },
      ]}
    >
      {itens.map(([origem, Icone, rotulo, cor]) => (
        <TouchableOpacity key={origem} style={styles.item} onPress={() => onEscolher(origem)} activeOpacity={0.7}>
          <View style={[styles.circulo, { backgroundColor: isDark ? colors.card : '#ffffff' }]}>
            <Icone size={28} color={cor} strokeWidth={2.2} />
          </View>
          <Text style={[styles.rotulo, { color: colors.text }]}>{rotulo}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  painel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 20,
    paddingTop: 26,
    marginTop: 10,
    // Vai de borda a borda, por cima do respiro lateral do rodapé.
    marginHorizontal: -6,
    borderRadius: 32,
  },
  item: { width: '25%', alignItems: 'center', gap: 8 },
  circulo: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  rotulo: { fontSize: 13 },
});
