import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import {
  ArrowLeft,
  Camera,
  Download,
  Eraser,
  FileText,
  Forward,
  Image as ImageIcon,
  Info,
  MoreVertical,
  Palette,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  Search,
  Send,
  Share2,
  Smile,
  Star,
  StarOff,
  Trash2,
  X,
} from 'lucide-react-native';
import SheetModal from '../../components/SheetModal';
import { showAppToast } from '../../components/AppToast';
import { dismissChatNotifications, setOpenChat } from '../../notifications/systemNotifications';
import { useAuth } from '../../context/AuthContext';
import { resolveMediaUrl } from '../../utils/resolveMediaUrl';
import { chatApi, chaves } from '../../chat/api';
import { useReacoes } from '../../chat/armazenamento';
import {
  apelidoDeMencao,
  ehGennecy,
  ehGrupo,
  ehImagem,
  ehSistema,
  fotoDaConversa,
  combina,
  coresDaCitacao,
  nomeDaConversa,
  resumoDaMensagem,
  subtituloDaConversa,
  textoVisivel,
} from '../../chat/format';
import { coresDoTema, useTemaChat } from '../../chat/tema';
import type { ArquivoLocal, ChatAttachment, ChatMessage } from '../../chat/types';
import { ChatAvatar, Chip, depoisDeFechar, LinhaPessoa, Opcao, useCoresChat } from '../../chat/ui';
import Mensagem from '../../chat/Mensagem';
import FundoDaConversa from '../../chat/FundoDaConversa';
import TemaSheet from '../../chat/TemaSheet';
import { erro } from '../../chat/folhasLista';
import {
  DadosGrupoSheet,
  DadosMensagemSheet,
  EmojiSheet,
  EncaminharSheet,
  MensagensSheet,
  NovoTopicoSheet,
  VazioConversa,
} from '../../chat/folhasConversa';

const QUINZE_MINUTOS = 15 * 60 * 1000;
const REACOES_RAPIDAS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const MAXIMO_DE_ANEXOS = 5;

type Folha =
  | 'anexo'
  | 'menu'
  | 'emoji'
  | 'tema'
  | 'grupo'
  | 'topico'
  | 'busca'
  | 'favoritas'
  | 'encaminhar'
  | null;

/** Baixa o arquivo e abre o menu do celular (salvar, abrir em outro app, enviar). */
async function baixar(anexo: ChatAttachment) {
  const url = resolveMediaUrl(anexo.fileUrl);
  if (!url) {
    showAppToast({ type: 'error', text1: 'Arquivo indisponível' });
    return;
  }
  try {
    const nome = (anexo.fileName || 'arquivo').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'arquivo';
    const pasta = new Directory(Paths.cache, 'anexos-chat');
    if (!pasta.exists) pasta.create();
    const arquivo = await File.downloadFileAsync(url, new File(pasta, nome), { idempotent: true });
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(arquivo.uri, { dialogTitle: nome });
    else showAppToast({ type: 'info', text1: 'Arquivo baixado' });
  } catch {
    showAppToast({ type: 'error', text1: 'Não foi possível abrir o anexo' });
  }
}

export default function ConversaScreen() {
  const navigation = useNavigation<any>();
  const { chatId } = useRoute<RouteProp<{ c: { chatId: string } }, 'c'>>().params;
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const insets = useSafeAreaInsets();
  const focada = useIsFocused();
  const queryClient = useQueryClient();
  const { colors, isDark, linha, campo, painel } = useCoresChat();
  const { tema } = useTemaChat(userId, chatId);
  const cores = useMemo(() => coresDoTema(tema, isDark), [tema.bolha, tema.fundo, isDark]);
  const { reacoes, reagir } = useReacoes(chatId);

  const consulta = useQuery({
    queryKey: chaves.conversa(chatId),
    queryFn: () => chatApi.conversa(chatId),
    refetchInterval: focada ? 5_000 : false,
  });
  const conversa = consulta.data;
  const grupo = conversa ? ehGrupo(conversa) : false;

  const { data: topicos = [] } = useQuery({
    queryKey: chaves.topicos(chatId),
    queryFn: () => chatApi.topicos(chatId),
    enabled: grupo,
    refetchInterval: focada ? 30_000 : false,
  });
  const { data: conversas = [] } = useQuery({ queryKey: chaves.lista, queryFn: chatApi.conversas });

  const [texto, setTexto] = useState('');
  const [anexos, setAnexos] = useState<ArquivoLocal[]>([]);
  const [respondendo, setRespondendo] = useState<ChatMessage | null>(null);
  const [editando, setEditando] = useState<ChatMessage | null>(null);
  const [alvo, setAlvo] = useState<ChatMessage | null>(null);
  const [dadosDe, setDadosDe] = useState<string | null>(null);
  const [aEncaminhar, setAEncaminhar] = useState('');
  const [folha, setFolha] = useState<Folha>(null);
  const [topico, setTopico] = useState<string | null>(null);
  const [imagem, setImagem] = useState<ChatAttachment | null>(null);
  const [enviando, setEnviando] = useState(false);
  const lista = useRef<FlatList<ChatMessage>>(null);

  /** Mais nova primeiro: a lista é invertida e já abre no fim da conversa. */
  const mensagens = useMemo(() => {
    const todas = conversa?.messages ?? [];
    return (topico ? todas.filter((m) => m.topicId === topico) : todas).slice().reverse();
  }, [conversa?.messages, topico]);

  const atualizar = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: chaves.conversa(chatId) }),
        queryClient.invalidateQueries({ queryKey: chaves.lista }),
        queryClient.invalidateQueries({ queryKey: chaves.naoLidas }),
      ]),
    [queryClient, chatId],
  );

  // Com a conversa na tela não aparece aviso dela, e os que estavam na barra somem.
  useEffect(() => {
    if (!focada) return;
    setOpenChat(chatId);
    void dismissChatNotifications(chatId);
    const voltou = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void dismissChatNotifications(chatId);
    });
    return () => {
      voltou.remove();
      setOpenChat(null);
    };
  }, [focada, chatId]);

  // Marca como lida ao abrir e a cada mensagem nova dos outros, só com a conversa na tela.
  const ultimaLida = useRef('');
  useEffect(() => {
    if (!conversa || !focada || AppState.currentState !== 'active') return;
    const dosOutros = conversa.messages.filter((m) => m.senderId !== userId);
    const ultima = dosOutros[dosOutros.length - 1]?.id;
    if (!ultima) return;
    if (ultimaLida.current === ultima && !dosOutros.some((m) => !m.isRead)) return;
    ultimaLida.current = ultima;
    chatApi
      .marcarLida(chatId)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: chaves.lista });
        void queryClient.invalidateQueries({ queryKey: chaves.naoLidas });
      })
      .catch(() => {
        ultimaLida.current = '';
      });
  }, [conversa, focada, userId, chatId, queryClient]);

  const limparCampo = () => {
    setTexto('');
    setAnexos([]);
    setRespondendo(null);
    setEditando(null);
  };

  const enviar = async () => {
    const conteudo = texto.trim();
    if (enviando || (!conteudo && !anexos.length)) return;
    setEnviando(true);
    try {
      if (editando) {
        await chatApi.editar(editando.id, conteudo);
      } else {
        await chatApi.enviar({
          chatId,
          content: conteudo,
          arquivos: anexos,
          replyToId: respondendo?.id,
          topicId: topico ?? undefined,
        });
      }
      limparCampo();
      await atualizar();
      lista.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      erro(e, editando ? 'Erro ao editar' : 'Erro ao enviar');
    } finally {
      setEnviando(false);
    }
  };

  const acao = async (fn: () => Promise<unknown>, falha: string) => {
    try {
      await fn();
      await atualizar();
    } catch (e) {
      erro(e, falha);
    }
  };

  const juntarAnexos = (novos: ArquivoLocal[]) => {
    const grandes = novos.filter((a) => (a.size ?? 0) > 20 * 1024 * 1024);
    if (grandes.length) showAppToast({ type: 'error', text1: 'Cada arquivo pode ter no máximo 20 MB' });
    setAnexos((atuais) => [...atuais, ...novos.filter((a) => !grandes.includes(a))].slice(0, MAXIMO_DE_ANEXOS));
  };

  const anexar = async (origem: 'camera' | 'galeria' | 'arquivo') => {
    try {
      if (origem === 'arquivo') {
        const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
        if (r.canceled) return;
        juntarAnexos(
          r.assets.map((a) => ({
            uri: a.uri,
            name: a.name,
            type: a.mimeType || 'application/octet-stream',
            size: a.size,
          })),
        );
        return;
      }
      const permissao =
        origem === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permissao.status !== 'granted') {
        showAppToast({ type: 'error', text1: 'Libere o acesso nas configurações do celular.' });
        return;
      }
      const r =
        origem === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.7,
              allowsMultipleSelection: true,
              selectionLimit: MAXIMO_DE_ANEXOS,
            });
      if (r.canceled) return;
      juntarAnexos(
        r.assets.map((a, i) => ({
          uri: a.uri,
          name: a.fileName || `foto-${Date.now()}-${i}.jpg`,
          type: a.mimeType || 'image/jpeg',
          size: a.fileSize,
        })),
      );
    } catch (e) {
      erro(e, 'Não foi possível anexar');
    }
  };

  const abrirAnexo = useCallback((a: ChatAttachment) => {
    if (ehImagem(a.mimeType)) setImagem(a);
    else void baixar(a);
  }, []);

  const abrirMenu = useCallback((m: ChatMessage) => setAlvo(m), []);

  const irPara = (messageId: string) => {
    setFolha(null);
    setTopico(null);
    const todas = (conversa?.messages ?? []).slice().reverse();
    const index = todas.findIndex((m) => m.id === messageId);
    if (index >= 0) depoisDeFechar(() => lista.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }));
  };

  // Menções (@) nos grupos: sugere enquanto a última palavra começa com @.
  const mencao = grupo ? /(?:^|\s)@([^\s@]*)$/.exec(texto)?.[1] : undefined;
  const sugestoes =
    mencao === undefined
      ? []
      : [
          { id: 'gennecy', name: 'Gennecy', foto: null as string | null | undefined },
          ...(conversa?.participants ?? [])
            .filter((p) => p.userId !== userId && !ehGennecy(p.user))
            .map((p) => ({ id: p.userId, name: p.user.name, foto: p.user.profilePhotoUrl })),
        ]
          .filter((u) => combina(u.name, mencao))
          .slice(0, 6);

  const fecharMenu = (depois: (m: ChatMessage) => void) => {
    const m = alvo;
    setAlvo(null);
    if (m) depoisDeFechar(() => depois(m));
  };

  const apagar = (m: ChatMessage) => {
    const paraTodos = m.senderId === userId && !m.deletedAt && Date.now() - +new Date(m.createdAt) <= QUINZE_MINUTOS;
    Alert.alert(
      'Apagar mensagem?',
      undefined,
      [
        ...(paraTodos
          ? [
              {
                text: 'Apagar para todos',
                style: 'destructive' as const,
                onPress: () => void acao(() => chatApi.apagarParaTodos(m.id), 'Erro ao apagar'),
              },
            ]
          : []),
        { text: 'Apagar para mim', onPress: () => void acao(() => chatApi.apagarParaMim(m.id), 'Erro ao apagar') },
        // O Android fecha tocando fora; o iPhone precisa de um botão para desistir.
        ...(Platform.OS === 'ios' ? [{ text: 'Fechar', style: 'cancel' as const }] : []),
      ],
      { cancelable: true },
    );
  };

  const limparConversa = () =>
    Alert.alert('Limpar conversa?', 'As mensagens somem só para você.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Limpar',
        style: 'destructive',
        onPress: () => void acao(() => chatApi.limpar(chatId), 'Erro ao limpar'),
      },
    ]);

  const encaminhar = async (destino: string) => {
    setFolha(null);
    try {
      await chatApi.enviar({ chatId: destino, content: aEncaminhar });
      await queryClient.invalidateQueries({ queryKey: chaves.lista });
      showAppToast({ type: 'success', text1: 'Mensagem encaminhada' });
    } catch (e) {
      erro(e, 'Erro ao encaminhar');
    }
  };

  const fixada = conversa?.pinnedMessage;
  const minhaEditavel =
    alvo && alvo.senderId === userId && !alvo.deletedAt && Date.now() - +new Date(alvo.createdAt) <= QUINZE_MINUTOS;
  const corResposta = !editando && respondendo ? coresDaCitacao(respondendo.sender, userId, isDark).cor : colors.primary;
  const podeEnviar = Boolean(texto.trim() || (anexos.length && !editando));
  const topPad = insets.top + (Platform.OS === 'ios' ? 4 : 6);

  const renderItem = useCallback(
    ({ item, index }: { item: ChatMessage; index: number }) => {
      const anterior = mensagens[index + 1];
      const novoDia = !anterior || new Date(anterior.createdAt).toDateString() !== new Date(item.createdAt).toDateString();
      const minha = item.senderId === userId;
      return (
        <Mensagem
          mensagem={item}
          minha={minha}
          meuId={userId}
          novoDia={novoDia}
          mostrarNome={grupo && !minha && (novoDia || anterior?.senderId !== item.senderId || ehSistema(anterior))}
          fixada={fixada?.id === item.id}
          reacao={reacoes[item.id]}
          cores={minha ? cores.minha : cores.deles}
          onMenu={abrirMenu}
          onAnexo={abrirAnexo}
        />
      );
    },
    [mensagens, userId, grupo, fixada?.id, reacoes, cores, abrirMenu, abrirAnexo],
  );

  return (
    <KeyboardAvoidingView style={styles.cheio} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Cabeçalho */}
      <View style={[styles.topo, { paddingTop: topPad, backgroundColor: painel, borderBottomColor: linha }]}>
        <TouchableOpacity style={styles.botaoTopo} onPress={() => navigation.goBack()} accessibilityLabel="Voltar">
          <ArrowLeft size={22} color={colors.text} />
        </TouchableOpacity>
        {conversa ? (
          <TouchableOpacity
            style={styles.pessoa}
            activeOpacity={0.7}
            disabled={!grupo}
            onPress={() => setFolha('grupo')}
          >
            <ChatAvatar uri={fotoDaConversa(conversa, userId)} grupo={grupo} size={38} />
            <View style={styles.cresce}>
              <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={1}>
                {nomeDaConversa(conversa, userId)}
              </Text>
              <Text style={[styles.subtitulo, { color: colors.textSecondary }]} numberOfLines={1}>
                {subtituloDaConversa(conversa, userId)}
              </Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.cresce} />
        )}
        <TouchableOpacity style={styles.botaoTopo} onPress={() => setFolha('busca')} accessibilityLabel="Buscar">
          <Search size={20} color={colors.text} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.botaoTopo} onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
          <MoreVertical size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {grupo ? (
        <View style={[styles.topicos, { backgroundColor: painel, borderBottomColor: linha }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topicosLinha}>
            <Chip label="Todas" ativo={!topico} onPress={() => setTopico(null)} />
            {topicos.map((t) => (
              <Chip key={t.id} label={t.title} ativo={topico === t.id} onPress={() => setTopico(t.id)} />
            ))}
            <TouchableOpacity style={styles.novoTopico} onPress={() => setFolha('topico')} accessibilityLabel="Novo tópico">
              <Plus size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {fixada && !fixada.deletedAt ? (
        <TouchableOpacity
          style={[styles.fixada, { backgroundColor: painel, borderBottomColor: linha }]}
          onPress={() => irPara(fixada.id)}
        >
          <Pin size={16} color={colors.primary} />
          <Text style={[styles.cresce, { color: colors.textSecondary }]} numberOfLines={1}>
            {resumoDaMensagem(fixada)}
          </Text>
          <TouchableOpacity
            hitSlop={10}
            accessibilityLabel="Desafixar"
            onPress={() => void acao(() => chatApi.desafixar(chatId), 'Erro ao desafixar')}
          >
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}

      {/* Mensagens */}
      <View style={styles.cheio}>
        <FundoDaConversa tema={tema} />
        {consulta.isLoading ? (
          <ActivityIndicator color={colors.primary} style={styles.carregando} />
        ) : consulta.isError && !conversa ? (
          <Text style={[styles.falha, { color: colors.textSecondary }]}>Não foi possível carregar a conversa.</Text>
        ) : !mensagens.length ? (
          <VazioConversa />
        ) : (
          <FlatList
            ref={lista}
            inverted
            data={mensagens}
            keyExtractor={(m) => m.id}
            renderItem={renderItem}
            contentContainerStyle={styles.mensagens}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={20}
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              lista.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
              setTimeout(() => lista.current?.scrollToIndex({ index, viewPosition: 0.5 }), 250);
            }}
          />
        )}
      </View>

      {/* Campo de digitação */}
      <View
        style={[
          styles.rodape,
          { backgroundColor: painel, borderTopColor: linha, paddingBottom: Platform.OS === 'ios' ? Math.max(insets.bottom, 8) : 8 },
        ]}
      >
        {sugestoes.map((u) => (
          <LinhaPessoa
            key={u.id}
            nome={u.name}
            foto={u.foto}
            onPress={() => setTexto((t) => t.replace(/@[^\s@]*$/, `@${apelidoDeMencao(u.name)} `))}
          />
        ))}

        {respondendo || editando ? (
          <View style={[styles.contexto, { backgroundColor: campo, borderLeftColor: corResposta }]}>
            <View style={styles.cresce}>
              <Text style={[styles.contextoTitulo, { color: corResposta }]}>
                {editando ? 'Editando mensagem' : `Respondendo ${respondendo?.sender?.name ?? ''}`}
              </Text>
              <Text style={{ color: colors.textSecondary }} numberOfLines={1}>
                {resumoDaMensagem((editando ?? respondendo)!)}
              </Text>
            </View>
            <TouchableOpacity
              hitSlop={10}
              accessibilityLabel="Fechar"
              onPress={() => (editando ? limparCampo() : setRespondendo(null))}
            >
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        ) : null}

        {anexos.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.anexos}>
            {anexos.map((a, i) => (
              <View key={`${a.uri}-${i}`} style={[styles.anexo, { backgroundColor: campo }]}>
                {ehImagem(a.type) ? (
                  <Image source={{ uri: a.uri }} style={styles.anexoImagem} />
                ) : (
                  <View style={styles.anexoArquivo}>
                    <FileText size={22} color={colors.primary} />
                    <Text style={{ color: colors.textSecondary, fontSize: 10 }} numberOfLines={1}>
                      {a.name}
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  style={styles.anexoRemover}
                  accessibilityLabel="Remover anexo"
                  onPress={() => setAnexos((l) => l.filter((_, n) => n !== i))}
                >
                  <X size={12} color="#fff" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        ) : null}

        <View style={styles.composer}>
          <View style={[styles.caixa, { backgroundColor: campo }]}>
            <TouchableOpacity style={styles.botaoCampo} onPress={() => setFolha('emoji')} accessibilityLabel="Emojis">
              <Smile size={21} color={colors.textSecondary} />
            </TouchableOpacity>
            <TextInput
              style={[styles.entrada, { color: colors.text }]}
              value={texto}
              onChangeText={setTexto}
              placeholder="Mensagem"
              placeholderTextColor={colors.textSecondary}
              multiline
              maxLength={5000}
            />
            {!editando ? (
              <TouchableOpacity style={styles.botaoCampo} onPress={() => setFolha('anexo')} accessibilityLabel="Anexar">
                <Paperclip size={21} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            style={[styles.enviar, { backgroundColor: colors.primary }, (!podeEnviar || enviando) && styles.apagado]}
            onPress={() => void enviar()}
            disabled={!podeEnviar || enviando}
            accessibilityLabel={editando ? 'Salvar edição' : 'Enviar'}
          >
            {enviando ? <ActivityIndicator color="#fff" /> : <Send size={20} color="#fff" />}
          </TouchableOpacity>
        </View>
      </View>

      {/* Opções da mensagem (toque e segure) */}
      <SheetModal visible={Boolean(alvo)} onClose={() => setAlvo(null)} title="Mensagem">
        {alvo && !alvo.deletedAt ? (
          <>
            <View style={styles.reacoes}>
              {REACOES_RAPIDAS.map((emoji) => (
                <TouchableOpacity
                  key={emoji}
                  style={[styles.reacao, reacoes[alvo.id] === emoji && { backgroundColor: campo }]}
                  onPress={() => {
                    reagir(alvo.id, emoji);
                    setAlvo(null);
                  }}
                >
                  <Text style={styles.reacaoTexto}>{emoji}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Opcao
              icon={Reply}
              label="Responder"
              onPress={() =>
                fecharMenu((m) => {
                  setEditando(null);
                  setRespondendo(m);
                })
              }
            />
            {textoVisivel(alvo.content) ? (
              <>
                <Opcao
                  icon={Share2}
                  label="Copiar ou compartilhar"
                  onPress={() => fecharMenu((m) => void Share.share({ message: m.content }))}
                />
                <Opcao
                  icon={Forward}
                  label="Encaminhar"
                  onPress={() =>
                    fecharMenu((m) => {
                      setAEncaminhar(m.content);
                      setFolha('encaminhar');
                    })
                  }
                />
              </>
            ) : null}
            {alvo.attachments.map((a) => (
              <Opcao key={a.id} icon={Download} label={`Salvar ${a.fileName}`} onPress={() => fecharMenu(() => void baixar(a))} />
            ))}
            <Opcao
              icon={alvo.favorites?.length ? StarOff : Star}
              label={alvo.favorites?.length ? 'Desfavoritar' : 'Favoritar'}
              onPress={() =>
                fecharMenu((m) => void acao(() => chatApi.favoritar(m.id, !m.favorites?.length), 'Erro ao favoritar'))
              }
            />
            <Opcao
              icon={fixada?.id === alvo.id ? PinOff : Pin}
              label={fixada?.id === alvo.id ? 'Desafixar' : 'Fixar'}
              onPress={() =>
                fecharMenu(
                  (m) =>
                    void acao(
                      () => (fixada?.id === m.id ? chatApi.desafixar(chatId) : chatApi.fixar(chatId, m.id)),
                      'Erro ao fixar',
                    ),
                )
              }
            />
            {minhaEditavel && textoVisivel(alvo.content) ? (
              <Opcao
                icon={Pencil}
                label="Editar"
                onPress={() =>
                  fecharMenu((m) => {
                    limparCampo();
                    setEditando(m);
                    setTexto(m.content);
                  })
                }
              />
            ) : null}
            {alvo.senderId === userId ? (
              <Opcao icon={Info} label="Dados da mensagem" onPress={() => fecharMenu((m) => setDadosDe(m.id))} />
            ) : null}
          </>
        ) : null}
        <Opcao icon={Trash2} label="Apagar" perigo onPress={() => fecharMenu(apagar)} />
      </SheetModal>

      <SheetModal visible={folha === 'anexo'} onClose={() => setFolha(null)} title="Anexar">
        {(
          [
            ['camera', Camera, 'Câmera'],
            ['galeria', ImageIcon, 'Fotos'],
            ['arquivo', FileText, 'Documento'],
          ] as const
        ).map(([origem, Icone, rotulo]) => (
          <Opcao
            key={origem}
            icon={Icone}
            label={rotulo}
            onPress={() => {
              setFolha(null);
              depoisDeFechar(() => void anexar(origem));
            }}
          />
        ))}
      </SheetModal>

      <SheetModal visible={folha === 'menu'} onClose={() => setFolha(null)} title="Opções">
        {grupo ? (
          <Opcao
            icon={Info}
            label="Dados do grupo"
            onPress={() => {
              setFolha(null);
              depoisDeFechar(() => setFolha('grupo'));
            }}
          />
        ) : null}
        <Opcao
          icon={Star}
          label="Mensagens favoritas"
          onPress={() => {
            setFolha(null);
            depoisDeFechar(() => setFolha('favoritas'));
          }}
        />
        <Opcao
          icon={Palette}
          label="Tema do chat"
          onPress={() => {
            setFolha(null);
            depoisDeFechar(() => setFolha('tema'));
          }}
        />
        <Opcao
          icon={Eraser}
          label="Limpar conversa"
          perigo
          onPress={() => {
            setFolha(null);
            depoisDeFechar(limparConversa);
          }}
        />
      </SheetModal>

      <EmojiSheet visible={folha === 'emoji'} onClose={() => setFolha(null)} onEscolher={(e) => setTexto((t) => t + e)} />
      <TemaSheet visible={folha === 'tema'} onClose={() => setFolha(null)} userId={userId} chatId={chatId} />
      <MensagensSheet
        modo={folha === 'busca' || folha === 'favoritas' ? folha : null}
        onClose={() => setFolha(null)}
        mensagens={(conversa?.messages ?? []).filter((m) => !ehSistema(m))}
        onIr={irPara}
      />
      <EncaminharSheet
        visible={folha === 'encaminhar'}
        onClose={() => setFolha(null)}
        conversas={conversas}
        userId={userId}
        onEscolher={(id) => void encaminhar(id)}
      />
      <DadosMensagemSheet messageId={dadosDe} onClose={() => setDadosDe(null)} />
      {conversa && grupo ? (
        <DadosGrupoSheet
          visible={folha === 'grupo'}
          onClose={() => setFolha(null)}
          conversa={conversa}
          userId={userId}
          onMudou={atualizar}
          onSaiu={() => {
            setFolha(null);
            void queryClient.invalidateQueries({ queryKey: chaves.lista });
            navigation.goBack();
          }}
        />
      ) : null}
      <NovoTopicoSheet
        visible={folha === 'topico'}
        onClose={() => setFolha(null)}
        chatId={chatId}
        onCriado={(id) => {
          setFolha(null);
          void queryClient.invalidateQueries({ queryKey: chaves.topicos(chatId) });
          setTopico(id);
        }}
      />

      {/* Foto em tela cheia */}
      <Modal visible={Boolean(imagem)} transparent animationType="fade" onRequestClose={() => setImagem(null)}>
        <View style={styles.visor}>
          {imagem ? (
            <Image source={{ uri: resolveMediaUrl(imagem.fileUrl) }} style={styles.cheio} resizeMode="contain" />
          ) : null}
          <View style={[styles.visorTopo, { top: insets.top + 8 }]}>
            <TouchableOpacity style={styles.visorBotao} onPress={() => setImagem(null)} accessibilityLabel="Fechar">
              <X size={22} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.visorBotao}
              onPress={() => imagem && void baixar(imagem)}
              accessibilityLabel="Salvar"
            >
              <Download size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  cresce: { flex: 1, minWidth: 0 },
  topo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  botaoTopo: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pessoa: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  titulo: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  subtitulo: { fontSize: 12 },
  topicos: { borderBottomWidth: StyleSheet.hairlineWidth },
  topicosLinha: { gap: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  novoTopico: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  fixada: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  mensagens: { paddingVertical: 8 },
  carregando: { marginTop: 40 },
  falha: { textAlign: 'center', marginTop: 40 },
  rodape: { paddingHorizontal: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  contexto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderLeftWidth: 4,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  contextoTitulo: { fontSize: 12, fontWeight: '700' },
  anexos: { gap: 8, paddingBottom: 8 },
  anexo: { width: 70, height: 70, borderRadius: 12, overflow: 'hidden' },
  anexoImagem: { width: 70, height: 70 },
  anexoArquivo: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  anexoRemover: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  caixa: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingHorizontal: 4 },
  botaoCampo: { width: 40, height: 46, alignItems: 'center', justifyContent: 'center' },
  entrada: { flex: 1, minHeight: 46, maxHeight: 130, fontSize: 16, paddingTop: 12, paddingBottom: 12, paddingHorizontal: 4 },
  enviar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  apagado: { opacity: 0.45 },
  reacoes: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  reacao: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  reacaoTexto: { fontSize: 26 },
  visor: { flex: 1, backgroundColor: '#000' },
  visorTopo: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  visorBotao: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
