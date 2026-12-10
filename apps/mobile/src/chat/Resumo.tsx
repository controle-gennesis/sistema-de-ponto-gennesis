import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  FileSpreadsheet,
  Image as IconeDeFoto,
  MapPin,
  Mic,
  Paperclip,
  Phone,
  UserRound,
  Video,
  type LucideIcon,
} from 'lucide-react-native';

/**
 * Como os resumos chegam e o ícone do sistema que entra no lugar do emoji. Compara com o começo
 * inteiro para não mexer num texto que a pessoa escreveu com o mesmo emoji.
 */
const TIPOS: [string, LucideIcon][] = [
  ['📞 Ligação', Phone],
  ['📞 Chamada', Phone],
  ['📞 Alguém recusou', Phone],
  ['📹 Videochamada', Video],
  ['📹 Ligação', Video],
  ['📹 Chamada', Video],
  ['📹 Alguém recusou', Video],
  ['📷 Foto', IconeDeFoto],
  ['🎤 Mensagem de voz', Mic],
  ['📎 ', Paperclip],
  ['📊 Enquete: ', BarChart3],
  ['👤 Contato: ', UserRound],
  ['📅 Evento: ', CalendarDays],
  ['📍 Localização', MapPin],
  // Os mesmos ícones dos cartões e do site.
  ['📄 Orçamento: ', FileSpreadsheet],
  ['📋 Ficha de demanda', ClipboardList],
];

/** Resumo de uma mensagem em uma linha, com o ícone do tipo dela. */
export default function Resumo({
  texto,
  style,
  numberOfLines,
  prefixo = '',
}: {
  texto: string;
  /** Quem enviou ("Ana: "), antes do ícone. */
  prefixo?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const tipo = TIPOS.find(([comeco]) => texto.startsWith(comeco));
  if (!tipo) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {prefixo}
        {texto}
      </Text>
    );
  }
  const { color, flex } = StyleSheet.flatten(style) ?? {};
  const Icone = tipo[1];
  return (
    <View style={[styles.linha, flex ? styles.cresce : null]}>
      {prefixo ? (
        <Text style={[style, styles.prefixo]} numberOfLines={1}>
          {prefixo.trimEnd()}
        </Text>
      ) : null}
      <Icone size={14} color={color as string} strokeWidth={2} />
      <Text style={[style, styles.texto]} numberOfLines={numberOfLines}>
        {/* Tira o emoji e o espaço do começo. */}
        {texto.slice(texto.indexOf(' ') + 1)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cresce: { flex: 1, minWidth: 0 },
  texto: { flexShrink: 1 },
  // O nome não encolhe: quem corta com "…" é o texto.
  prefixo: { flex: 0, flexShrink: 0 },
});
