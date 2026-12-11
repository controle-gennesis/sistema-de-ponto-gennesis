import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Archive,
  ArchiveRestore,
  MailOpen,
  MessageSquareDot,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CircleCheck,
  Eraser,
  Info,
  LogOut,
  MoreHorizontal,
  ListPlus,
  MessageSquare,
  MoreVertical,
  Palette,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  StarOff,
  Video,
  X,
  Trash2,
} from 'lucide-react-native';
import { BlurView } from 'expo-blur';
import AppHeader, { HeaderIconButton } from '../../components/AppHeader';
import SheetModal from '../../components/SheetModal';
import MenuSuspenso from '../../chat/MenuSuspenso';
import CreateListButton from '../../components/CreateListButton';
import { GlassBlur } from '../../components/GlassBg';
import { useAuth } from '../../context/AuthContext';
import { chatApi, chaves } from '../../chat/api';
import { MAXIMO_FIXADAS, useApagadas, useArquivadas, useFavoritas, useFixadas, useListas, useMarcadasNaoLidas } from '../../chat/armazenamento';
import { showAppToast } from '../../components/AppToast';
import LinhaArrastavel from '../../chat/LinhaArrastavel';
import PreviaDaConversa from '../../chat/PreviaDaConversa';
import type { ItemDoMenu } from '../../chat/MenuSuspenso';
import { erro } from '../../chat/folhasLista';
import {
  combina,
  dataDaLista,
  ehGennecy,
  ehGrupo,
  fotoDaConversa,
  naoLidas,
  nomeDaConversa,
  outraPessoa,
  mencionaMim,
  resumoDaMensagem,
} from '../../chat/format';
import { useOnline } from '../../chat/presenca';
import type { Conversa, Ligacao } from '../../chat/types';
import { baixarFotosDasConversas } from '../../chat/fotos';
import { ChatAvatar, Chip, Contador, depoisDeFechar, Opcao, Opcoes, useCoresChat, Vazio } from '../../chat/ui';
import { ListasSheet, NovaConversaSheet } from '../../chat/folhasLista';
import TemaSheet from '../../chat/TemaSheet';
import Resumo from '../../chat/Resumo';
import { useLigacoes } from '../../calls/CallProvider';
import { Pontinhos } from '../../calls/AoVivo';
import { prepararFundo } from '../../chat/FundoDaConversa';
import { textoDeEscrevendo, useChatAoVivo } from '../../chat/aoVivo';
import { estaSilenciada, SilenciarSheet } from '../../chat/folhasRecursos';
import { useSincronizarPreferencias } from '../../chat/preferencias';
import ResultadosDaBusca from '../../chat/ResultadosDaBusca';

function situacao(l: Ligacao, userId: string) {
  const atendida = l.status === 'answered';
  const video = l.type === 'video';
  if (l.mode === 'group') {
    return {
      texto: atendida ? 'Ligação em grupo' : 'Ligação não atendida',
      perdida: !atendida,
      Icone: atendida ? (video ? Video : Phone) : PhoneMissed,
    };
  }
  // Nas diretas, o primeiro participante é quem ligou.
  const eu = l.participants?.[0] === userId;
  if (atendida) {
    return { texto: eu ? 'Ligação efetuada' : 'Ligação recebida', perdida: false, Icone: eu ? PhoneOutgoing : PhoneIncoming };
  }
  if (eu) {
    return { texto: l.status === 'rejected' ? 'Ligação recusada' : 'Sem resposta', perdida: false, Icone: PhoneOutgoing };
  }
  return { texto: 'Ligação perdida', perdida: true, Icone: PhoneMissed };
}

type Folha = 'nova' | 'listas' | 'menu' | 'tema' | null;

export default function ConversasScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const estaOnline = useOnline();
  const { ligacao } = useLigacoes();
  const emLigacao = ligacao && ligacao.fase !== 'encerrada' ? ligacao : null;
  useEffect(() => prepararFundo(userId), [userId]);
  useSincronizarPreferencias(userId);
  const { escrevendo } = useChatAoVivo();
  const [aSilenciar, setASilenciar] = useState<Conversa | null>(null);
  const focada = useIsFocused();
  const insets = useSafeAreaInsets();
  const { colors, isDark, linha } = useCoresChat();
  const { favoritas, alternarFavorita } = useFavoritas(userId);
  const { fixadas, alternarFixada } = useFixadas(userId);
  const { apagadas, estaApagada, apagar } = useApagadas(userId);
  // Uma linha arrastada de cada vez.
  const [arrastada, setArrastada] = useState<string | null>(null);
  const { listas, salvarLista, excluirLista } = useListas(userId);
  const { marcadasNaoLidas, marcarNaoLida, desmarcarNaoLida } = useMarcadasNaoLidas(userId);
  const { arquivadas, arquivar, desarquivar } = useArquivadas(userId);
  const verArquivadas = useRoute().name === 'ChatArquivadas';
  /** Conversas marcadas; `null` fora do modo de seleção. */
  const [marcadas, setMarcadas] = useState<string[] | null>(null);
  /** Conversa segurada na lista: mostra a prévia com o menu. */
  const [previa, setPrevia] = useState<Conversa | null>(null);
  const [maisDaSelecao, setMaisDaSelecao] = useState(false);

  const [verLigacoes, setVerLigacoes] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('tudo');
  const [folha, setFolha] = useState<Folha>(null);
  const [selecionada, setSelecionada] = useState<Conversa | null>(null);
  const [puxando, setPuxando] = useState(false);
  // O topo fica por cima da lista e ganha o vidro quando ela sobe, como no início.
  const [alturaTopo, setAlturaTopo] = useState(100);
  const rolagem = useRef(new Animated.Value(0)).current;
  const aoRolar = useRef(
    Animated.event([{ nativeEvent: { contentOffset: { y: rolagem } } }], { useNativeDriver: true }),
  ).current;
  const vidro = rolagem.interpolate({ inputRange: [0, 28], outputRange: [0, 1], extrapolate: 'clamp' });

  const consulta = useQuery({
    queryKey: chaves.lista,
    queryFn: chatApi.conversas,
    refetchInterval: focada ? 8_000 : false,
  });
  // Foto nova (conversa nova ou troca de foto) já começa a baixar assim que a lista chega.
  useEffect(() => baixarFotosDasConversas(consulta.data, userId), [consulta.data, userId]);
  const ligacoes = useQuery({
    queryKey: ['call-history'],
    queryFn: chatApi.ligacoes,
    enabled: verLigacoes,
    refetchInterval: focada && verLigacoes ? 15_000 : false,
  });

  // A conversa com a IA não aparece aqui, como no site.
  const conversas = useMemo(
    () =>
      (consulta.data ?? []).filter(
        (c) => !ehGennecy(outraPessoa(c, userId)) && !estaApagada(c.id, c.lastMessageAt),
      ),
    // `estaApagada` é nova a cada render; o que muda o resultado é `apagadas`.
    [consulta.data, userId, apagadas],
  );

  const guardadas = conversas.filter((c) => arquivadas.includes(c.id));
  const naLista = conversas.filter((c) => !arquivadas.includes(c.id));
  const temNaoLida = (c: Conversa) => naoLidas(c, userId) > 0 || marcadasNaoLidas.includes(c.id);
  const comNovas = naLista.filter(temNaoLida);
  const visiveis = (verArquivadas ? guardadas : naLista).filter((c) => {
    if (verArquivadas) return true;
    if (filtro === 'naoLidas' && !temNaoLida(c)) return false;
    if (filtro === 'favoritas' && !favoritas.includes(c.id)) return false;
    if (filtro === 'grupos' && !ehGrupo(c)) return false;
    if (filtro.startsWith('lista:') && !listas.find((l) => `lista:${l.id}` === filtro)?.chatIds.includes(c.id)) {
      return false;
    }
    return combina(nomeDaConversa(c, userId), busca);
  });

  // As fixadas sobem; o resto vai da mensagem mais nova para a mais antiga. A data vem da última
  // mensagem quando a conversa não tem a dela (ligações não a preenchiam e a conversa ia para o topo).
  const quando = (c: Conversa) => {
    const ultima = c.messages[c.messages.length - 1]?.createdAt;
    const datas = [c.lastMessageAt, ultima].filter(Boolean).map((d) => new Date(d!).getTime());
    return datas.length ? Math.max(...datas) : 0;
  };
  const ordenadas = [...visiveis].sort(
    (a, b) => Number(fixadas.includes(b.id)) - Number(fixadas.includes(a.id)) || quando(b) - quando(a),
  );

  const fixar = (chatId: string) => {
    if (!alternarFixada(chatId, conversas.map((c) => c.id))) {
      showAppToast({ type: 'info', text1: `Só dá para fixar ${MAXIMO_FIXADAS} conversas.` });
    }
  };

  const confirmar = (titulo: string, texto: string, botao: string, acao: () => Promise<unknown>, falha: string) =>
    Alert.alert(titulo, texto, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: botao,
        style: 'destructive',
        onPress: () => {
          acao()
            .then(() => consulta.refetch())
            .catch((e) => erro(e, falha));
        },
      },
    ]);

  // Ligações seguidas iguais, no mesmo dia, viram uma linha só com a contagem.
  const linhasDeLigacao: { ligacao: Ligacao; conversa: Conversa; vezes: number; chave: string }[] = [];
  for (const ligacao of ligacoes.data ?? []) {
    const conversa = conversas.find((c) => c.id === (ligacao.origemChatId || ligacao.chatId));
    if (!conversa || !combina(nomeDaConversa(conversa, userId), busca)) continue;
    const chave = [conversa.id, situacao(ligacao, userId).texto, ligacao.type, new Date(ligacao.createdAt).toDateString()].join('|');
    const anterior = linhasDeLigacao[linhasDeLigacao.length - 1];
    if (anterior?.chave === chave) anterior.vezes += 1;
    else linhasDeLigacao.push({ ligacao, conversa, vezes: 1, chave });
  }

  const abrir = (chatId: string) => {
    desmarcarNaoLida(chatId);
    navigation.navigate('ChatConversa', { chatId });
  };

  const alternarNaoLida = (c: Conversa) => {
    if (!temNaoLida(c)) return marcarNaoLida(c.id);
    desmarcarNaoLida(c.id);
    marcarComoLidas([c]);
  };

  /** Ações de uma conversa. As que abrem outra janela esperam a atual sair da tela. */
  const opcoesDaConversa = (c: Conversa): ItemDoMenu[] => [
    {
      icon: temNaoLida(c) ? MailOpen : MessageSquareDot,
      label: temNaoLida(c) ? 'Marcar como lida' : 'Marcar como não lida',
      onPress: () => alternarNaoLida(c),
    },
    {
      icon: arquivadas.includes(c.id) ? ArchiveRestore : Archive,
      label: arquivadas.includes(c.id) ? 'Desarquivar conversa' : 'Arquivar conversa',
      onPress: () => trocarArquivo([c.id]),
    },
    {
      icon: estaSilenciada(c) ? Bell : BellOff,
      label: estaSilenciada(c) ? 'Reativar notificações' : 'Silenciar conversa',
      onPress: () => depoisDeFechar(() => setASilenciar(c)),
    },
    {
      icon: favoritas.includes(c.id) ? StarOff : Star,
      label: favoritas.includes(c.id) ? 'Remover das favoritas' : 'Favoritar conversa',
      onPress: () => alternarFavorita(c.id),
    },
    {
      icon: fixadas.includes(c.id) ? PinOff : Pin,
      label: fixadas.includes(c.id) ? 'Desafixar conversa' : 'Fixar conversa',
      onPress: () => depoisDeFechar(() => fixar(c.id)),
    },
    {
      icon: Info,
      label: ehGrupo(c) ? 'Dados do grupo' : 'Dados do usuário',
      onPress: () => depoisDeFechar(() => navigation.navigate('ChatConversa', { chatId: c.id, dados: true })),
    },
    ...listas.map((l) => {
      const dentro = l.chatIds.includes(c.id);
      return {
        icon: ListPlus,
        label: `${dentro ? 'Tirar de' : 'Adicionar a'} ${l.nome}`,
        onPress: () =>
          salvarLista({ ...l, chatIds: dentro ? l.chatIds.filter((i) => i !== c.id) : [...l.chatIds, c.id] }),
      };
    }),
    {
      icon: Eraser,
      label: 'Limpar conversa',
      onPress: () =>
        depoisDeFechar(() =>
          confirmar('Limpar conversa?', 'As mensagens somem só para você.', 'Limpar', () => chatApi.limpar(c.id), 'Erro ao limpar'),
        ),
    },
    ehGrupo(c)
      ? {
          icon: LogOut,
          label: 'Sair do grupo',
          perigo: true,
          onPress: () =>
            depoisDeFechar(() =>
              confirmar(
                'Sair do grupo?',
                'Você deixa de receber as mensagens deste grupo.',
                'Sair',
                () => chatApi.sairDoGrupo(c.id),
                'Erro ao sair do grupo',
              ),
            ),
        }
      : {
          icon: Trash2,
          label: 'Apagar conversa',
          perigo: true,
          onPress: () =>
            depoisDeFechar(() =>
              confirmar(
                'Apagar conversa?',
                'As mensagens somem só para você e a conversa sai da sua lista até chegar mensagem nova.',
                'Apagar',
                async () => {
                  await chatApi.limpar(c.id);
                  if (fixadas.includes(c.id)) fixar(c.id);
                  apagar(c.id, c.lastMessageAt);
                },
                'Erro ao apagar a conversa',
              ),
            ),
        },
  ];

  const selecionando = marcadas !== null;
  const escolhidas = conversas.filter((c) => marcadas?.includes(c.id));
  const marcar = (chatId: string) =>
    setMarcadas((atuais) =>
      atuais?.includes(chatId) ? atuais.filter((i) => i !== chatId) : [...(atuais ?? []), chatId],
    );
  const concluirSelecao = () => setMarcadas(null);

  const marcarComoLidas = (alvo: Conversa[]) => {
    Promise.all(alvo.filter((c) => naoLidas(c, userId) > 0).map((c) => chatApi.marcarLida(c.id)))
      .then(() => consulta.refetch())
      .catch((e) => erro(e, 'Erro ao marcar como lidas'));
  };

  const trocarArquivo = (chatIds: string[]) => {
    if (verArquivadas) {
      desarquivar(chatIds);
      // Sem mais nenhuma arquivada, volta para a lista.
      if (guardadas.every((c) => chatIds.includes(c.id))) navigation.goBack();
      return;
    }
    // Arquivada não fica presa no topo.
    chatIds.filter((id) => fixadas.includes(id)).forEach(fixar);
    arquivar(chatIds);
  };

  // No Android, o voltar do aparelho sai da seleção antes de sair da tela.
  useEffect(() => {
    if (!focada || !selecionando) return;
    const volta = BackHandler.addEventListener('hardwareBackPress', () => {
      setMarcadas(null);
      return true;
    });
    return () => volta.remove();
  }, [focada, selecionando]);

  const atualizar = async () => {
    setPuxando(true);
    await Promise.all([consulta.refetch(), verLigacoes ? ligacoes.refetch() : null]);
    setPuxando(false);
  };

  const refresco = (
    <RefreshControl
      refreshing={puxando}
      onRefresh={() => void atualizar()}
      tintColor={colors.primary}
      progressViewOffset={alturaTopo}
    />
  );

  const semConversas = verArquivadas
    ? 'Nenhuma conversa arquivada'
    : busca.trim()
    ? 'Nenhuma conversa encontrada'
    : filtro === 'favoritas'
      ? 'Nenhuma conversa favorita'
      : filtro === 'naoLidas'
        ? 'Nenhuma conversa não lida'
        : filtro === 'grupos'
          ? 'Nenhum grupo'
          : filtro === 'tudo'
            ? 'Nenhuma conversa ainda'
            : 'Nenhuma conversa nesta lista';

  // Elemento (e não componente) para o campo de busca não perder o foco a cada letra.
  const inicioDaLista = verArquivadas ? (
    <View>
      <Text style={[styles.aviso, { color: colors.textSecondary, borderColor: linha }]}>
        Estas conversas continuam arquivadas quando chegam mensagens novas.
      </Text>
    </View>
  ) : (
    <View style={[styles.inicio, selecionando && styles.apagado]} pointerEvents={selecionando ? 'none' : 'auto'}>
      {/* Mesma barra de busca das listas. */}
      <View style={styles.cabecalho}>
        <View style={styles.busca}>
          <GlassBlur white radius={22} />
          <Search size={16} color={colors.textSecondary} strokeWidth={2} />
          <TextInput
            style={[styles.buscaTexto, { color: colors.text }]}
            placeholder="Pesquisar"
            placeholderTextColor={colors.textSecondary}
            value={busca}
            onChangeText={setBusca}
            autoCorrect={false}
            returnKeyType="search"
          />
          {busca ? (
            <TouchableOpacity onPress={() => setBusca('')} hitSlop={8} accessibilityLabel="Limpar busca">
              <X size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {!verLigacoes ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtros}>
            <Chip label="Tudo" total={naLista.length} ativo={filtro === 'tudo'} onPress={() => setFiltro('tudo')} />
            <Chip label="Não lidas" total={comNovas.length} ativo={filtro === 'naoLidas'} onPress={() => setFiltro('naoLidas')} />
            <Chip label="Favoritas" total={naLista.filter((c) => favoritas.includes(c.id)).length} ativo={filtro === 'favoritas'} onPress={() => setFiltro('favoritas')} />
            <Chip label="Grupos" total={naLista.filter(ehGrupo).length} ativo={filtro === 'grupos'} onPress={() => setFiltro('grupos')} />
            {listas.map((l) => (
              <Chip key={l.id} label={l.nome} total={naLista.filter((c) => l.chatIds.includes(c.id)).length} ativo={filtro === `lista:${l.id}`} onPress={() => setFiltro(`lista:${l.id}`)} />
            ))}
            <TouchableOpacity
              // Igual ao "+" das listas em Tarefas.
              style={[
                styles.novaLista,
                {
                  backgroundColor: isDark ? colors.card : colors.surface,
                  borderColor: isDark ? 'transparent' : 'rgba(15,23,42,0.08)',
                },
              ]}
              onPress={() => setFolha('listas')}
              accessibilityLabel="Minhas listas"
            >
              <Plus size={16} color={colors.textSecondary} strokeWidth={2.4} />
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {!verLigacoes && filtro === 'tudo' && !busca.trim() ? (
        <TouchableOpacity
          style={styles.arquivadas}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('ChatArquivadas')}
        >
          <View style={styles.arquivadasIcone}>
            <Archive size={21} color={colors.textSecondary} strokeWidth={2} />
          </View>
          <Text style={[styles.arquivadasTexto, { color: colors.textSecondary }]}>Arquivadas</Text>
          {guardadas.length ? (
            <Text style={[styles.data, { color: colors.textSecondary }]}>{guardadas.length}</Text>
          ) : null}
        </TouchableOpacity>
      ) : null}

      {/* Linha em cima da primeira, alinhada com as que separam as demais. */}
      {(verLigacoes ? linhasDeLigacao.length : ordenadas.length) ? (
        <View style={[styles.linhaDoAlto, { backgroundColor: linha }]} />
      ) : null}
    </View>
  );

  return (
    <View style={styles.tela}>
      <View style={styles.topoFixo} onLayout={(e) => setAlturaTopo(e.nativeEvent.layout.height)}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: vidro }]}>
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
          <View style={[styles.fio, { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)' }]} />
        </Animated.View>
        <AppHeader
          showBack
          title={
            selecionando && marcadas.length
              ? `${marcadas.length} ${marcadas.length === 1 ? 'selecionada' : 'selecionadas'}`
              : verArquivadas
                ? 'Arquivadas'
                : verLigacoes
                  ? 'Ligações'
                  : 'Chat'
          }
          onBack={() => navigation.goBack()}
          leftAction={
            selecionando ? (
              <CreateListButton onPress={concluirSelecao} accessibilityLabel="Concluir seleção">
                <Check size={22} color="#ffffff" strokeWidth={2.6} />
              </CreateListButton>
            ) : undefined
          }
          sideWidth={94}
          rightAction={
            selecionando ? (
              <View />
            ) : (
              <View style={styles.acoes}>
                <HeaderIconButton onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
                  <MoreVertical size={22} color={colors.text} />
                </HeaderIconButton>
                {!verLigacoes && !verArquivadas ? (
                  <CreateListButton onPress={() => setFolha('nova')} accessibilityLabel="Nova conversa" />
                ) : null}
              </View>
            )
          }
        />
      </View>

      {verLigacoes ? (
        <Animated.FlatList
          ListHeaderComponent={inicioDaLista}
          onScroll={aoRolar}
          scrollEventThrottle={16}
          scrollIndicatorInsets={{ top: alturaTopo }}
          keyboardDismissMode="on-drag"
          data={linhasDeLigacao}
          keyExtractor={(l) => l.ligacao.id}
          refreshControl={refresco}
          contentContainerStyle={[styles.lista, { paddingTop: alturaTopo }]}
          ListEmptyComponent={
            ligacoes.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.carregando} />
            ) : (
              <Vazio icon={Phone} titulo={ligacoes.isError ? 'Não foi possível carregar' : 'Nenhuma ligação ainda'} />
            )
          }
          renderItem={({ item: { ligacao, conversa, vezes } }) => {
            const { texto, perdida, Icone } = situacao(ligacao, userId);
            const cor = perdida ? colors.error : colors.textSecondary;
            return (
              <TouchableOpacity style={styles.item} onPress={() => abrir(conversa.id)} activeOpacity={0.7}>
                <ChatAvatar uri={fotoDaConversa(conversa, userId)} grupo={ehGrupo(conversa)} size={56} />
                <View style={[styles.corpo, { borderBottomColor: linha }]}>
                  <View style={styles.topo}>
                    <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                      {nomeDaConversa(conversa, userId)}
                    </Text>
                    <Text style={[styles.data, { color: colors.textSecondary }]}>{dataDaLista(ligacao.createdAt)}</Text>
                  </View>
                  <View style={styles.baixo}>
                    <Icone size={14} color={cor} />
                    <Text style={[styles.previa, { color: cor }]} numberOfLines={1}>
                      {texto}
                      {ligacao.type === 'video' ? ' · vídeo' : ''}
                      {vezes > 1 ? ` (${vezes})` : ''}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      ) : (
        <Animated.FlatList
          ListHeaderComponent={inicioDaLista}
          onScroll={aoRolar}
          scrollEventThrottle={16}
          scrollIndicatorInsets={{ top: alturaTopo }}
          keyboardDismissMode="on-drag"
          data={ordenadas}
          extraData={[arrastada, fixadas, marcadas, escrevendo, favoritas, marcadasNaoLidas]}
          ListFooterComponent={
            verArquivadas ? undefined : (
              <ResultadosDaBusca
                busca={busca}
                conversas={conversas}
                userId={userId}
                onAbrir={(chatId, mensagem) => navigation.navigate('ChatConversa', { chatId, mensagem })}
              />
            )
          }
          onScrollBeginDrag={() => setArrastada(null)}
          keyExtractor={(c) => c.id}
          refreshControl={refresco}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.lista, { paddingTop: alturaTopo }, selecionando && styles.folgaDaSelecao]}
          ListEmptyComponent={
            consulta.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.carregando} />
            ) : consulta.isError ? (
              <Vazio icon={MessageSquare} titulo="Não foi possível carregar" texto="Puxe a tela para tentar de novo." />
            ) : (
              <Vazio
                icon={verArquivadas ? Archive : MessageSquare}
                titulo={semConversas}
                texto={verArquivadas ? 'Segure uma conversa para arquivá-la.' : undefined}
              />
            )
          }
          renderItem={({ item: c }) => {
            const ultima = c.messages[c.messages.length - 1];
            const novas = naoLidas(c, userId);
            const pendente = temNaoLida(c);
            const minha = ultima?.senderId === userId && !ultima.isSystem && !ultima.deletedAt;
            const digitando = textoDeEscrevendo(
              escrevendo[c.id],
              (id) => c.participants?.find((p) => p.userId === id)?.user.name,
              ehGrupo(c),
            );
            return (
              <LinhaArrastavel
                aberta={!selecionando && arrastada === c.id}
                onAbrir={() => (selecionando ? undefined : setArrastada(c.id))}
                onFechar={() => setArrastada((id) => (id === c.id ? null : id))}
                antes={[
                  {
                    icon: pendente ? MailOpen : MessageSquareDot,
                    label: pendente ? 'Lida' : 'Não lida',
                    cor: colors.primary,
                    onPress: () => alternarNaoLida(c),
                  },
                  {
                    icon: fixadas.includes(c.id) ? PinOff : Pin,
                    label: fixadas.includes(c.id) ? 'Desafixar' : 'Fixar',
                    cor: '#6b7280',
                    onPress: () => fixar(c.id),
                  },
                ]}
                depois={[
                  { icon: MoreHorizontal, label: 'Mais', cor: '#6b7280', onPress: () => setSelecionada(c) },
                  {
                    icon: verArquivadas ? ArchiveRestore : Archive,
                    label: verArquivadas ? 'Desarquivar' : 'Arquivar',
                    cor: colors.primary,
                    onPress: () => trocarArquivo([c.id]),
                  },
                ]}
              >
              <TouchableOpacity
                style={styles.item}
                onPress={() => (selecionando ? marcar(c.id) : arrastada ? setArrastada(null) : abrir(c.id))}
                onLongPress={() => (selecionando ? marcar(c.id) : setPrevia(c))}
                activeOpacity={0.7}
                accessibilityState={selecionando ? { selected: marcadas.includes(c.id) } : undefined}
              >
                {selecionando ? (
                  <View
                    style={[
                      styles.marca,
                      { borderColor: colors.textSecondary },
                      marcadas.includes(c.id) && { backgroundColor: colors.primary, borderColor: colors.primary },
                    ]}
                  >
                    {marcadas.includes(c.id) ? <Check size={14} color="#ffffff" strokeWidth={3.5} /> : null}
                  </View>
                ) : null}
                <ChatAvatar
                  uri={fotoDaConversa(c, userId)}
                  grupo={ehGrupo(c)}
                  size={56}
                  online={estaOnline(outraPessoa(c, userId))}
                />
                <View style={[styles.corpo, { borderBottomColor: linha }]}>
                  <View style={styles.topo}>
                    <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                      {nomeDaConversa(c, userId)}
                    </Text>
                    {favoritas.includes(c.id) ? <Star size={13} color="#f59e0b" fill="#f59e0b" /> : null}
                    {c.lastMessageAt ? (
                      <Text style={[styles.data, { color: pendente ? colors.primary : colors.textSecondary }]}>
                        {dataDaLista(c.lastMessageAt)}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.baixo}>
                    {emLigacao?.chatId === c.id || digitando ? null : (
                      // Check e "apagada" vão dentro do texto: a segunda linha começa embaixo deles.
                      <Resumo
                        antes={
                          minha || ultima?.deletedAt ? (
                            <>
                              {minha ? <CheckCheck size={15} color={ultima.isRead ? '#0ea5e9' : colors.textSecondary} /> : null}
                              {ultima?.deletedAt ? <Ban size={13} color={colors.textSecondary} /> : null}
                            </>
                          ) : null
                        }
                        // Em grupo, diz quem mandou.
                        prefixo={
                          ehGrupo(c) && ultima && !ultima.isSystem && !ultima.deletedAt
                            ? `${minha ? 'Você' : (ultima.sender?.name?.trim().split(' ')[0] ?? 'Alguém')}: `
                            : ''
                        }
                        // Sem mensagem fica vazio (o setor ali parecia algo que a pessoa escreveu).
                        texto={ultima ? resumoDaMensagem(ultima) : ''}
                        style={[styles.previa, { color: novas ? colors.text : colors.textSecondary }, novas ? styles.negrito : null]}
                        // Como no WhatsApp: a última mensagem aparece em até duas linhas.
                        numberOfLines={2}
                      />
                    )}
                    {emLigacao?.chatId === c.id ? (
                      <View style={styles.aoVivo}>
                        {emLigacao.video ? <Video size={15} color="#10b981" /> : <Phone size={15} color="#10b981" />}
                        <Text style={[styles.previa, styles.aoVivoTexto]} numberOfLines={1}>
                          {emLigacao.fase === 'emCurso' ? (
                            'Em chamada'
                          ) : (
                            <>
                              {emLigacao.video ? 'Videochamada' : 'Ligação de voz'}
                              <Pontinhos />
                            </>
                          )}
                        </Text>
                      </View>
                    ) : digitando ? (
                      <Text style={[styles.previa, { color: colors.primary, fontWeight: '600' }]} numberOfLines={1}>
                        {digitando}
                      </Text>
                    ) : null}
                    {estaSilenciada(c) ? <BellOff size={14} color={colors.textSecondary} style={styles.iconeDaPrevia} /> : null}
                    {fixadas.includes(c.id) ? <Pin size={14} color={colors.textSecondary} fill={colors.textSecondary} style={styles.iconeDaPrevia} /> : null}
                    {/* Como no WhatsApp: "@" ao lado do contador quando a mensagem nova me marca. */}
                    {novas && !minha && !ultima?.deletedAt && mencionaMim(ultima?.content, user?.name) ? (
                      <View
                        style={[styles.arroba, { backgroundColor: colors.primary }]}
                        accessibilityLabel="Você foi mencionado"
                      >
                        <Text style={styles.arrobaTexto}>@</Text>
                      </View>
                    ) : null}
                    <Contador total={novas} />
                    {pendente && !novas ? <View style={[styles.bolinha, { backgroundColor: colors.primary }]} /> : null}
                  </View>
                </View>
              </TouchableOpacity>
              </LinhaArrastavel>
            );
          }}
        />
      )}

      {selecionando ? (
        <View style={[styles.barraDaSelecao, { bottom: insets.bottom + 8 }]} pointerEvents="box-none">
          <TouchableOpacity
            style={[styles.botaoDaSelecao, !marcadas.length && styles.apagado]}
            disabled={!marcadas.length}
            activeOpacity={0.7}
            onPress={() => {
              trocarArquivo(marcadas);
              concluirSelecao();
            }}
          >
            <GlassBlur white radius={22} />
            <Text style={[styles.botaoDaSelecaoTexto, { color: colors.text }]}>
              {verArquivadas ? 'Desarquivar' : 'Arquivar'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.botaoDaSelecao, styles.botaoRedondo, !marcadas.length && styles.apagado]}
            disabled={!marcadas.length}
            activeOpacity={0.7}
            onPress={() => setMaisDaSelecao(true)}
            accessibilityLabel="Mais ações"
          >
            <GlassBlur white radius={22} />
            <MoreHorizontal size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
      ) : null}

      <SheetModal
        visible={maisDaSelecao}
        onClose={() => setMaisDaSelecao(false)}
        title={`${escolhidas.length} ${escolhidas.length === 1 ? 'conversa' : 'conversas'}`}
      >
        <Opcoes>
          <Opcao
            icon={CheckCheck}
            label="Marcar como lidas"
            onPress={() => {
              setMaisDaSelecao(false);
              marcarComoLidas(escolhidas);
              concluirSelecao();
            }}
          />
          <Opcao
            icon={Star}
            label="Favoritar"
            onPress={() => {
              setMaisDaSelecao(false);
              escolhidas.filter((c) => !favoritas.includes(c.id)).forEach((c) => alternarFavorita(c.id));
              concluirSelecao();
            }}
          />
        </Opcoes>
      </SheetModal>

      <MenuSuspenso
        visible={folha === 'menu'}
        onClose={() => setFolha(null)}
        itens={[
          ...(verLigacoes
            ? []
            : [
                {
                  icon: CircleCheck,
                  label: 'Selecionar conversas',
                  onPress: () => {
                    setArrastada(null);
                    setMarcadas([]);
                  },
                },
                { icon: CheckCheck, label: 'Marcar tudo como lido', onPress: () => marcarComoLidas(verArquivadas ? guardadas : conversas) },
              ]),
          // Nas arquivadas, só o que age sobre a lista.
          ...(verArquivadas
            ? []
            : [
              {
                icon: verLigacoes ? MessageSquare : Phone,
                label: verLigacoes ? 'Voltar às conversas' : 'Ligações',
                onPress: () => {
                  setBusca('');
                  rolagem.setValue(0);
                  setVerLigacoes((v) => !v);
                },
              },
              { icon: Pencil, label: 'Minhas listas', onPress: () => depoisDeFechar(() => setFolha('listas')) },
              { icon: Palette, label: 'Tema do chat', onPress: () => depoisDeFechar(() => setFolha('tema')) },
              ]),
        ]}
      />

      <PreviaDaConversa
        conversa={previa}
        userId={userId}
        itens={previa ? opcoesDaConversa(previa) : []}
        onAbrir={abrir}
        onClose={() => setPrevia(null)}
      />

      <SheetModal
        visible={Boolean(selecionada)}
        onClose={() => setSelecionada(null)}
        title={selecionada ? nomeDaConversa(selecionada, userId) : ''}
        leading={
          selecionada ? (
            <ChatAvatar uri={fotoDaConversa(selecionada, userId)} grupo={ehGrupo(selecionada)} size={40} />
          ) : null
        }
      >
        {selecionada ? (
          <>
            <Opcoes>
              {opcoesDaConversa(selecionada).map((o) => (
                <Opcao
                  key={o.label}
                  icon={o.icon}
                  label={o.label}
                  perigo={o.perigo}
                  onPress={() => {
                    setSelecionada(null);
                    o.onPress();
                  }}
                />
              ))}
            </Opcoes>
          </>
        ) : null}
      </SheetModal>

      <SilenciarSheet conversa={aSilenciar} onClose={() => setASilenciar(null)} />
      <NovaConversaSheet visible={folha === 'nova'} onClose={() => setFolha(null)} onAbrir={abrir} />
      <ListasSheet
        visible={folha === 'listas'}
        onClose={() => setFolha(null)}
        listas={listas}
        conversas={conversas}
        userId={userId}
        onSalvar={salvarLista}
        onExcluir={(id) => {
          excluirLista(id);
          if (filtro === `lista:${id}`) setFiltro('tudo');
        }}
      />
      <TemaSheet visible={folha === 'tema'} onClose={() => setFolha(null)} userId={userId} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Marcada como não lida: o mesmo círculo do contador, só que sem número.
  bolinha: { width: 20, height: 20, borderRadius: 10 },
  arroba: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  arrobaTexto: { color: '#ffffff', fontSize: 12, fontWeight: '800', marginTop: -1 },
  tela: { flex: 1 },
  cabecalho: { paddingHorizontal: 16, paddingTop: 4 },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14 },
  buscaTexto: { flex: 1, fontSize: 15, paddingVertical: Platform.OS === 'ios' ? 12 : 8 },
  filtros: { gap: 8, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  novaLista: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lista: { paddingBottom: 32 },
  inicio: {},
  linhaDoAlto: { height: StyleSheet.hairlineWidth, marginTop: 4, marginLeft: 84 },
  topoFixo: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  fio: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  carregando: { marginTop: 40 },
  apagado: { opacity: 0.4 },
  aviso: {
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  arquivadas: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 16, minHeight: 46 },
  arquivadasIcone: { width: 56, alignItems: 'center' },
  arquivadasTexto: { flex: 1, fontSize: 16, fontWeight: '600' },
  marca: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  folgaDaSelecao: { paddingBottom: 110 },
  barraDaSelecao: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  botaoDaSelecao: { height: 44, borderRadius: 22, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  botaoRedondo: { width: 44, paddingHorizontal: 0 },
  botaoDaSelecaoTexto: { fontSize: 16, fontWeight: '600' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
  corpo: { flex: 1, minWidth: 0, paddingVertical: 13, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nome: { flex: 1, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  data: { fontSize: 12, fontWeight: '500' },
  // Em cima: com a prévia em duas linhas, os ícones e o contador ficam na altura da primeira.
  baixo: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 3, minHeight: 20 },
  previa: { flex: 1, fontSize: 14, lineHeight: 20 },
  iconeDaPrevia: { marginTop: 3 },
  aoVivo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  aoVivoTexto: { color: '#10b981', fontWeight: '600' },
  negrito: { fontWeight: '600' },
  acoes: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
