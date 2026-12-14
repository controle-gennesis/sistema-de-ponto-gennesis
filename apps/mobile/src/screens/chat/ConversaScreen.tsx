import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Animated,
  AppState,
  Easing,
  FlatList,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Image,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp, useFocusEffect } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import {
  AlarmClock,
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  ListTodo,
  Download,
  Eraser,
  FileText,
  Forward,
  Info,
  Keyboard as IconeTeclado,
  MessageCircle,
  Mic,
  MoreVertical,
  Phone,
  Palette,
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
  Video,
  X,
  ChevronDown,
} from 'lucide-react-native';
import { BlurView } from 'expo-blur';
import MenuSuspenso from '../../chat/MenuSuspenso';
import DadosConversa from '../../chat/DadosConversa';
import Gravando, { gravacaoDisponivel } from '../../chat/Gravando';
import CreateListButton from '../../components/CreateListButton';
import { GlassBlur } from '../../components/GlassBg';
import { controleDoTeclado } from '../../lib/teclado';
import { RodapeDaBusca, TopoDaBusca } from '../../chat/BuscaNaConversa';
import DataFlutuante, { PASSO_DA_DATA, type DataFlutuanteRef } from '../../chat/DataFlutuante';
import { HeaderIconButton } from '../../components/AppHeader';
import { useLigacoes } from '../../calls/CallProvider';
import FaixaDaChamada from '../../calls/FaixaDaChamada';
import SheetModal from '../../components/SheetModal';
import { showAppToast } from '../../components/AppToast';
import { dismissChatNotifications, setOpenChat } from '../../notifications/systemNotifications';
import { useAuth } from '../../context/AuthContext';
import { resolveMediaUrl } from '../../utils/resolveMediaUrl';
import { buscarConversa, chatApi, chaves } from '../../chat/api';
import { textoDeEscrevendo, useChatAoVivo } from '../../chat/aoVivo';
import { pararAudio } from '../../chat/tocador';
import { AgendarSheet, estaSilenciada, LembrarSheet, SilenciarSheet, TarefaSheet } from '../../chat/folhasRecursos';
import {
  apelidoDeMencao,
  ehGennecy,
  ehGrupo,
  ehImagem,
  ehSistema,
  fotoDaConversa,
  outraPessoa,
  combina,
  coresDaCitacao,
  nomeDaConversa,
  resumoDaMensagem,
  subtituloDaConversa,
  textoVisivel,
  lerLigacao,
  separarMencoes,
  mencionaMim,
} from '../../chat/format';
import { FotoComZoom } from '../../chat/FotoComZoom';
import { useOnline } from '../../chat/presenca';
import { coresDoTema, useTemaChat } from '../../chat/tema';
import type { ArquivoLocal, ChatAttachment, ChatMessage, ChatUser, Conversa, NovoExtra } from '../../chat/types';
import { ChatAvatar, Chip, depoisDeFechar, LinhaPessoa, useCoresChat } from '../../chat/ui';
import Mensagem from '../../chat/Mensagem';
import MenuDaMensagem, { type ItemDaMensagem, type LugarNaTela } from '../../chat/MenuDaMensagem';
import FundoDaConversa from '../../chat/FundoDaConversa';
import TemaSheet from '../../chat/TemaSheet';
import { erro } from '../../chat/folhasLista';
import PainelAnexos from '../../chat/PainelAnexos';
import PainelEmojis, { apagarUltimo, BuscaDeEmoji } from '../../chat/PainelEmojis';
import { useGuardado } from '../../chat/armazenamento';
import CriarExtra, { type TipoExtra } from '../../chat/CriarExtra';
import TopicosSheet, { type AberturaDosTopicos } from '../../chat/TopicosSheet';
import PessoaSheet from '../../chat/PessoaSheet';
import {
  EmojiSheet,
  EncaminharSheet,
  MensagensSheet,
} from '../../chat/folhasConversa';
import Resumo from '../../chat/Resumo';

const QUINZE_MINUTOS = 15 * 60 * 1000;
const REACOES_RAPIDAS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
/** Arquivos por mensagem (o servidor aceita o mesmo tanto). */
const MAXIMO_DE_ANEXOS = 30;
/** Quantas mensagens a conversa pode ter fixadas no topo (o servidor tira a mais antiga). */
const MAXIMO_DE_FIXADAS = 3;
/** Começo do id da mensagem que ainda está sendo enviada. */
const PENDENTE = 'pendente-';

type Folha =
  | 'menu'
  | 'emoji'
  | 'tema'
  | 'grupo'
  | 'favoritas'
  | 'encaminhar'
  | 'silenciar'
  | 'agendar'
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
  const {
    chatId,
    dados: pedirDadosDaRota,
    mensagem: mensagemDaRota,
  } = useRoute<RouteProp<{ c: { chatId: string; dados?: boolean; mensagem?: string } }, 'c'>>().params;
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const estaOnline = useOnline();
  const insets = useSafeAreaInsets();
  const focada = useIsFocused();
  const queryClient = useQueryClient();
  const { colors, isDark, linha, campo, painel } = useCoresChat();
  const { tema } = useTemaChat(userId, chatId);
  const cores = useMemo(() => coresDoTema(tema, isDark), [tema.bolha, tema.fundo, isDark]);
  const { escrevendo, avisar } = useChatAoVivo();
  const [aLembrar, setALembrar] = useState<ChatMessage | null>(null);
  const [aTarefa, setATarefa] = useState<ChatMessage | null>(null);

  const consulta = useQuery({
    queryKey: chaves.conversa(chatId),
    queryFn: buscarConversa,
    refetchInterval: focada ? 5_000 : false,
  });
  const conversa = consulta.data;
  const grupo = conversa ? ehGrupo(conversa) : false;

  const { ligar } = useLigacoes();
  const telefonar = (video: boolean) => {
    if (conversa?.chatType === 'GROUP') {
      ligar({ chatId, nome: nomeDaConversa(conversa, userId), video, grupo: true });
      return;
    }
    const pessoa = conversa ? outraPessoa(conversa, userId) : null;
    if (pessoa) ligar({ chatId, peerId: pessoa.id, nome: pessoa.name, foto: pessoa.profilePhotoUrl, video });
  };

  const { data: topicos = [] } = useQuery({
    queryKey: chaves.topicos(chatId),
    queryFn: () => chatApi.topicos(chatId),
    refetchInterval: focada ? 30_000 : false,
  });
  const { data: podeExcluirTopicos = false } = useQuery({
    queryKey: [...chaves.topicos(chatId), 'excluir'],
    queryFn: () => chatApi.podeExcluirTopicos(chatId),
    staleTime: 300_000,
  });
  /** Folha de tópicos aberta (segurar um tópico, "+" ou os dados da conversa). */
  const [topicosAbertos, setTopicosAbertos] = useState<AberturaDosTopicos | null>(null);
  const { data: conversas = [] } = useQuery({ queryKey: chaves.lista, queryFn: chatApi.conversas });

  const [texto, setTexto] = useState('');
  const [anexos, setAnexos] = useState<ArquivoLocal[]>([]);
  const [respondendo, setRespondendo] = useState<ChatMessage | null>(null);
  const [editando, setEditando] = useState<ChatMessage | null>(null);
  const [alvo, setAlvo] = useState<(LugarNaTela & { m: ChatMessage }) | null>(null);
  /** Mensagem que vai receber o emoji escolhido na lista completa. */
  const [reagindo, setReagindo] = useState<string | null>(null);
  const [aEncaminhar, setAEncaminhar] = useState('');
  const [folha, setFolha] = useState<Folha>(null);
  // Veio do "Mais" da lista: já abre os dados da conversa.
  const pedirDados = Boolean(pedirDadosDaRota);
  useEffect(() => {
    if (!pedirDados) return;
    const espera = setTimeout(() => setFolha('grupo'), 450);
    return () => clearTimeout(espera);
  }, [pedirDados]);
  const [topico, setTopico] = useState<string | null>(null);
  const [imagem, setImagem] = useState<ChatAttachment | null>(null);
  const [enviando, setEnviando] = useState(false);
  const lista = useRef<FlatList<ChatMessage>>(null);
  // Painel do "+": ocupa o lugar do teclado.
  // Painel no lugar do teclado: anexos (o "+") ou emojis. `setPainel(false)` fecha qualquer um.
  const [painelTipo, setPainelTipo] = useState<'anexos' | 'emojis' | null>(null);
  const anexando = painelTipo === 'anexos';
  const painelAberto = painelTipo !== null;
  const setPainel = useCallback((aberto: boolean) => setPainelTipo(aberto ? 'anexos' : null), []);
  // O último aberto continua desenhado enquanto o painel desce.
  const [tipoDoPainel, setTipoDoPainel] = useState<'anexos' | 'emojis'>('anexos');
  useEffect(() => {
    if (painelTipo) setTipoDoPainel(painelTipo);
  }, [painelTipo]);
  const [buscandoEmoji, setBuscandoEmoji] = useState(false);
  useEffect(() => {
    if (painelTipo !== 'emojis') setBuscandoEmoji(false);
  }, [painelTipo]);
  const [emojisRecentes, guardarRecentes] = useGuardado<string[]>(userId ? `chat-emojis-recentes:${userId}` : null, []);
  const campoTexto = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!painelAberto) return;
    const voltar = BackHandler.addEventListener('hardwareBackPress', () => {
      setPainel(false);
      return true;
    });
    return () => voltar.remove();
  }, [painelAberto, setPainel]);
  /** Lido pelos eventos do teclado: com o painel abrindo, o teclado desce mas a conversa fica no lugar. */
  const anexandoRef = useRef(false);
  /** Abre o painel pedido no lugar do teclado; se ele já estiver aberto, volta para o teclado. */
  const trocarPainel = (tipo: 'anexos' | 'emojis') => {
    if (painelTipo === tipo) {
      anexandoRef.current = false;
      setPainelTipo(null);
      campoTexto.current?.focus();
      return;
    }
    anexandoRef.current = true;
    setPainelTipo(tipo);
    Keyboard.dismiss();
  };
  const alternarPainel = () => trocarPainel('anexos');
  const escolherEmoji = (e: string) => {
    setTexto((t) => t + e);
    guardarRecentes([e, ...emojisRecentes.filter((x) => x !== e)].slice(0, 21));
  };

  /** Mais nova primeiro: a lista é invertida e já abre no fim da conversa. */
  // A mensagem aparece na hora, com um relógio, e o envio segue por trás.
  const [pendentes, setPendentes] = useState<ChatMessage[]>([]);
  /** Um envio de cada vez, para chegarem na ordem em que foram escritos. */
  const filaDeEnvio = useRef<Promise<void>>(Promise.resolve());

  const mensagens = useMemo(() => {
    const vindas = conversa?.messages ?? [];
    const jaVieram = new Set(vindas.map((m) => m.id));
    const todas = [...vindas, ...pendentes.filter((m) => m.chatId === chatId && !jaVieram.has(m.id))];
    const doTopico = topico ? todas.filter((m) => m.topicId === topico) : todas;
    // Com o resultado da ligação na tela, o aviso de "iniciada" fica de fora.
    const encerradas = new Set(
      doTopico.map((m) => {
        const l = lerLigacao(m.content);
        return l && !l.started ? l.callId : undefined;
      }),
    );
    return doTopico
      .filter((m) => {
        const l = lerLigacao(m.content);
        return !(l?.started && l.callId && encerradas.has(l.callId));
      })
      .reverse();
  }, [conversa?.messages, topico, pendentes, chatId]);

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
      // O áudio segue tocando fora da conversa; para pelos controles da tela de bloqueio.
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

  const enviarNaHora = (conteudo: string, arquivos: ArquivoLocal[]) => {
    const envio = { chatId, content: conteudo, arquivos, replyToId: respondendo?.id, topicId: topico ?? undefined };
    const provisorio = `${PENDENTE}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setPendentes((atuais) => [
      ...atuais,
      {
        id: provisorio,
        chatId,
        senderId: userId,
        sender: { id: userId, name: user?.name ?? 'Você' },
        content: conteudo,
        isRead: false,
        readAt: null,
        createdAt: new Date().toISOString(),
        attachments: arquivos.map((a, i) => ({
          id: `${provisorio}-${i}`,
          fileName: a.name,
          fileUrl: a.uri,
          fileSize: a.size ?? null,
          mimeType: a.type,
        })),
        replyTo: respondendo,
        topicId: topico,
      },
    ]);
    const tirar = (id: string) => setPendentes((atuais) => atuais.filter((m) => m.id !== id));
    lista.current?.scrollToOffset({ offset: 0, animated: true });

    filaDeEnvio.current = filaDeEnvio.current.then(async () => {
      try {
        const enviada = await chatApi.enviar(envio);
        // Já foi: perde o relógio enquanto a conversa é atualizada.
        setPendentes((atuais) => atuais.map((m) => (m.id === provisorio ? enviada : m)));
        void atualizar().finally(() => tirar(enviada.id));
      } catch (e) {
        tirar(provisorio);
        // Devolve o que foi escrito, se não começou outra coisa.
        setTexto((atual) => atual || conteudo);
        setAnexos((atuais) => (atuais.length ? atuais : arquivos));
        erro(e, 'Erro ao enviar');
      }
    });
  };

  const escrever = (t: string) => {
    setTexto(t);
    if (!editando) avisar(chatId, t.trim() ? 'typing' : 'stop');
  };

  const minhaReacao = (m?: ChatMessage) => m?.reactions?.find((r) => r.userId === userId)?.emoji;
  /** Mostra na hora; tocar na mesma reação tira. */
  const reagir = (messageId: string, emoji: string) => {
    const novo = minhaReacao(conversa?.messages.find((m) => m.id === messageId)) === emoji ? null : emoji;
    queryClient.setQueryData<Conversa>(chaves.conversa(chatId), (atual) =>
      atual
        ? {
            ...atual,
            messages: atual.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    reactions: [
                      ...(m.reactions ?? []).filter((r) => r.userId !== userId),
                      ...(novo ? [{ userId, emoji: novo }] : []),
                    ],
                  }
                : m,
            ),
          }
        : atual,
    );
    chatApi
      .reagir(messageId, novo)
      .catch((e) => erro(e, 'Não foi possível reagir'))
      .finally(() => void queryClient.invalidateQueries({ queryKey: chaves.conversa(chatId) }));
  };

  const enviar = async () => {
    const conteudo = texto.trim();
    if (enviando || (!conteudo && !anexos.length)) return;
    avisar(chatId, 'stop');
    if (!editando) {
      enviarNaHora(conteudo, anexos);
      limparCampo();
      return;
    }
    setEnviando(true);
    try {
      await chatApi.editar(editando.id, conteudo);
      limparCampo();
      await atualizar();
    } catch (e) {
      erro(e, 'Erro ao editar');
    } finally {
      setEnviando(false);
    }
  };

  // Enquete, contato, evento e localização.
  const [criando, setCriando] = useState<TipoExtra | null>(null);
  const enviarExtra = async (extra: NovoExtra) => {
    setEnviando(true);
    try {
      await chatApi.enviar({
        chatId,
        content: '',
        extra,
        replyToId: respondendo?.id,
        topicId: topico ?? undefined,
      });
      setCriando(null);
      setRespondendo(null);
      await atualizar();
      lista.current?.scrollToOffset({ offset: 0, animated: true });
    } catch (e) {
      erro(e, 'Erro ao enviar');
    } finally {
      setEnviando(false);
    }
  };

  /** Mostra o voto na hora e depois confirma com o servidor. */
  const responder = useCallback(
    (m: ChatMessage, valores: string[]) => {
      const eu = conversa?.participants?.find((p) => p.userId === userId)?.user ??
        [conversa?.initiator, conversa?.recipient].find((u) => u?.id === userId) ?? { id: userId, name: 'Você' };
      queryClient.setQueryData<Conversa>(chaves.conversa(chatId), (atual) =>
        atual
          ? {
              ...atual,
              messages: atual.messages.map((x) =>
                x.id === m.id
                  ? {
                      ...x,
                      responses: [
                        ...(x.responses ?? []).filter((r) => r.userId !== userId),
                        ...valores.map((value) => ({ userId, value, user: eu })),
                      ],
                    }
                  : x,
              ),
            }
          : atual,
      );
      chatApi
        .responder(m.id, valores)
        .catch((e) => erro(e, 'Não foi possível responder'))
        .finally(() => void queryClient.invalidateQueries({ queryKey: chaves.conversa(chatId) }));
    },
    [conversa, userId, chatId, queryClient],
  );

  /** Aviso do grupo com os detalhes abertos. Qualquer toque na tela fecha. */
  const [avisoAberto, setAvisoAberto] = useState('');
  const fechadoNesteToque = useRef('');
  const fecharAviso = () => {
    fechadoNesteToque.current = avisoAberto;
    if (avisoAberto) setAvisoAberto('');
  };
  // Tocar no próprio aviso aberto só fecha (o toque já fechou).
  const verAviso = useCallback((id: string) => {
    setAvisoAberto(fechadoNesteToque.current === id ? '' : id);
  }, []);

  /** Quem foi tocado pelo nome, no grupo. */
  const [pessoaAberta, setPessoaAberta] = useState<ChatUser | null>(null);
  const doGrupo = conversa?.participants;
  const verPessoa = useCallback(
    (m: ChatMessage) => {
      // O participante traz cargo e setor; quem já saiu do grupo fica com o que veio na mensagem.
      const pessoa = doGrupo?.find((p) => p.userId === m.senderId)?.user ?? m.sender;
      if (pessoa) setPessoaAberta(pessoa);
    },
    [doGrupo],
  );
  const ligarPara = (pessoa: ChatUser, video: boolean) => {
    chatApi
      .abrirDireta(pessoa.id)
      .then((c) => ligar({ chatId: c.id, peerId: pessoa.id, nome: pessoa.name, foto: pessoa.profilePhotoUrl, video }))
      .catch((e) => erro(e, 'Não foi possível ligar'));
  };

  /** "Conversar" no cartão de contato. */
  const conversarCom = useCallback(
    (outro: string) => {
      chatApi
        .abrirDireta(outro)
        .then((c) => navigation.push('ChatConversa', { chatId: c.id }))
        .catch((e) => erro(e, 'Não foi possível abrir a conversa'));
    },
    [navigation],
  );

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

  const verDados = useCallback(
    (m: ChatMessage) => navigation.navigate('ChatDadosMensagem', { chatId, messageId: m.id }),
    [navigation, chatId],
  );

  const { width: largura } = useWindowDimensions();
  const fotosDaMensagem = imagem
    ? mensagens.find((m) => m.attachments.some((a) => a.id === imagem.id))?.attachments.filter((a) => ehImagem(a.mimeType))
    : undefined;
  const [ampliada, setAmpliada] = useState(false);
  const [alturaDoVisor, setAlturaDoVisor] = useState(0);
  const fotosDoVisor = fotosDaMensagem ?? (imagem ? [imagem] : []);
  const indiceDaFoto = fotosDoVisor.findIndex((a) => a.id === imagem?.id);

  const abrirAnexo = useCallback((a: ChatAttachment) => {
    if (ehImagem(a.mimeType)) setImagem(a);
    else void baixar(a);
  }, []);

  const abrirMenu = useCallback((m: ChatMessage, lugar: LugarNaTela) => {
    // Com o teclado (ou o painel do "+") aberto, a conversa desce ao fechá-lo: o menu já abre com a
    // mensagem onde ela vai parar, e não onde estava (antes ela aparecia no lugar errado e pulava).
    const desce = tecladoAberto.current || anexandoRef.current ? subidaAtual.current : 0;
    Keyboard.dismiss();
    setPainel(false);
    setAlvo({ m, ...lugar, y: lugar.y + desce });
  }, []);

  const responderA = useCallback((m: ChatMessage) => {
    setPainel(false);
    setEditando(null);
    setRespondendo(m);
    campoTexto.current?.focus();
  }, []);

  // Pesquisa dentro da conversa: null = fechada.
  const [pesquisa, setPesquisa] = useState<string | null>(null);
  const [achado, setAchado] = useState(0);
  const resultados = useMemo(
    () =>
      pesquisa?.trim()
        ? mensagens.filter((m) => !m.deletedAt && !ehSistema(m) && combina(resumoDaMensagem(m), pesquisa))
        : [],
    [mensagens, pesquisa],
  );
  const destacada = resultados[achado]?.id;
  const rolarAte = (messageId?: string) => {
    const index = mensagens.findIndex((m) => m.id === messageId);
    if (index >= 0) lista.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  };
  useEffect(() => setAchado(0), [pesquisa]);
  useEffect(() => rolarAte(destacada), [destacada]);
  /** Mensagem aberta pelo trecho respondido: fica destacada por um instante. */
  const [apontada, setApontada] = useState('');
  useEffect(() => {
    if (!apontada) return;
    const espera = setTimeout(() => setApontada(''), 1800);
    return () => clearTimeout(espera);
  }, [apontada]);
  const abrirPesquisa = () => {
    setPainel(false);
    setPesquisa('');
    setAchado(0);
  };
  // Vai para a primeira mensagem daquele dia (ou a seguinte, se não houve nada nele).
  const irParaData = (data: Date) => {
    const inicio = new Date(data).setHours(0, 0, 0, 0);
    const alvoDoDia = [...mensagens].reverse().find((m) => +new Date(m.createdAt) >= inicio);
    Keyboard.dismiss();
    if (alvoDoDia) rolarAte(alvoDoDia.id);
    else showAppToast({ type: 'info', text1: 'Não há mensagens a partir desse dia.' });
  };

  const irPara = (messageId: string) => {
    setFolha(null);
    setTopico(null);
    const todas = (conversa?.messages ?? []).slice().reverse();
    const index = todas.findIndex((m) => m.id === messageId);
    if (index >= 0) depoisDeFechar(() => lista.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }));
  };

  const verOriginal = useCallback(
    (messageId: string) => {
      if (mensagens.some((m) => m.id === messageId)) rolarAte(messageId);
      // De outro tópico: volta para "Todas" antes de ir até ela.
      else if (conversa?.messages?.some((m) => m.id === messageId)) irPara(messageId);
      else {
        showAppToast({ type: 'info', text1: 'Mensagem original não encontrada' });
        return;
      }
      setApontada(messageId);
    },
    [mensagens, conversa?.messages],
  );

  // Veio da busca geral: vai até a mensagem assim que a conversa carregar.
  const foiAteADaRota = useRef('');
  useEffect(() => {
    if (!mensagemDaRota || foiAteADaRota.current === mensagemDaRota || !conversa) return;
    foiAteADaRota.current = mensagemDaRota;
    irPara(mensagemDaRota);
  }, [mensagemDaRota, conversa]);

  // Menções (@): sugere enquanto a última palavra começa com @.
  const mencao = /(?:^|\s)@([^\s@]*)$/.exec(texto)?.[1];
  const participantes = grupo
    ? (conversa?.participants ?? []).map((p) => p.user)
    : [conversa?.initiator, conversa?.recipient].flatMap((u) => (u ? [u] : []));
  const sugestoes =
    mencao === undefined
      ? []
      : [
          { id: 'gennecy', name: 'Gennecy', foto: null as string | null | undefined },
          ...participantes
            .filter((u) => u.id !== userId && !ehGennecy(u))
            .map((u) => ({ id: u.id, name: u.name, foto: u.profilePhotoUrl })),
        ]
          .filter((u) => combina(u.name, mencao))
          .slice(0, 6);

  // Espera o menu sumir antes de abrir a próxima janela ou o teclado.
  const depoisDoMenu = (depois: (m: ChatMessage) => void) => () => {
    const m = alvo?.m;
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
      // O servidor copia texto, anexos e cartões.
      await chatApi.encaminhar(aEncaminhar, destino);
      await queryClient.invalidateQueries({ queryKey: chaves.lista });
      showAppToast({ type: 'success', text1: 'Mensagem encaminhada' });
    } catch (e) {
      erro(e, 'Erro ao encaminhar');
    }
  };

  // O topo fica por cima das mensagens (vidro); a altura dele vira o respiro da lista.
  const [alturaTopo, setAlturaTopo] = useState(insets.top + 60);
  const [alturaRodape, setAlturaRodape] = useState(70);
  const [gravando, setGravando] = useState(false);
  // A conversa sobe junto com o teclado, na mesma duração, pela animação nativa (sem refazer o layout,
  // que chegava atrasado). No Android o app inteiro usa o modo "pan", que empurrava a tela toda e deixava
  // o teclado sobre o campo; aqui na conversa ele é desligado e a subida é feita por nós.
  const comJanelaAberta = Boolean(folha || criando || aLembrar || aTarefa || reagindo || topicosAbertos || pessoaAberta);
  useFocusEffect(
    useCallback(() => {
      const teclado = controleDoTeclado;
      if (!teclado || comJanelaAberta) return;
      teclado.KeyboardController.setInputMode(teclado.AndroidSoftInputModes.SOFT_INPUT_ADJUST_RESIZE);
      return () => teclado.KeyboardController.setDefaultMode();
    }, [comJanelaAberta]),
  );
  const subida = useRef(new Animated.Value(0)).current;
  const [alturaTeclado, setAlturaTeclado] = useState(0);
  /** Longe do fim da conversa (lendo mensagens antigas). */
  const [longe, setLonge] = useState(false);
  const longeRef = useRef(false);
  /** Mensagens que chegaram enquanto a pessoa lia mais para cima. */
  const [novasAbaixo, setNovasAbaixo] = useState<string[]>([]);
  /** A mais nova delas que me marca, para o botão "@" levar até ela. */
  const [mencaoAbaixo, setMencaoAbaixo] = useState<string | null>(null);
  // O painel do "+" tem a altura do último teclado: um entra exatamente no lugar do outro, sem a conversa
  // mexer na troca. Antes de abrir o teclado alguma vez, usa a altura comum do teclado do aparelho.
  const [alturaPainel, setAlturaPainel] = useState(Platform.OS === 'ios' ? 291 + insets.bottom : 300);
  const tecladoAberto = useRef(false);
  // iPhone: a faixa do gesto fica atrás do teclado e sobra o mesmo respiro de cima dos botões.
  // Android: a tela já termina acima da barra de navegação, que o teclado também cobre.
  const folgaDoTeclado = Platform.OS === 'ios' ? Math.max(insets.bottom, 8) - 8 : insets.bottom;
  const alturaDoPainelNaTela = Platform.OS === 'android' ? Math.max(alturaPainel - folgaDoTeclado, 0) : alturaPainel;
  /** Quanto a conversa está erguida agora (teclado ou painel). */
  const subidaAtual = useRef(0);
  const moverRef = useRef<(altura: number, duracao: number) => void>(() => {});
  useEffect(() => {
    const eventos = Platform.OS === 'ios' ? Keyboard : controleDoTeclado?.KeyboardEvents;
    if (!eventos) return;
    const mover = (altura: number, duracao: number) => {
      // iPhone: a faixa do gesto fica atrás do teclado e sobra o mesmo respiro de cima dos botões.
      // Android: a tela já termina acima da barra de navegação, que o teclado também cobre.
      const folga = folgaDoTeclado;
      const sobe = altura ? Math.max(0, altura - folga) : 0;
      subidaAtual.current = sobe;
      Animated.timing(subida, {
        toValue: -sobe,
        duration: duracao || 250,
        easing: Easing.bezier(0.17, 0.59, 0.4, 0.77),
        useNativeDriver: true,
        // O respiro da lista só muda depois: redesenhar a tela agora atrasaria a subida.
      }).start(({ finished }) => finished && setAlturaTeclado(sobe));
    };
    moverRef.current = mover;
    // A biblioteca do Android entrega a altura direto; o React Native, dentro de `endCoordinates`.
    const abriu = eventos.addListener('keyboardWillShow', (e: any) => {
      const altura = e.endCoordinates?.height ?? e.height;
      tecladoAberto.current = true;
      // Teclado físico (iPad, Bluetooth) mostra só uma faixa: o painel não encolhe para ela.
      if (altura >= 200) setAlturaPainel(altura);
      mover(altura, e.duration);
    });
    const fechou = eventos.addListener('keyboardWillHide', (e: any) => {
      tecladoAberto.current = false;
      // Teclado saindo para o painel entrar: a conversa continua onde está.
      if (!anexandoRef.current) mover(0, e.duration);
    });
    return () => {
      abriu.remove();
      fechou.remove();
    };
  }, [insets.bottom, subida]);
  // Ao trocar para o teclado, o painel fica um pouco mais por baixo dele, para não abrir um buraco enquanto sobe.
  const [painelMontado, setPainelMontado] = useState(false);
  useEffect(() => {
    if (painelAberto) {
      setPainelMontado(true);
      return;
    }
    const t = setTimeout(() => setPainelMontado(false), 450);
    return () => clearTimeout(t);
  }, [painelAberto]);
  useEffect(() => {
    anexandoRef.current = painelAberto;
    if (tecladoAberto.current) return; // quem move é o teclado
    if (painelAberto) moverRef.current(alturaPainel, 250);
    // Fechou para digitar: o teclado que vem sobe a conversa; senão, ela desce.
    else if (!campoTexto.current?.isFocused()) moverRef.current(0, 250);
  }, [painelAberto, alturaPainel]);
  const datinha = useRef<DataFlutuanteRef>(null);
  // A data flutuante faz o papel da data do dia depois que ela passa por trás do vidro: nunca aparecem
  // as duas iguais, e a do dia seguinte empurra a anterior. Para isso guardamos onde cada mensagem fica.
  const posicoes = useRef(new Map<string, { y: number; altura: number }>()).current;
  const naTela = useRef<ChatMessage[]>([]);
  const Celula = useRef(({
    item,
    onLayout,
    children,
    ...resto
  }: {
    item: ChatMessage;
    onLayout?: (e: LayoutChangeEvent) => void;
    children?: React.ReactNode;
  }) => (
    <View
      {...resto}
      onLayout={(e) => {
        onLayout?.(e);
        posicoes.set(item.id, { y: e.nativeEvent.layout.y, altura: e.nativeEvent.layout.height });
      }}
    >
      {children}
    </View>
  )).current;
  const aoVer = useRef<NonNullable<React.ComponentProps<typeof FlatList>['onViewableItemsChanged']>>(({ viewableItems }) => {
    naTela.current = viewableItems.map((v) => v.item as ChatMessage);
  }).current;
  const aoRolar = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = e.nativeEvent;
    // A lista é invertida: y = 0 é o fim da conversa. Longe dele aparece o botão de descer.
    const agoraLonge = contentOffset.y > 400;
    if (agoraLonge !== longeRef.current) {
      longeRef.current = agoraLonge;
      setLonge(agoraLonge);
    }
    // Voltou para o fim: as novas já foram vistas.
    if (contentOffset.y < 80 && (novasAbaixo.length || mencaoAbaixo)) {
      setNovasAbaixo([]);
      setMencaoAbaixo(null);
    }
    // Distância do alto de cada mensagem até o alto da tela (a lista é invertida).
    const topoNaTela = (p: { y: number; altura: number }) =>
      contentOffset.y + layoutMeasurement.height - alturaTeclado - (p.y + p.altura);
    let noAlto: ChatMessage | null = null; // a que cruza a borda do vidro
    let maisBaixa = -Infinity;
    let empurrao = 0;
    for (const m of naTela.current) {
      const p = posicoes.get(m.id);
      if (!p) continue;
      const topo = topoNaTela(p);
      if (topo <= alturaTopo) {
        if (topo > maisBaixa) {
          noAlto = m;
          maisBaixa = topo;
        }
      } else if (topo - alturaTopo < PASSO_DA_DATA) {
        // Começo de um dia chegando perto do vidro: empurra a data do anterior para cima.
        const i = mensagens.findIndex((x) => x.id === m.id);
        const anterior = mensagens[i + 1];
        if (!anterior || new Date(anterior.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) {
          empurrao = topo - alturaTopo - PASSO_DA_DATA;
        }
      }
    }
    datinha.current?.definir(noAlto?.createdAt ?? '', empurrao);
  };
  // Lendo mais para cima e chegam mensagens: o botão de descer conta quantas e mostra "@" se me marcaram.
  const maisNova = useRef<string | undefined>(undefined);
  useEffect(() => {
    const anterior = maisNova.current;
    maisNova.current = mensagens[0]?.id;
    if (!anterior || !longeRef.current) return;
    const i = mensagens.findIndex((m) => m.id === anterior);
    if (i <= 0) return;
    const chegaram = mensagens.slice(0, i).filter((m) => m.senderId !== userId && !ehSistema(m));
    if (!chegaram.length) return;
    setNovasAbaixo((antes) => [...new Set([...antes, ...chegaram.map((m) => m.id)])]);
    const marcou = chegaram.find((m) => !m.deletedAt && mencionaMim(m.content, user?.name));
    if (marcou) setMencaoAbaixo(marcou.id);
  }, [mensagens]);

  // Até 3 fixadas, da mais antiga para a mais nova. Servidor antigo manda só uma.
  const fixadas = useMemo(() => {
    const lista = (conversa?.pinnedMessages ?? []).map((p) => p.message).filter((x) => x && !x.deletedAt);
    if (lista.length || conversa?.pinnedMessages) return lista;
    return conversa?.pinnedMessage && !conversa.pinnedMessage.deletedAt ? [conversa.pinnedMessage] : [];
  }, [conversa?.pinnedMessages, conversa?.pinnedMessage]);
  const chaveFixadas = fixadas.map((x) => x.id).join(',');
  // A barra começa pela mais nova; cada toque leva até ela e passa para a anterior.
  const [fixadaVista, setFixadaVista] = useState(0);
  useEffect(() => setFixadaVista(Math.max(0, fixadas.length - 1)), [chaveFixadas]);
  const fixada = fixadas[Math.min(fixadaVista, fixadas.length - 1)];
  const estaFixada = (id: string) => fixadas.some((x) => x.id === id);
  // Fecha a tela de dados antes de abrir a próxima janela.
  const depoisDaqui = (acao: () => void) => {
    setFolha(null);
    depoisDeFechar(acao);
  };
  /** Ações do "segurar a mensagem": as principais e as que ficam em "Mais...". */
  const acoesDa = (m: ChatMessage) => {
    const itens: ItemDaMensagem[] = [];
    const mais: ItemDaMensagem[] = [];
    const apagarItem = { icon: Trash2, label: 'Apagar', perigo: true, onPress: depoisDoMenu(apagar) };
    if (m.deletedAt) return { itens: [apagarItem], mais };

    const minha = m.senderId === userId;
    const temTexto = Boolean(textoVisivel(m.content)) && !m.extra;
    itens.push({ icon: Reply, label: 'Responder', onPress: depoisDoMenu(responderA) });
    if (grupo && !minha && !ehGennecy(m.sender)) {
      itens.push({ icon: MessageCircle, label: 'Falar em particular', onPress: depoisDoMenu((x) => conversarCom(x.senderId)) });
    }
    const comum = !ehSistema(m);
    if (comum) {
      itens.push({
        icon: Forward,
        label: 'Encaminhar',
        onPress: depoisDoMenu((x) => {
          setAEncaminhar(x.id);
          setFolha('encaminhar');
        }),
      });
    }
    if (temTexto) {
      itens.push({
        icon: Share2,
        label: 'Copiar ou enviar',
        onPress: depoisDoMenu((x) => void Share.share({ message: x.content })),
      });
    }
    itens.push(apagarItem);

    for (const a of m.attachments) {
      mais.push({ icon: Download, label: `Salvar ${a.fileName}`, onPress: depoisDoMenu(() => void baixar(a)) });
    }
    if (comum) {
      mais.push({ icon: ListTodo, label: 'Criar tarefa', onPress: depoisDoMenu(setATarefa) });
      mais.push({ icon: AlarmClock, label: 'Lembrar depois', onPress: depoisDoMenu(setALembrar) });
    }
    const favorita = Boolean(m.favorites?.length);
    mais.push({
      icon: favorita ? StarOff : Star,
      label: favorita ? 'Desfavoritar' : 'Favoritar',
      onPress: depoisDoMenu((x) => void acao(() => chatApi.favoritar(x.id, !favorita), 'Erro ao favoritar')),
    });
    const presa = estaFixada(m.id);
    mais.push({
      icon: presa ? PinOff : Pin,
      label: presa ? 'Desafixar' : 'Fixar',
      onPress: depoisDoMenu((x) => {
        if (presa) return void acao(() => chatApi.desafixar(chatId, x.id), 'Erro ao desafixar');
        const fixarEsta = () => void acao(() => chatApi.fixar(chatId, x.id), 'Erro ao fixar');
        if (fixadas.length < MAXIMO_DE_FIXADAS) return fixarEsta();
        Alert.alert(
          'Substituir a fixada mais antiga?',
          `Dá para fixar até ${MAXIMO_DE_FIXADAS} mensagens. A nova entra no lugar da que foi fixada há mais tempo.`,
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Fixar', onPress: fixarEsta },
          ],
        );
      }),
    });
    if (minha && temTexto && Date.now() - +new Date(m.createdAt) <= QUINZE_MINUTOS) {
      mais.push({
        icon: Pencil,
        label: 'Editar',
        onPress: depoisDoMenu((x) => {
          limparCampo();
          setEditando(x);
          setTexto(x.content);
          campoTexto.current?.focus();
        }),
      });
    }
    if (minha) mais.push({ icon: Info, label: 'Dados da mensagem', onPress: depoisDoMenu(verDados) });
    return { itens, mais };
  };
  // "Digitando…" no lugar do subtítulo.
  const digitando = textoDeEscrevendo(
    escrevendo[chatId],
    (id) => conversa?.participants?.find((p) => p.userId === id)?.user.name,
    grupo,
  );
  const daLista = conversas.find((c) => c.id === chatId);
  const silenciada = estaSilenciada(daLista);
  const soAdmins =
    conversa?.chatType === 'GROUP' &&
    Boolean(conversa.onlyAdminsSend) &&
    !conversa.participants?.some((p) => p.userId === userId && p.isAdmin);
  // Enquanto grava, quem está na conversa vê "gravando áudio…".
  useEffect(() => {
    if (!gravando) return;
    avisar(chatId, 'recording');
    const repetir = setInterval(() => avisar(chatId, 'recording'), 3_500);
    return () => {
      clearInterval(repetir);
      avisar(chatId, 'stop');
    };
  }, [gravando, chatId, avisar]);
  const corResposta = !editando && respondendo ? coresDaCitacao(respondendo.sender, userId, isDark).cor : colors.primary;
  const podeEnviar = Boolean(texto.trim() || (anexos.length && !editando));
  const topPad = insets.top + 6;
  const comCamera = !editando && !podeEnviar;
  const camera = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(camera, { toValue: comCamera ? 1 : 0, duration: 190, useNativeDriver: false }).start();
  }, [comCamera, camera]);
  // Campo vazio: o botão grava. Escreveu (ou anexou): vira enviar.
  const comMicrofone = !editando && !podeEnviar;
  const gravar = () => {
    setPainel(false);
    pararAudio();
    if (gravacaoDisponivel) setGravando(true);
    else showAppToast({ type: 'info', text1: 'Atualize o app para gravar áudio.' });
  };
  const enviarAudio = async (audio: ArquivoLocal) => {
    enviarNaHora('', [audio]);
    setRespondendo(null);
  };

  // A lista é invertida: a mensagem de antes fica no índice seguinte.
  const posicaoNaLista = useCallback(
    (item: ChatMessage, index: number) => {
      const anterior = mensagens[index + 1];
      const novoDia = !anterior || new Date(anterior.createdAt).toDateString() !== new Date(item.createdAt).toDateString();
      // Canto "com ponta" só na primeira da sequência. Ligação é balão como os outros; só avisos centralizados quebram o grupo.
      const comecaSequencia =
        novoDia || anterior.senderId !== item.senderId || (ehSistema(anterior) && !lerLigacao(anterior.content));
      return { novoDia, comecaSequencia };
    },
    [mensagens],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ChatMessage; index: number }) => {
      const { novoDia, comecaSequencia } = posicaoNaLista(item, index);
      const minha = item.senderId === userId;
      return (
        <Mensagem
          comPonta={comecaSequencia}
          mensagem={item}
          minha={minha}
          meuId={userId}
          novoDia={novoDia}
          mostrarNome={grupo && !minha && comecaSequencia}
          fixada={chaveFixadas.split(',').includes(item.id)}
          destacada={destacada === item.id || apontada === item.id}
          corDestaque={`${cores.minha.fundo}cc`}
          cores={minha ? cores.minha : cores.deles}
          onMenu={abrirMenu}
          onArrastar={responderA}
          onDados={verDados}
          onAnexo={abrirAnexo}
          onResponder={responder}
          onConversar={conversarCom}
          onPessoa={verPessoa}
          onCitada={verOriginal}
          detalhes={avisoAberto === item.id}
          onDetalhes={verAviso}
        />
      );
    },
    [posicaoNaLista, userId, grupo, chaveFixadas, destacada, cores, abrirMenu, responderA, verDados, abrirAnexo, responder, conversarCom, verPessoa, apontada, verOriginal, avisoAberto, verAviso],
  );

  const indiceDoAlvo = alvo ? mensagens.findIndex((x) => x.id === alvo.m.id) : -1;
  const alvoNaSequencia = indiceDoAlvo < 0 || posicaoNaLista(alvo!.m, indiceDoAlvo).comecaSequencia;

  return (
    <View style={styles.cheio} onTouchStart={fecharAviso}>
      <View style={styles.cheio}>
      {/* Cabeçalho: mesmo vidro e botões do topo da tela inicial */}
      <View style={styles.barra} onLayout={(e) => setAlturaTopo(e.nativeEvent.layout.height)}>
        {Platform.OS === 'ios' ? (
          <BlurView
            intensity={55}
            tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(17,24,39,0.92)' : 'rgba(255,255,255,0.92)' }]}
          />
        )}
        <View style={[styles.topo, { paddingTop: topPad }]}>
          {pesquisa !== null ? (
            <TopoDaBusca valor={pesquisa} onMudar={setPesquisa} onFechar={() => setPesquisa(null)} />
          ) : (
          <>
          <HeaderIconButton onPress={() => navigation.goBack()} accessibilityLabel="Voltar">
            <ArrowLeft size={22} color={colors.text} strokeWidth={2.2} />
          </HeaderIconButton>
          {conversa ? (
            <TouchableOpacity
              style={styles.pessoa}
              activeOpacity={0.7}
              onPress={() => setFolha('grupo')}
              accessibilityLabel={grupo ? 'Dados do grupo' : 'Dados do usuário'}
            >
              <ChatAvatar
                uri={fotoDaConversa(conversa, userId)}
                grupo={grupo}
                size={44}
                online={estaOnline(outraPessoa(conversa, userId))}
              />
              <View style={styles.cresce}>
                <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={1}>
                  {nomeDaConversa(conversa, userId)}
                </Text>
                <Text style={[styles.subtitulo, { color: digitando ? colors.primary : colors.textSecondary }]} numberOfLines={1}>
                  {digitando ?? subtituloDaConversa(conversa, userId)}
                </Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.cresce} />
          )}
          {/* Ligar. As opções da conversa ficam nos dados, tocando no nome. */}
          {conversa?.chatType === 'DIRECT' || conversa?.chatType === 'GROUP' ? (
            <View style={[styles.ligar, Platform.OS === 'ios' && styles.ligarSombra]}>
              {Platform.OS === 'ios' ? <GlassBlur radius={22} /> : null}
              <TouchableOpacity style={styles.ligarBotao} onPress={() => telefonar(true)} accessibilityLabel="Chamada de vídeo">
                <Video size={23} color={colors.text} strokeWidth={1.9} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.ligarBotao} onPress={() => telefonar(false)} accessibilityLabel="Ligação de voz">
                <Phone size={20} color={colors.text} strokeWidth={1.9} />
              </TouchableOpacity>
              {/* No grupo o menu continua à mão, junto dos botões de ligar. */}
              {grupo ? (
                <TouchableOpacity style={styles.ligarBotao} onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
                  <MoreVertical size={20} color={colors.text} strokeWidth={2.1} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <HeaderIconButton onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
              <MoreVertical size={21} color={colors.text} strokeWidth={2.1} />
            </HeaderIconButton>
          )}
          </>
          )}
        </View>

        {grupo || topicos.length ? (
          <View style={[styles.topicos, { borderTopColor: linha }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topicosLinha}>
              <Chip label="Todas" ativo={!topico} onPress={() => setTopico(null)} />
              {topicos.map((t) => (
                <Chip
                  key={t.id}
                  label={t.title}
                  ativo={topico === t.id}
                  onPress={() => setTopico(t.id)}
                  onLongPress={() => setTopicosAbertos({ tela: 'opcoes', topico: t })}
                />
              ))}
              <TouchableOpacity style={styles.novoTopico} onPress={() => setTopicosAbertos({ tela: 'novo' })} accessibilityLabel="Novo tópico">
                <Plus size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </ScrollView>
          </View>
        ) : null}

        {conversa?.chatType === 'GROUP' && pesquisa === null ? (
          <FaixaDaChamada
            chatId={chatId}
            nomeDoGrupo={nomeDaConversa(conversa, userId)}
            pessoas={[conversa.initiator, conversa.recipient, ...(conversa.participants ?? []).map((x) => x.user)].flatMap((x) =>
              x ? [x] : [],
            )}
            meuId={userId}
            corDoTexto={colors.text}
            corDoApoio={colors.textSecondary}
            corDaLinha={linha}
            escuro={isDark}
          />
        ) : null}

        {fixada ? (
          // Tocar leva até a mensagem e mostra a próxima fixada; segurar oferece desafixar esta.
          <TouchableOpacity
            style={[styles.fixada, { borderTopColor: linha }]}
            activeOpacity={0.7}
            accessibilityLabel={fixadas.length > 1 ? `Mensagem fixada ${fixadas.indexOf(fixada) + 1} de ${fixadas.length}` : 'Mensagem fixada'}
            onPress={() => {
              irPara(fixada.id);
              if (fixadas.length > 1) setFixadaVista((i) => (Math.min(i, fixadas.length - 1) - 1 + fixadas.length) % fixadas.length);
            }}
            onLongPress={() =>
              Alert.alert('Desafixar mensagem?', undefined, [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Desafixar', onPress: () => void acao(() => chatApi.desafixar(chatId, fixada.id), 'Erro ao desafixar') },
              ])
            }
          >
            {/* Com 2 ou 3 fixadas: trilho fino na borda esquerda, um pedaço por fixada; o escuro é a que está aparecendo. */}
            {fixadas.length > 1 ? (
              <View style={styles.fixadaMarcas}>
                {fixadas.map((x) => (
                  <View
                    key={x.id}
                    style={[
                      styles.fixadaMarca,
                      {
                        backgroundColor:
                          x.id === fixada.id ? colors.text : isDark ? 'rgba(255,255,255,0.32)' : 'rgba(15,23,42,0.22)',
                      },
                    ]}
                  />
                ))}
              </View>
            ) : null}
            <View style={[styles.fixadaIcone, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.06)' }]}>
              <Pin size={16} color={colors.textSecondary} strokeWidth={2.2} />
            </View>
            <Resumo texto={resumoDaMensagem(fixada)} style={[styles.cresce, styles.fixadaTexto, { color: colors.text }]} numberOfLines={1} />
          </TouchableOpacity>
        ) : null}
        <View style={[styles.fio, { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)' }]} />
      </View>

      <DataFlutuante ref={datinha} topo={alturaTopo} />

      <Animated.View style={[styles.cheio, { transform: [{ translateY: subida }] }]}>
      {/* Mensagens */}
      <View style={styles.cheio}>
        <FundoDaConversa tema={tema} />
        {consulta.isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: alturaTopo + 40 }} />
        ) : consulta.isError && !conversa ? (
          <Text style={[styles.falha, { color: colors.textSecondary, marginTop: alturaTopo + 40 }]}>Não foi possível carregar a conversa.</Text>
        ) : !mensagens.length ? null : (
          <FlatList
            ref={lista}
            inverted
            data={mensagens}
            keyExtractor={(m) => m.id}
            renderItem={renderItem}
            onViewableItemsChanged={aoVer}
            CellRendererComponent={Celula}
            onScroll={aoRolar}
            scrollEventThrottle={16}
            onScrollBeginDrag={() => {
              setPainel(false);
              datinha.current?.mostrar();
            }}
            onScrollEndDrag={() => datinha.current?.esconder()}
            onMomentumScrollBegin={() => datinha.current?.mostrar()}
            onMomentumScrollEnd={() => datinha.current?.esconder()}
            contentContainerStyle={[styles.mensagens, { paddingBottom: alturaTopo + alturaTeclado + 8, paddingTop: alturaRodape + 8 }]}
            scrollIndicatorInsets={{ bottom: alturaTopo + alturaTeclado, top: alturaRodape }}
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

      {/* Descer até o fim: com o número de mensagens novas e o "@" quando me marcaram, como no WhatsApp. */}
      {longe || mencaoAbaixo ? (
        <View style={[styles.descerCaixa, { bottom: alturaRodape + 12 }]} pointerEvents="box-none">
          {mencaoAbaixo ? (
            <TouchableOpacity
              style={styles.descer}
              activeOpacity={0.8}
              onPress={() => {
                const id = mencaoAbaixo;
                setMencaoAbaixo(null);
                irPara(id);
              }}
              accessibilityLabel="Ir para a mensagem em que você foi mencionado"
            >
              <GlassBlur white glassOnIos radius={22} />
              <Text style={[styles.descerArroba, { color: colors.primary }]}>@</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.descer}
            activeOpacity={0.8}
            onPress={() => {
              setNovasAbaixo([]);
              setMencaoAbaixo(null);
              lista.current?.scrollToOffset({ offset: 0, animated: true });
            }}
            accessibilityLabel={
              novasAbaixo.length
                ? `${novasAbaixo.length} ${novasAbaixo.length === 1 ? 'mensagem nova' : 'mensagens novas'}. Ir para o fim`
                : 'Ir para o fim da conversa'
            }
          >
            <GlassBlur white glassOnIos radius={22} />
            <ChevronDown size={24} color={colors.text} />
            {novasAbaixo.length ? (
              <View style={[styles.descerContador, { backgroundColor: colors.primary }]}>
                <Text style={styles.descerContadorTexto}>{novasAbaixo.length > 99 ? '99+' : novasAbaixo.length}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Campo de digitação */}
      <View
        onLayout={(e) => setAlturaRodape(e.nativeEvent.layout.height)}
        style={[
          styles.rodape,
          {
            borderTopColor:
              Platform.OS !== 'ios' ? 'transparent' : isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)',
            paddingBottom: Platform.OS === 'ios' ? Math.max(insets.bottom, 8) : 8,
          },
        ]}
      >
        {Platform.OS === 'ios' ? (
          <BlurView
            intensity={55}
            tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
            style={StyleSheet.absoluteFill}
          />
        ) : null /* Android: sem fundo; o campo e os botões ficam soltos sobre a conversa. */}
        {sugestoes.map((u) => (
          <LinhaPessoa
            key={u.id}
            nome={u.name}
            foto={u.foto}
            onPress={() => setTexto((t) => t.replace(/@[^\s@]*$/, `@${apelidoDeMencao(u.name)} `))}
          />
        ))}

        {respondendo || editando ? (
          <View style={[styles.contexto, { borderLeftColor: corResposta }]}>
            <View style={styles.cresce}>
              <Text style={[styles.contextoTitulo, { color: corResposta }]}>
                {editando ? 'Editando mensagem' : respondendo?.senderId === userId ? 'Você' : respondendo?.sender?.name}
              </Text>
              <Resumo texto={resumoDaMensagem((editando ?? respondendo)!)} style={{ color: colors.textSecondary }} numberOfLines={1} />
            </View>
            <TouchableOpacity
              hitSlop={10}
              accessibilityLabel="Fechar"
              onPress={() => (editando ? limparCampo() : setRespondendo(null))}
            >
              <X size={24} color={colors.text} strokeWidth={2} />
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

        {pesquisa !== null ? (
          <RodapeDaBusca
            total={resultados.length}
            atual={achado}
            procurando={Boolean(pesquisa.trim())}
            onIr={setAchado}
            onData={irParaData}
          />
        ) : buscandoEmoji ? (
          // Busca de emoji: o teclado sobe por cima do painel e o campo fica logo acima dele.
          <BuscaDeEmoji
            onEscolher={escolherEmoji}
            onFechar={() => {
              setBuscandoEmoji(false);
              Keyboard.dismiss();
            }}
          />
        ) : gravando ? (
          <Gravando onEnviar={enviarAudio} onFechar={() => setGravando(false)} />
        ) : soAdmins ? (
          <Text style={[styles.aviso, { color: colors.textSecondary }]}>Só administradores podem enviar mensagens neste grupo.</Text>
        ) : (
        <View style={styles.composer}>
          {!editando ? (
            <HeaderIconButton fundoNoAndroid onPress={alternarPainel} accessibilityLabel={anexando ? 'Teclado' : 'Anexar'}>
              {anexando ? (
                <IconeTeclado size={23} color={colors.text} strokeWidth={2} />
              ) : (
                <Plus size={24} color={colors.text} strokeWidth={2} />
              )}
            </HeaderIconButton>
          ) : null}
          <View style={styles.caixa}>
            <GlassBlur radius={22} />
            <TextInput
              ref={campoTexto}
              onFocus={() => setPainel(false)}
              style={[styles.entrada, { color: colors.text }]}
              onChangeText={escrever}
              placeholder="Mensagem"
              placeholderTextColor={colors.textSecondary}
              multiline
              maxLength={5000}
            >
              {/* O texto vai como filhos (e não em "value") para a menção já sair colorida enquanto digita. */}
              <Text>
                {separarMencoes(texto).map((parte, i) =>
                  i % 2 === 1 ? (
                    <Text key={i} style={{ color: isDark ? '#f87171' : colors.primary, fontWeight: '700' }}>
                      {parte}
                    </Text>
                  ) : (
                    parte
                  ),
                )}
              </Text>
            </TextInput>
            <TouchableOpacity
              style={styles.botaoCampo}
              // Emojis no lugar do teclado; com eles abertos, o mesmo botão volta para o teclado.
              onPress={() => trocarPainel('emojis')}
              accessibilityLabel={painelTipo === 'emojis' ? 'Teclado' : 'Emojis'}
            >
              {painelTipo === 'emojis' ? (
                <IconeTeclado size={22} color={colors.textSecondary} strokeWidth={2} />
              ) : (
                <Smile size={22} color={colors.textSecondary} />
              )}
            </TouchableOpacity>
          </View>
          {/* Digitando, a câmera dá lugar ao texto. */}
          <Animated.View
            pointerEvents={comCamera ? 'auto' : 'none'}
            style={{
              width: camera.interpolate({ inputRange: [0, 1], outputRange: [0, 44] }),
              // Sem largura, também some o espaço entre os botões.
              marginLeft: camera.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }),
              opacity: camera,
              transform: [{ scale: camera.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
              alignItems: 'center',
            }}
          >
            <HeaderIconButton fundoNoAndroid onPress={() => void anexar('camera')} accessibilityLabel="Câmera">
              <Camera size={22} color={colors.text} strokeWidth={2} />
            </HeaderIconButton>
          </Animated.View>
          <CreateListButton
            onPress={() => {
              if (enviando) return;
              if (comMicrofone) gravar();
              else void enviar();
            }}
            accessibilityLabel={comMicrofone ? 'Gravar áudio' : editando ? 'Salvar edição' : 'Enviar'}
          >
            {enviando ? (
              <ActivityIndicator color="#fff" />
            ) : comMicrofone ? (
              <Mic size={22} color="#fff" strokeWidth={2.2} />
            ) : (
              <Send size={20} color="#fff" />
            )}
          </CreateListButton>
        </View>
        )}
      </View>
      </Animated.View>

      {/* Painel do "+": fica logo abaixo do rodapé, no lugar e na altura do teclado, e anda junto com a
          conversa. Trocar teclado ↔ painel não mexe em mais nada da tela. */}
      {/* Só some depois de descer (gravar, editar ou buscar também fecham o painel). */}
      {painelMontado && !soAdmins ? (
        <Animated.View
          style={[
            styles.painelAnexos,
            {
              height: alturaDoPainelNaTela,
              transform: [
                {
                  // Android: a tela termina acima da barra de navegação, e a conversa sobe só o que o
                  // teclado tem acima dela. O painel ocupa exatamente isso (com a altura inteira, ele
                  // passava por cima do campo de mensagem).
                  translateY: Platform.OS === 'android'
                    ? subida.interpolate({
                        inputRange: [-alturaDoPainelNaTela - 2000, 0],
                        outputRange: [-2000, alturaDoPainelNaTela],
                      })
                    // iPhone: cobre o respiro de baixo do rodapé, como o teclado faz. No último trecho
                    // desce um pouco mais, para não sobrar uma tira dele com a conversa embaixo.
                    : subida.interpolate({
                    inputRange: [-alturaPainel - 2000, -Math.max(folgaDoTeclado, 1), 0],
                    outputRange: [
                      -folgaDoTeclado - 2000,
                      alturaPainel - folgaDoTeclado - Math.max(folgaDoTeclado, 1),
                      alturaPainel,
                    ],
                  }),
                },
              ],
            },
          ]}
        >
          {tipoDoPainel === 'emojis' ? (
            <PainelEmojis
              folga={Platform.OS === 'ios' ? insets.bottom : 4}
              recentes={emojisRecentes}
              onEscolher={escolherEmoji}
              onApagar={() => setTexto((t) => apagarUltimo(t))}
              onBuscar={() => setBuscandoEmoji(true)}
            />
          ) : (
          <PainelAnexos
            grupo={conversa?.chatType === 'GROUP'}
            folga={Platform.OS === 'ios' ? insets.bottom : 4}
            onEscolher={(origem) => {
              setPainel(false);
              if (origem === 'galeria' || origem === 'arquivo') void anexar(origem);
              else if (origem === 'agendar') setFolha('agendar');
              else setCriando(origem);
            }}
          />
          )}
        </Animated.View>
      ) : null}
      </View>

      {/* Opções da mensagem (toque e segure) */}
      {alvo ? (
        <MenuDaMensagem
          lugar={alvo}
          minha={alvo.m.senderId === userId}
          emojis={REACOES_RAPIDAS}
          reacao={minhaReacao(alvo.m)}
          onReagir={alvo.m.deletedAt ? undefined : (emoji) => reagir(alvo.m.id, emoji)}
          onMaisEmojis={depoisDoMenu((m) => setReagindo(m.id))}
          onClose={() => setAlvo(null)}
          {...acoesDa(alvo.m)}
        >
          {/* Igual ao balão da conversa (nome e ponta só no começo da sequência), senão a cópia
              fica mais alta que o lugar medido e o fim dela é cortado. */}
          <Mensagem
            comPonta={alvoNaSequencia}
            mensagem={alvo.m}
            minha={alvo.m.senderId === userId}
            meuId={userId}
            novoDia={false}
            mostrarNome={grupo && alvo.m.senderId !== userId && alvoNaSequencia}
            fixada={estaFixada(alvo.m.id)}
            cores={alvo.m.senderId === userId ? cores.minha : cores.deles}
            onMenu={() => {}}
            onAnexo={() => {}}
            onResponder={() => {}}
            onConversar={() => {}}
          />
        </MenuDaMensagem>
      ) : null}

      <MenuSuspenso
        visible={folha === 'menu'}
        onClose={() => setFolha(null)}
        itens={[
          {
            icon: Info,
            label: grupo ? 'Dados do grupo' : 'Dados do usuário',
            onPress: () => depoisDeFechar(() => setFolha('grupo')),
          },
          { icon: Search, label: 'Buscar', onPress: () => depoisDeFechar(abrirPesquisa) },
          {
            icon: silenciada ? Bell : BellOff,
            label: silenciada ? 'Reativar notificações' : 'Silenciar',
            onPress: () => depoisDeFechar(() => setFolha('silenciar')),
          },
          { icon: Star, label: 'Mensagens favoritas', onPress: () => depoisDeFechar(() => setFolha('favoritas')) },
          { icon: Palette, label: 'Tema do chat', onPress: () => depoisDeFechar(() => setFolha('tema')) },
          { icon: Eraser, label: 'Limpar conversa', perigo: true, onPress: () => depoisDeFechar(limparConversa) },
        ]}
      />

      <CriarExtra tipo={criando} enviando={enviando} onClose={() => setCriando(null)} onEnviar={enviarExtra} />
      <SilenciarSheet
        conversa={folha === 'silenciar' ? { id: chatId, mute: daLista?.mute } : null}
        onClose={() => setFolha(null)}
      />
      <AgendarSheet
        visible={folha === 'agendar'}
        onClose={() => setFolha(null)}
        chatId={chatId}
        topicId={topico ?? undefined}
        textoInicial={texto}
        onAgendada={() => {
          setTexto('');
          avisar(chatId, 'stop');
        }}
      />
      <LembrarSheet mensagem={aLembrar} onClose={() => setALembrar(null)} />
      <TarefaSheet
        mensagem={aTarefa}
        texto={aTarefa ? textoVisivel(aTarefa.content) || resumoDaMensagem(aTarefa) : ''}
        onClose={() => setATarefa(null)}
      />
      <EmojiSheet
        visible={Boolean(reagindo)}
        onClose={() => {
          setFolha(null);
          setReagindo(null);
        }}
        onEscolher={(e) => {
          if (!reagindo) return setTexto((t) => t + e);
          reagir(reagindo, e);
          setReagindo(null);
        }}
      />
      <TemaSheet visible={folha === 'tema'} onClose={() => setFolha(null)} userId={userId} chatId={chatId} />
      <MensagensSheet
        modo={folha === 'favoritas' ? folha : null}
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
      {conversa ? (
        <DadosConversa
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
          onBuscar={() => depoisDaqui(abrirPesquisa)}
          onFavoritas={() => depoisDaqui(() => setFolha('favoritas'))}
          onTema={() => depoisDaqui(() => setFolha('tema'))}
          onLimpar={() => depoisDaqui(limparConversa)}
          silenciada={silenciada}
          onSilenciar={() => depoisDaqui(() => setFolha('silenciar'))}
          totalTopicos={topicos.length}
          onTopicos={() => depoisDaqui(() => setTopicosAbertos({ tela: 'lista' }))}
          onImagem={(anexo) => depoisDaqui(() => setImagem(anexo))}
          onArquivo={(anexo) => void baixar(anexo)}
        />
      ) : null}
      <PessoaSheet
        pessoa={pessoaAberta}
        online={estaOnline(pessoaAberta)}
        onClose={() => setPessoaAberta(null)}
        onConversar={conversarCom}
        onLigar={ligarPara}
      />
      <TopicosSheet
        abertura={topicosAbertos}
        onClose={() => setTopicosAbertos(null)}
        chatId={chatId}
        topicos={topicos}
        podeExcluir={podeExcluirTopicos}
        onCriado={setTopico}
        onExcluido={(id) => setTopico((atual) => (atual === id ? null : atual))}
      />

      {/* Foto em tela cheia: a imagem ocupa tudo e os botões ficam por cima. */}
      <Modal
        visible={Boolean(imagem)}
        transparent
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setImagem(null)}
        onShow={() => setAmpliada(false)}
      >
        {/* Letras do aparelho brancas sobre o preto. */}
        <StatusBar barStyle="light-content" />
        <View style={styles.visor} onLayout={(e) => setAlturaDoVisor(e.nativeEvent.layout.height)}>
          {imagem && alturaDoVisor > 0 ? (
            // As fotos da mesma mensagem passam arrastando para o lado (quando não estão ampliadas).
            <ScrollView
              horizontal
              pagingEnabled
              scrollEnabled={!ampliada}
              showsHorizontalScrollIndicator={false}
              contentOffset={{ x: Math.max(0, indiceDaFoto) * largura, y: 0 }}
              onMomentumScrollEnd={(e) => {
                const outra = fotosDoVisor[Math.round(e.nativeEvent.contentOffset.x / largura)];
                if (outra) setImagem(outra);
              }}
            >
              {fotosDoVisor.map((foto) => (
                <FotoComZoom
                  key={foto.id}
                  uri={resolveMediaUrl(foto.fileUrl) ?? ''}
                  largura={largura}
                  altura={alturaDoVisor}
                  onAmpliar={setAmpliada}
                />
              ))}
            </ScrollView>
          ) : null}
          {fotosDoVisor.length > 1 ? (
            <View style={[styles.visorContagem, { top: insets.top + 13 }]} pointerEvents="none">
              <Text style={styles.visorContagemTexto}>
                {indiceDaFoto + 1} de {fotosDoVisor.length}
              </Text>
            </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  descerCaixa: { position: 'absolute', right: 12, alignItems: 'center', gap: 10, zIndex: 5 },
  descer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  descerArroba: { fontSize: 20, fontWeight: '800', marginTop: -2 },
  descerContador: {
    position: 'absolute',
    top: -6,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  descerContadorTexto: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  cresce: { flex: 1, minWidth: 0 },
  barra: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  fio: { height: StyleSheet.hairlineWidth },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 8 },
  pessoa: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  ligar: { flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 22, paddingHorizontal: 4 },
  ligarSombra: { shadowColor: '#000000', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  ligarBotao: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titulo: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  subtitulo: { fontSize: 12 },
  topicos: { borderTopWidth: StyleSheet.hairlineWidth },
  topicosLinha: { gap: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  novoTopico: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  fixada: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Faz parte da linha (não fica solta por cima), com a altura exata do quadradinho do pino e centralizada
  // com ele: os pedaços dividem essa altura toda (2 = metade cada), com um respiro entre eles.
  // As margens negativas a puxam para a borda e para perto do quadradinho, que fica no mesmo lugar de sempre.
  fixadaMarcas: { width: 3, height: 30, gap: 2, marginLeft: -7, marginRight: -6 },
  fixadaMarca: { flex: 1, borderRadius: 1.5 },
  fixadaIcone: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  fixadaTexto: { fontSize: 14.5 },
  mensagens: { paddingVertical: 8 },
  carregando: { marginTop: 40 },
  falha: { textAlign: 'center', marginTop: 40 },
  painelAnexos: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  rodape: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contexto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderLeftWidth: 5,
    marginTop: -8,
    marginHorizontal: -8,
    marginBottom: 8,
    paddingLeft: 14,
    paddingRight: 18,
    paddingVertical: 9,
  },
  contextoTitulo: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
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
  aviso: { textAlign: 'center', fontSize: 13.5, paddingVertical: 14, paddingHorizontal: 20 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  caixa: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 22, paddingRight: 2 },
  botaoCampo: { width: 40, height: 43, alignItems: 'center', justifyContent: 'center' },
  entrada: { flex: 1, minHeight: 43, maxHeight: 130, fontSize: 16, paddingTop: 11, paddingBottom: 11, paddingLeft: 14, paddingRight: 4 },
  visor: { flex: 1, backgroundColor: '#000' },
  visorContagem: {
    position: 'absolute',
    alignSelf: 'center',
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: 'rgba(30,30,30,0.7)',
  },
  visorContagemTexto: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  visorTopo: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  visorBotao: {
    width: 42,
    height: 42,
    borderRadius: 21,
    // Fundo escuro próprio: aparece mesmo por cima de uma foto clara.
    backgroundColor: 'rgba(30,30,30,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
