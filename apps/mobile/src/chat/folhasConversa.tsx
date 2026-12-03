import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Camera, CheckCheck, LogOut, MoreVertical, UserPlus } from 'lucide-react-native';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { chatApi } from './api';
import { CATEGORIAS_EMOJI } from './emojis';
import { combina, dataHora, ehGrupo, fotoDaConversa, nomeDaConversa, resumoDaMensagem, dataDaLista } from './format';
import { alternar, erro, escolherFoto, EscolherPessoas, useUsuarios } from './folhasLista';
import type { ChatMessage, Conversa } from './types';
import { Campo, CampoBusca, ChatAvatar, Chip, LinhaPessoa, Opcao, useCoresChat, Vazio } from './ui';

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

/** "Dados da mensagem": quem leu e quem ainda não leu. */
export function DadosMensagemSheet({ messageId, onClose }: { messageId: string | null; onClose: () => void }) {
  const { colors } = useCoresChat();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['chat', 'leituras', messageId],
    queryFn: () => chatApi.leituras(messageId!),
    enabled: Boolean(messageId),
    refetchInterval: 8_000,
  });

  return (
    <SheetModal visible={Boolean(messageId)} onClose={onClose} title="Dados da mensagem">
      {isLoading ? (
        <ActivityIndicator color={colors.primary} style={styles.carregando} />
      ) : isError || !data ? (
        <Text style={[styles.aviso, { color: colors.textSecondary }]}>Não foi possível carregar.</Text>
      ) : (
        <>
          <View style={styles.tituloLinha}>
            <CheckCheck size={16} color="#0ea5e9" />
            <Text style={[styles.titulo, { color: colors.text }]}>Lida por</Text>
          </View>
          {data.read.length ? (
            data.read.map((l) => (
              <LinhaPessoa key={l.user.id} nome={l.user.name} foto={l.user.profilePhotoUrl} detalhe={dataHora(l.readAt)} />
            ))
          ) : (
            <Text style={{ color: colors.textSecondary }}>Ninguém ainda.</Text>
          )}
          {data.unread.length ? (
            <>
              <Text style={[styles.titulo, styles.espaco, { color: colors.text }]}>Ainda não leu</Text>
              {data.unread.map((p) => (
                <LinhaPessoa key={p.id} nome={p.name} foto={p.profilePhotoUrl} />
              ))}
            </>
          ) : null}
        </>
      )}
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
          <Text style={{ color: colors.textSecondary }} numberOfLines={2}>
            {resumoDaMensagem(m)}
          </Text>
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

/** Dados do grupo: foto, nome, descrição, participantes e sair. */
export function DadosGrupoSheet({
  visible,
  onClose,
  conversa,
  userId,
  onMudou,
  onSaiu,
}: {
  visible: boolean;
  onClose: () => void;
  conversa: Conversa;
  userId: string;
  onMudou: () => Promise<unknown>;
  onSaiu: () => void;
}) {
  const { colors } = useCoresChat();
  const participantes = conversa.participants ?? [];
  const admin = participantes.some((p) => p.userId === userId && p.isAdmin);
  const [adicionando, setAdicionando] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const { data: usuarios = [] } = useUsuarios(visible && adicionando);

  useEffect(() => {
    if (!visible) return;
    setNome(conversa.groupName ?? '');
    setDescricao(conversa.groupDescription ?? '');
    setAdicionando(false);
    setMarcados([]);
    // Só ao abrir: a atualização automática não pode apagar o que está sendo digitado.
  }, [visible, conversa.id]);

  const fazer = async (acao: () => Promise<unknown>, falha: string) => {
    setSalvando(true);
    try {
      await acao();
      await onMudou();
    } catch (e) {
      erro(e, falha);
    } finally {
      setSalvando(false);
    }
  };

  const mudou =
    nome.trim() !== (conversa.groupName ?? '') || descricao.trim() !== (conversa.groupDescription ?? '');
  const fora = usuarios.filter((u) => !participantes.some((p) => p.userId === u.id));

  const sair = () =>
    Alert.alert('Sair do grupo?', 'Você deixa de receber as mensagens deste grupo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair',
        style: 'destructive',
        onPress: () => {
          chatApi
            .sairDoGrupo(conversa.id)
            .then(onSaiu)
            .catch((e) => erro(e, 'Erro ao sair do grupo'));
        },
      },
    ]);

  const remover = (id: string, quem: string) =>
    Alert.alert('Remover do grupo?', quem, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: () => void fazer(() => chatApi.removerMembro(conversa.id, id), 'Erro ao remover'),
      },
    ]);

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={adicionando ? 'Adicionar pessoas' : 'Dados do grupo'}
      onBack={adicionando ? () => setAdicionando(false) : undefined}
      size="tall"
    >
      {adicionando ? (
        <>
          <EscolherPessoas usuarios={fora} marcados={marcados} onAlternar={(id) => setMarcados((m) => alternar(m, id))} />
          <SheetPrimaryButton
            label={marcados.length ? `Adicionar (${marcados.length})` : 'Adicionar'}
            disabled={!marcados.length}
            loading={salvando}
            onPress={() =>
              void fazer(async () => {
                await chatApi.adicionarMembros(conversa.id, marcados);
                setMarcados([]);
                setAdicionando(false);
              }, 'Erro ao adicionar')
            }
          />
        </>
      ) : (
        <>
          <TouchableOpacity
            style={styles.foto}
            disabled={!admin}
            onPress={() =>
              void escolherFoto().then((f) => {
                if (f) void fazer(() => chatApi.fotoDoGrupo(conversa.id, f), 'Erro ao trocar a foto');
              })
            }
          >
            <ChatAvatar uri={conversa.groupAvatarUrl} grupo size={96} />
            {admin ? (
              <View style={[styles.camera, { backgroundColor: colors.text }]}>
                <Camera size={15} color={colors.surface} />
              </View>
            ) : null}
          </TouchableOpacity>

          {admin ? (
            <>
              <Campo value={nome} onChangeText={setNome} placeholder="Nome do grupo" maxLength={80} />
              <Campo value={descricao} onChangeText={setDescricao} placeholder="Descrição" multiline maxLength={300} />
              {mudou ? (
                <SheetPrimaryButton
                  label="Salvar"
                  loading={salvando}
                  disabled={!nome.trim()}
                  onPress={() =>
                    void fazer(
                      () =>
                        chatApi.editarGrupo(conversa.id, {
                          groupName: nome.trim(),
                          groupDescription: descricao.trim(),
                        }),
                      'Erro ao salvar',
                    )
                  }
                />
              ) : null}
            </>
          ) : (
            <>
              <Text style={[styles.nomeGrupo, { color: colors.text }]}>{conversa.groupName}</Text>
              {conversa.groupDescription ? (
                <Text style={[styles.aviso, { color: colors.textSecondary }]}>{conversa.groupDescription}</Text>
              ) : null}
            </>
          )}

          <Text style={[styles.titulo, styles.espaco, { color: colors.text }]}>
            {participantes.length} participantes
          </Text>
          {admin ? <Opcao icon={UserPlus} label="Adicionar pessoas" onPress={() => setAdicionando(true)} /> : null}
          {participantes.map((p) => (
            <LinhaPessoa
              key={p.userId}
              nome={p.userId === userId ? 'Você' : p.user.name}
              detalhe={p.isAdmin ? 'Admin do grupo' : (p.user.employee?.department ?? undefined)}
              foto={p.user.profilePhotoUrl}
              direita={
                admin && p.userId !== userId ? (
                  <TouchableOpacity onPress={() => remover(p.userId, p.user.name)} hitSlop={10} accessibilityLabel="Opções">
                    <MoreVertical size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : undefined
              }
            />
          ))}
          <Opcao icon={LogOut} label="Sair do grupo" onPress={sair} perigo />
        </>
      )}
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
