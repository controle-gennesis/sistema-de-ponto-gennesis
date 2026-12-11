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
  antes,
}: {
  texto: string;
  /**
   * Ícones antes do texto (ex.: o check de lida). Com eles, tudo vai numa frase só, e a segunda
   * linha começa embaixo do ícone, como no WhatsApp.
   */
  antes?: React.ReactNode;
  /** Quem enviou ("Ana: "), antes do ícone. */
  prefixo?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const tipo = TIPOS.find(([comeco]) => texto.startsWith(comeco));
  if (antes !== undefined || (numberOfLines ?? 1) > 1) {
    const { color } = StyleSheet.flatten(style) ?? {};
    const Icone = tipo?.[1];
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {antes ? (
          <>
            <EmLinha>{antes}</EmLinha>{' '}
          </>
        ) : null}
        {prefixo}
        {Icone ? (
          <>
            <EmLinha>
              <Icone size={14} color={color as string} strokeWidth={2} />
            </EmLinha>{' '}
          </>
        ) : null}
        {/* Tira o emoji e o espaço do começo. */}
        {tipo ? texto.slice(texto.indexOf(' ') + 1) : texto}
      </Text>
    );
  }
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
    <View style={[styles.linha, flex ? styles.cresce : null, (numberOfLines ?? 1) > 1 ? styles.emCima : null]}>
      {prefixo ? (
        <Text style={[style, styles.prefixo]} numberOfLines={1}>
          {prefixo.trimEnd()}
        </Text>
      ) : null}
      <Icone size={14} color={color as string} strokeWidth={2} style={(numberOfLines ?? 1) > 1 ? styles.iconeEmCima : undefined} />
      <Text style={[style, styles.texto]} numberOfLines={numberOfLines}>
        {/* Tira o emoji e o espaço do começo. */}
        {texto.slice(texto.indexOf(' ') + 1)}
      </Text>
    </View>
  );
}

/** Ícone dentro do texto, na altura das letras. */
function EmLinha({ children }: { children: React.ReactNode }) {
  return <View style={styles.emLinha}>{children}</View>;
}

const styles = StyleSheet.create({
  emLinha: { flexDirection: 'row', alignItems: 'center', gap: 4, transform: [{ translateY: 2 }] },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cresce: { flex: 1, minWidth: 0 },
  // Mais de uma linha: o ícone acompanha a primeira, e não o meio do texto.
  emCima: { alignItems: 'flex-start' },
  iconeEmCima: { marginTop: 3 },
  texto: { flexShrink: 1 },
  // O nome não encolhe: quem corta com "…" é o texto.
  prefixo: { flex: 0, flexShrink: 0 },
});
