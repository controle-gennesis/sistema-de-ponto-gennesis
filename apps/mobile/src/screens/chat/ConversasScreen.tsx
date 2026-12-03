import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CheckCheck,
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
} from 'lucide-react-native';
import { BlurView } from 'expo-blur';
import AppHeader, { HeaderIconButton } from '../../components/AppHeader';
import SheetModal from '../../components/SheetModal';
import MenuSuspenso from '../../chat/MenuSuspenso';
import CreateListButton from '../../components/CreateListButton';
import { GlassBlur } from '../../components/GlassBg';
import { useAuth } from '../../context/AuthContext';
import { chatApi, chaves } from '../../chat/api';
import { MAXIMO_FIXADAS, useFavoritas, useFixadas, useListas } from '../../chat/armazenamento';
import { showAppToast } from '../../components/AppToast';
import LinhaArrastavel from '../../chat/LinhaArrastavel';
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
  resumoDaMensagem,
  subtituloDaConversa,
} from '../../chat/format';
import type { Conversa, Ligacao } from '../../chat/types';
import { ChatAvatar, Chip, Contador, depoisDeFechar, Opcao, useCoresChat, Vazio } from '../../chat/ui';
import { ListasSheet, NovaConversaSheet } from '../../chat/folhasLista';
import TemaSheet from '../../chat/TemaSheet';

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
  const focada = useIsFocused();
  const { colors, isDark, linha } = useCoresChat();
  const { favoritas, alternarFavorita } = useFavoritas(userId);
  const { fixadas, alternarFixada } = useFixadas(userId);
  // Uma linha arrastada de cada vez.
  const [arrastada, setArrastada] = useState<string | null>(null);
  const { listas, salvarLista, excluirLista } = useListas(userId);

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
  const ligacoes = useQuery({
    queryKey: ['call-history'],
    queryFn: chatApi.ligacoes,
    enabled: verLigacoes,
    refetchInterval: focada && verLigacoes ? 15_000 : false,
  });

  // A conversa com a IA não aparece aqui, como no site.
  const conversas = useMemo(
    () => (consulta.data ?? []).filter((c) => !ehGennecy(outraPessoa(c, userId))),
    [consulta.data, userId],
  );

  const comNovas = conversas.filter((c) => naoLidas(c, userId) > 0);
  const visiveis = conversas.filter((c) => {
    if (filtro === 'naoLidas' && !naoLidas(c, userId)) return false;
    if (filtro === 'favoritas' && !favoritas.includes(c.id)) return false;
    if (filtro === 'grupos' && !ehGrupo(c)) return false;
    if (filtro.startsWith('lista:') && !listas.find((l) => `lista:${l.id}` === filtro)?.chatIds.includes(c.id)) {
      return false;
    }
    return combina(nomeDaConversa(c, userId), busca);
  });

  // As fixadas sobem; o resto continua na ordem da última mensagem.
  const ordenadas = [...visiveis].sort((a, b) => Number(fixadas.includes(b.id)) - Number(fixadas.includes(a.id)));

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

  const abrir = (chatId: string) => navigation.navigate('ChatConversa', { chatId });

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

  const semConversas = busca.trim()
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
  const inicioDaLista = (
    <View style={styles.inicio}>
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
            <Chip label="Tudo" total={conversas.length} ativo={filtro === 'tudo'} onPress={() => setFiltro('tudo')} />
            <Chip label="Não lidas" total={comNovas.length} ativo={filtro === 'naoLidas'} onPress={() => setFiltro('naoLidas')} />
            <Chip label="Favoritas" total={conversas.filter((c) => favoritas.includes(c.id)).length} ativo={filtro === 'favoritas'} onPress={() => setFiltro('favoritas')} />
            <Chip label="Grupos" total={conversas.filter(ehGrupo).length} ativo={filtro === 'grupos'} onPress={() => setFiltro('grupos')} />
            {listas.map((l) => (
              <Chip key={l.id} label={l.nome} total={conversas.filter((c) => l.chatIds.includes(c.id)).length} ativo={filtro === `lista:${l.id}`} onPress={() => setFiltro(`lista:${l.id}`)} />
            ))}
            <TouchableOpacity style={styles.novaLista} onPress={() => setFolha('listas')} accessibilityLabel="Minhas listas">
              <Plus size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </ScrollView>
        </View>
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
          title={verLigacoes ? 'Ligações' : 'Chat'}
          onBack={() => navigation.goBack()}
          sideWidth={94}
          rightAction={
            <View style={styles.acoes}>
              <HeaderIconButton onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
                <MoreVertical size={22} color={colors.text} />
              </HeaderIconButton>
              {!verLigacoes ? (
                <CreateListButton onPress={() => setFolha('nova')} accessibilityLabel="Nova conversa" />
              ) : null}
            </View>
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
          extraData={[arrastada, fixadas]}
          onScrollBeginDrag={() => setArrastada(null)}
          keyExtractor={(c) => c.id}
          refreshControl={refresco}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.lista, { paddingTop: alturaTopo }]}
          ListEmptyComponent={
            consulta.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.carregando} />
            ) : consulta.isError ? (
              <Vazio icon={MessageSquare} titulo="Não foi possível carregar" texto="Puxe a tela para tentar de novo." />
            ) : (
              <Vazio icon={MessageSquare} titulo={semConversas} />
            )
          }
          renderItem={({ item: c }) => {
            const ultima = c.messages[c.messages.length - 1];
            const novas = naoLidas(c, userId);
            const minha = ultima?.senderId === userId && !ultima.isSystem && !ultima.deletedAt;
            return (
              <LinhaArrastavel
                aberta={arrastada === c.id}
                onAbrir={() => setArrastada(c.id)}
                onFechar={() => setArrastada((id) => (id === c.id ? null : id))}
                acoes={[
                  { icon: MoreHorizontal, label: 'Mais', cor: '#6b7280', onPress: () => setSelecionada(c) },
                  {
                    icon: fixadas.includes(c.id) ? PinOff : Pin,
                    label: fixadas.includes(c.id) ? 'Desafixar' : 'Fixar',
                    cor: colors.primary,
                    onPress: () => fixar(c.id),
                  },
                ]}
              >
              <TouchableOpacity
                style={styles.item}
                onPress={() => (arrastada ? setArrastada(null) : abrir(c.id))}
                onLongPress={() => setSelecionada(c)}
                activeOpacity={0.7}
              >
                <ChatAvatar uri={fotoDaConversa(c, userId)} grupo={ehGrupo(c)} size={56} />
                <View style={[styles.corpo, { borderBottomColor: linha }]}>
                  <View style={styles.topo}>
                    <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                      {nomeDaConversa(c, userId)}
                    </Text>
                    {favoritas.includes(c.id) ? <Star size={13} color="#f59e0b" fill="#f59e0b" /> : null}
                    {c.lastMessageAt ? (
                      <Text style={[styles.data, { color: novas ? colors.primary : colors.textSecondary }]}>
                        {dataDaLista(c.lastMessageAt)}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.baixo}>
                    {minha ? <CheckCheck size={15} color={ultima.isRead ? '#0ea5e9' : colors.textSecondary} /> : null}
                    {ultima?.deletedAt ? <Ban size={13} color={colors.textSecondary} /> : null}
                    <Text
                      style={[styles.previa, { color: novas ? colors.text : colors.textSecondary }, novas ? styles.negrito : null]}
                      numberOfLines={1}
                    >
                      {ultima ? resumoDaMensagem(ultima) : subtituloDaConversa(c, userId)}
                    </Text>
                    {fixadas.includes(c.id) ? <Pin size={14} color={colors.textSecondary} fill={colors.textSecondary} /> : null}
                    <Contador total={novas} />
                  </View>
                </View>
              </TouchableOpacity>
              </LinhaArrastavel>
            );
          }}
        />
      )}

      <MenuSuspenso
        visible={folha === 'menu'}
        onClose={() => setFolha(null)}
        itens={[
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
        ]}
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
            <View style={[styles.cartaoMais, { backgroundColor: isDark ? '#1f2937' : colors.background }]}>
            <Opcao
              icon={fixadas.includes(selecionada.id) ? PinOff : Pin}
              label={fixadas.includes(selecionada.id) ? 'Desafixar conversa' : 'Fixar conversa'}
              onPress={() => {
                const { id } = selecionada;
                setSelecionada(null);
                // O aviso só aparece depois que a folha sai da tela.
                depoisDeFechar(() => fixar(id));
              }}
            />
            <Opcao
              icon={Info}
              label={ehGrupo(selecionada) ? 'Dados do grupo' : 'Dados do usuário'}
              onPress={() => {
                const chatId = selecionada.id;
                setSelecionada(null);
                depoisDeFechar(() => navigation.navigate('ChatConversa', { chatId, dados: true }));
              }}
            />
            <Opcao
              icon={favoritas.includes(selecionada.id) ? StarOff : Star}
              label={favoritas.includes(selecionada.id) ? 'Remover das favoritas' : 'Favoritar conversa'}
              onPress={() => {
                alternarFavorita(selecionada.id);
                setSelecionada(null);
              }}
            />
            {listas.map((l) => {
              const dentro = l.chatIds.includes(selecionada.id);
              return (
                <Opcao
                  key={l.id}
                  icon={ListPlus}
                  label={`${dentro ? 'Tirar de' : 'Adicionar a'} ${l.nome}`}
                  onPress={() => {
                    salvarLista({
                      ...l,
                      chatIds: dentro ? l.chatIds.filter((i) => i !== selecionada.id) : [...l.chatIds, selecionada.id],
                    });
                    setSelecionada(null);
                  }}
                />
              );
            })}
            <Opcao
              icon={Eraser}
              label="Limpar conversa"
              onPress={() => {
                const { id } = selecionada;
                setSelecionada(null);
                depoisDeFechar(() =>
                  confirmar('Limpar conversa?', 'As mensagens somem só para você.', 'Limpar', () => chatApi.limpar(id), 'Erro ao limpar'),
                );
              }}
            />
            </View>
            {ehGrupo(selecionada) ? (
              <View style={[styles.cartaoMais, { backgroundColor: isDark ? '#1f2937' : colors.background }]}>
              <Opcao
                icon={LogOut}
                label="Sair do grupo"
                perigo
                onPress={() => {
                  const { id } = selecionada;
                  setSelecionada(null);
                  depoisDeFechar(() =>
                    confirmar(
                      'Sair do grupo?',
                      'Você deixa de receber as mensagens deste grupo.',
                      'Sair',
                      () => chatApi.sairDoGrupo(id),
                      'Erro ao sair do grupo',
                    ),
                  );
                }}
              />
              </View>
            ) : null}
          </>
        ) : null}
      </SheetModal>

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
  tela: { flex: 1 },
  cabecalho: { paddingHorizontal: 16, paddingTop: 4 },
  busca: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14 },
  buscaTexto: { flex: 1, fontSize: 15, paddingVertical: Platform.OS === 'ios' ? 12 : 8 },
  filtros: { gap: 8, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  novaLista: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  lista: { paddingBottom: 32 },
  inicio: { paddingBottom: 4 },
  topoFixo: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  fio: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  carregando: { marginTop: 40 },
  cartaoMais: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4, marginBottom: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
  corpo: { flex: 1, minWidth: 0, paddingVertical: 13, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nome: { flex: 1, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  data: { fontSize: 12, fontWeight: '500' },
  baixo: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3, minHeight: 20 },
  previa: { flex: 1, fontSize: 14 },
  negrito: { fontWeight: '600' },
  acoes: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
