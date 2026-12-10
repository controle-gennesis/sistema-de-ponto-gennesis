import React, { useState } from 'react';
import { Image, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Check, Search, Users, X, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import UserAvatar from '../components/UserAvatar';

/** Fecha uma folha antes de abrir outra (o iPhone não mostra duas janelas ao mesmo tempo). */
export const depoisDeFechar = (acao: () => void) => setTimeout(acao, 360);

export function useCoresChat() {
  const { colors, isDark } = useTheme();
  return {
    colors,
    isDark,
    linha: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)',
    campo: isDark ? '#1f2937' : '#f3f4f6',
    painel: isDark ? '#111827' : '#ffffff',
  };
}

export function ChatAvatar({
  uri,
  grupo,
  size = 48,
  online,
}: {
  uri?: string | null;
  grupo?: boolean;
  size?: number;
  /** Sem valor, não mostra a bolinha. */
  online?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const [falhou, setFalhou] = useState(false);
  const url = resolveMediaUrl(uri);
  if (!grupo) {
    const foto = <UserAvatar uri={uri} size={size} backgroundColor={colors.primary} />;
    if (online === undefined) return foto;
    const bola = Math.max(12, Math.round(size * 0.28));
    return (
      <View>
        {foto}
        <View
          accessibilityLabel={online ? 'Online' : 'Offline'}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: bola,
            height: bola,
            borderRadius: bola / 2,
            padding: 2,
            // Aro por fora e cor por dentro: com borda, a cor vazava na beirada.
            backgroundColor: isDark ? colors.background : '#ffffff',
          }}
        >
          <View style={{ flex: 1, borderRadius: bola / 2, backgroundColor: online ? '#10b981' : '#ef4444' }} />
        </View>
      </View>
    );
  }
  const redondo = { width: size, height: size, borderRadius: size / 2 };
  if (url && !falhou) {
    return (
      <Image
        source={{ uri: url, cache: 'force-cache' }}
        fadeDuration={0}
        resizeMethod="resize"
        style={redondo}
        onError={() => setFalhou(true)}
      />
    );
  }
  return (
    <View style={[redondo, styles.centro, { backgroundColor: colors.primary }]}>
      <Users size={size * 0.44} color="#fff" strokeWidth={2} />
    </View>
  );
}

export function Contador({ total }: { total: number }) {
  const { colors } = useTheme();
  if (!total) return null;
  return (
    <View style={[styles.contador, { backgroundColor: colors.primary }]}>
      <Text style={styles.contadorTexto}>{total > 99 ? '99+' : total}</Text>
    </View>
  );
}

export function Vazio({ icon: Icone, titulo, texto }: { icon: LucideIcon; titulo: string; texto?: string }) {
  const { colors, campo } = useCoresChat();
  return (
    <View style={styles.vazio}>
      <View style={[styles.vazioIcone, { backgroundColor: campo }]}>
        <Icone size={28} color={colors.textSecondary} strokeWidth={1.8} />
      </View>
      <Text style={[styles.vazioTitulo, { color: colors.text }]}>{titulo}</Text>
      {texto ? <Text style={[styles.vazioTexto, { color: colors.textSecondary }]}>{texto}</Text> : null}
    </View>
  );
}

export function CampoBusca({
  value,
  onChangeText,
  placeholder,
  sobreCinza,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  /** Em telas de fundo cinza a barra é branca, para não sumir. */
  sobreCinza?: boolean;
}) {
  const { colors, isDark, campo } = useCoresChat();
  return (
    // Mesma cor do botão de fechar das folhas.
    <View style={[styles.busca, { backgroundColor: sobreCinza && !isDark ? '#ffffff' : campo }]}>
      <Search size={16} color={colors.textSecondary} strokeWidth={2} />
      <TextInput
        style={[styles.buscaTexto, { color: colors.text }]}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        value={value}
        onChangeText={onChangeText}
        autoCorrect={false}
        returnKeyType="search"
      />
      {value ? (
        <TouchableOpacity onPress={() => onChangeText('')} hitSlop={8} accessibilityLabel="Limpar busca">
          <X size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Linha de menu dentro de uma folha. */
export function Opcao({
  icon: Icone,
  label,
  onPress,
  perigo,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  perigo?: boolean;
}) {
  const { colors } = useTheme();
  const cor = perigo ? colors.error : colors.text;
  return (
    <TouchableOpacity style={styles.opcao} onPress={onPress} activeOpacity={0.7}>
      <Icone size={20} color={perigo ? colors.error : colors.textSecondary} strokeWidth={2} />
      <Text style={[styles.opcaoTexto, { color: cor }]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Botões de uma folha: sem fundo, com uma linha entre um e outro. */
export function Opcoes({ children }: { children: React.ReactNode }) {
  const { linha } = useCoresChat();
  return (
    <View>
      {React.Children.toArray(children).map((botao, i) => (
        <View key={(botao as React.ReactElement).key ?? i} style={i ? [styles.entreOpcoes, { borderTopColor: linha }] : null}>
          {botao}
        </View>
      ))}
    </View>
  );
}

/** Pessoa (ou conversa) numa lista de escolha. */
export function LinhaPessoa({
  nome,
  detalhe,
  foto,
  grupo,
  marcado,
  onPress,
  direita,
}: {
  nome: string;
  detalhe?: string;
  foto?: string | null;
  grupo?: boolean;
  /** `undefined` esconde a caixa de seleção. */
  marcado?: boolean;
  onPress?: () => void;
  direita?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={styles.pessoa} onPress={onPress} disabled={!onPress} activeOpacity={0.7}>
      <ChatAvatar uri={foto} grupo={grupo} size={42} />
      <View style={styles.cresce}>
        <Text style={[styles.pessoaNome, { color: colors.text }]} numberOfLines={1}>
          {nome}
        </Text>
        {detalhe ? (
          <Text style={[styles.pessoaDetalhe, { color: colors.textSecondary }]} numberOfLines={1}>
            {detalhe}
          </Text>
        ) : null}
      </View>
      {direita}
      {marcado !== undefined ? <Caixa marcada={marcado} /> : null}
    </TouchableOpacity>
  );
}

export function Caixa({ marcada }: { marcada: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.caixa,
        { borderColor: marcada ? colors.primary : colors.border },
        marcada && { backgroundColor: colors.primary },
      ]}
    >
      {marcada ? <Check size={14} color="#fff" strokeWidth={3} /> : null}
    </View>
  );
}

export function Campo(props: React.ComponentProps<typeof TextInput>) {
  const { colors, campo } = useCoresChat();
  return (
    <TextInput
      placeholderTextColor={colors.textSecondary}
      {...props}
      style={[styles.campo, props.multiline ? styles.campoAlto : null, { backgroundColor: campo, color: colors.text }, props.style]}
    />
  );
}

export function Chip({
  label,
  ativo,
  onPress,
  onLongPress,
  total,
}: {
  label: string;
  ativo: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  total?: number;
}) {
  const { colors, isDark } = useCoresChat();
  // Mesmo filtro em pílula das outras listas do app: cheio quando escolhido.
  return (
    <TouchableOpacity
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.7}
      style={[
        styles.chip,
        {
          backgroundColor: ativo ? colors.primary : isDark ? colors.card : colors.surface,
          borderColor: ativo ? colors.primary : isDark ? 'transparent' : 'rgba(15,23,42,0.08)',
        },
      ]}
    >
      <Text style={[styles.chipTexto, { color: ativo ? '#fff' : colors.textSecondary }]}>{label}</Text>
      {total !== undefined ? (
        <Text style={[styles.chipTotal, { color: ativo ? 'rgba(255,255,255,0.85)' : colors.textSecondary }]}>{total}</Text>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  centro: { alignItems: 'center', justifyContent: 'center' },
  cresce: { flex: 1, minWidth: 0 },
  contador: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contadorTexto: { color: '#fff', fontSize: 11, fontWeight: '700' },
  vazio: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 24 },
  vazioIcone: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  vazioTitulo: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  vazioTexto: { marginTop: 6, fontSize: 14, textAlign: 'center' },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14, borderRadius: 22 },
  buscaTexto: { flex: 1, fontSize: 15, paddingVertical: Platform.OS === 'ios' ? 12 : 8 },
  opcao: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  opcaoTexto: { fontSize: 16, fontWeight: '600' },
  entreOpcoes: { borderTopWidth: StyleSheet.hairlineWidth },
  pessoa: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  pessoaNome: { fontSize: 15, fontWeight: '600' },
  pessoaDetalhe: { fontSize: 13, marginTop: 1 },
  caixa: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  campo: { minHeight: 48, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, marginBottom: 10 },
  // Com várias linhas o texto começa no alto: este respiro deixa a primeira no meio.
  campoAlto: { paddingTop: 15, paddingBottom: 15, lineHeight: 18 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipTotal: { fontSize: 12, fontWeight: '700' },
  chipTexto: { fontSize: 13, fontWeight: '600' },
});
