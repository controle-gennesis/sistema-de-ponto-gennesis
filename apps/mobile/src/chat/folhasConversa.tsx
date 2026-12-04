import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Camera, CheckCheck, LogOut, MoreVertical, UserPlus } from 'lucide-react-native';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { chatApi } from './api';
import { CATEGORIAS_EMOJI } from './emojis';
import { combina, ehGrupo, fotoDaConversa, nomeDaConversa, resumoDaMensagem, dataDaLista } from './format';
import { alternar, erro, escolherFoto, EscolherPessoas, useUsuarios } from './folhasLista';
import type { ChatMessage, Conversa } from './types';
import { Campo, CampoBusca, ChatAvatar, Chip, LinhaPessoa, Opcao, useCoresChat, Vazio } from './ui';
import Resumo from './Resumo';

/** Emojis por categoria, com busca. */
export function EmojiSheet({
  visible,
  onClose,
  onEscolher,
}: {
  visible: boolean;
  onClose: () => void;
  onEscolher: (emoji: string) => void;
}) {
  const [categoria, setCategoria] = useState(CATEGORIAS_EMOJI[0]?.id);
  const [busca, setBusca] = useState('');

  useEffect(() => {
    if (!visible) setBusca('');
  }, [visible]);

  const itens = busca.trim()
    ? CATEGORIAS_EMOJI.flatMap((c) => c.itens).filter((i) => combina(i.busca, busca))
    : (CATEGORIAS_EMOJI.find((c) => c.id === categoria)?.itens ?? []);

  return (
    <SheetModal visible={visible} onClose={onClose} title="Emojis" size="tall" scroll={false}>
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar emoji..." />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {CATEGORIAS_EMOJI.map((c) => (
            <Chip
              key={c.id}
              label={c.nome}
              ativo={!busca && categoria === c.id}
              onPress={() => {
                setBusca('');
                setCategoria(c.id);
              }}
            />
          ))}
        </ScrollView>
      </View>
      <ScrollView style={styles.cheio} contentContainerStyle={styles.grade} keyboardShouldPersistTaps="handled">
        {itens.map((i, n) => (
          <TouchableOpacity key={`${i.emoji}-${n}`} style={styles.emoji} onPress={() => onEscolher(i.emoji)}>
            <Text style={styles.emojiTexto}>{i.emoji}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SheetModal>
  );
}

/** Busca dentro da conversa e mensagens favoritas. */
export function MensagensSheet({
  modo,
  onClose,
  mensagens,
  onIr,
}: {
  modo: 'busca' | 'favoritas' | null;
  onClose: () => void;
  mensagens: ChatMessage[];
  onIr: (messageId: string) => void;
}) {
  const { colors, linha } = useCoresChat();
  const [busca, setBusca] = useState('');

  useEffect(() => {
    if (!modo) setBusca('');
  }, [modo]);

  const base = mensagens.filter((m) => !m.deletedAt && (modo !== 'favoritas' || m.favorites?.length));
  const visiveis = (
    busca.trim() ? base.filter((m) => combina(resumoDaMensagem(m), busca)) : modo === 'busca' ? [] : base
  )
    .slice()
    .reverse()
    .slice(0, 100);

  return (
    <SheetModal
      visible={Boolean(modo)}
      onClose={onClose}
      title={modo === 'favoritas' ? 'Mensagens favoritas' : 'Buscar na conversa'}
      size="tall"
    >
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar mensagem..." />
      {visiveis.map((m) => (
        <TouchableOpacity key={m.id} style={[styles.resultado, { borderBottomColor: linha }]} onPress={() => onIr(m.id)}>
          <View style={styles.resultadoTopo}>
            <Text style={[styles.resultadoNome, { color: colors.text }]} numberOfLines={1}>
              {m.sender?.name}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{dataDaLista(m.createdAt)}</Text>
          </View>
          <Resumo texto={resumoDaMensagem(m)} style={{ color: colors.textSecondary }} numberOfLines={2} />
        </TouchableOpacity>
      ))}
      {!visiveis.length && (modo === 'favoritas' || busca.trim()) ? (
        <Text style={[styles.aviso, { color: colors.textSecondary }]}>Nada encontrado.</Text>
      ) : null}
    </SheetModal>
  );
}

/** Escolhe a conversa que vai receber uma cópia do texto. */
export function EncaminharSheet({
  visible,
  onClose,
  conversas,
  userId,
  onEscolher,
}: {
  visible: boolean;
  onClose: () => void;
  conversas: Conversa[];
  userId: string;
  onEscolher: (chatId: string) => void;
}) {
  const [busca, setBusca] = useState('');
  return (
    <SheetModal visible={visible} onClose={onClose} title="Encaminhar para" size="tall">
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar conversa..." />
      {conversas
        .filter((c) => combina(nomeDaConversa(c, userId), busca))
        .map((c) => (
          <LinhaPessoa
            key={c.id}
            nome={nomeDaConversa(c, userId)}
            foto={fotoDaConversa(c, userId)}
            grupo={ehGrupo(c)}
            onPress={() => onEscolher(c.id)}
          />
        ))}
    </SheetModal>
  );
}

/** Novo tópico dentro do grupo. */
export function NovoTopicoSheet({
  visible,
  onClose,
  chatId,
  onCriado,
}: {
  visible: boolean;
  onClose: () => void;
  chatId: string;
  onCriado: (topicId: string) => void;
}) {
  const { colors, campo } = useCoresChat();
  const [titulo, setTitulo] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!visible) setTitulo('');
  }, [visible]);

  return (
    <SheetModal visible={visible} onClose={onClose} title="Novo tópico">
      <TextInput
        style={[styles.entrada, { backgroundColor: campo, color: colors.text }]}
        value={titulo}
        onChangeText={setTitulo}
        placeholder="Assunto do tópico"
        placeholderTextColor={colors.textSecondary}
        maxLength={80}
      />
      <SheetPrimaryButton
        label="Criar tópico"
        loading={salvando}
        disabled={titulo.trim().length < 2}
        onPress={() => {
          setSalvando(true);
          chatApi
            .criarTopico(chatId, titulo.trim())
            .then((t) => onCriado(t.id))
            .catch((e) => erro(e, 'Erro ao criar tópico'))
            .finally(() => setSalvando(false));
        }}
      />
    </SheetModal>
  );
}

export function VazioConversa() {
  return <Vazio icon={CheckCheck} titulo="Nenhuma mensagem ainda" texto="Escreva a primeira mensagem." />;
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  chips: { gap: 8, paddingVertical: 10 },
  grade: { flexDirection: 'row', flexWrap: 'wrap' },
  emoji: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  emojiTexto: { fontSize: 27 },
  carregando: { marginVertical: 28 },
  aviso: { textAlign: 'center', paddingVertical: 18 },
  tituloLinha: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  titulo: { fontSize: 14, fontWeight: '700' },
  espaco: { marginTop: 18, marginBottom: 6 },
  resultado: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  resultadoTopo: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  resultadoNome: { flex: 1, fontWeight: '700' },
  foto: { alignSelf: 'center', marginBottom: 14 },
  camera: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nomeGrupo: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  entrada: { minHeight: 48, borderRadius: 14, paddingHorizontal: 14, fontSize: 15, marginBottom: 14 },
});
