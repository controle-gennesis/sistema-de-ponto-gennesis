import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CheckCheck,
  ListPlus,
  MessageSquare,
  MoreVertical,
  Palette,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Star,
  StarOff,
  Video,
} from 'lucide-react-native';
import AppHeader, { HeaderIconButton } from '../../components/AppHeader';
import SheetModal from '../../components/SheetModal';
import { useAuth } from '../../context/AuthContext';
import { chatApi, chaves } from '../../chat/api';
import { useFavoritas, useListas } from '../../chat/armazenamento';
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
import { CampoBusca, ChatAvatar, Chip, Contador, depoisDeFechar, Opcao, useCoresChat, Vazio } from '../../chat/ui';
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
  const { colors, linha, painel } = useCoresChat();
  const { favoritas, alternarFavorita } = useFavoritas(userId);
  const { listas, salvarLista, excluirLista } = useListas(userId);

  const [verLigacoes, setVerLigacoes] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('tudo');
  const [folha, setFolha] = useState<Folha>(null);
  const [selecionada, setSelecionada] = useState<Conversa | null>(null);
  const [puxando, setPuxando] = useState(false);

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

  const refresco = <RefreshControl refreshing={puxando} onRefresh={() => void atualizar()} tintColor={colors.primary} />;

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

  return (
    <View style={styles.tela}>
      <AppHeader
        showBack
        title={verLigacoes ? 'Ligações' : 'Chat'}
        onBack={() => navigation.goBack()}
        rightAction={
          <HeaderIconButton onPress={() => setFolha('menu')} accessibilityLabel="Mais opções">
            <MoreVertical size={22} color={colors.text} />
          </HeaderIconButton>
        }
      />

      <View style={styles.cabecalho}>
        <View style={styles.cresce}>
          <CampoBusca value={busca} onChangeText={setBusca} placeholder={verLigacoes ? 'Buscar ligação...' : 'Buscar conversa...'} />
        </View>
        <TouchableOpacity
          style={[styles.botao, { backgroundColor: painel, borderColor: linha }]}
          onPress={() => {
            setBusca('');
            setVerLigacoes((v) => !v);
          }}
          accessibilityLabel={verLigacoes ? 'Voltar às conversas' : 'Ligações'}
        >
          {verLigacoes ? <MessageSquare size={20} color={colors.text} /> : <Phone size={20} color={colors.text} />}
        </TouchableOpacity>
      </View>

      {!verLigacoes ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtros}>
            <Chip label="Tudo" ativo={filtro === 'tudo'} onPress={() => setFiltro('tudo')} />
            <Chip label="Não lidas" total={comNovas.length} ativo={filtro === 'naoLidas'} onPress={() => setFiltro('naoLidas')} />
            <Chip label="Favoritas" ativo={filtro === 'favoritas'} onPress={() => setFiltro('favoritas')} />
            <Chip label="Grupos" total={comNovas.filter(ehGrupo).length} ativo={filtro === 'grupos'} onPress={() => setFiltro('grupos')} />
            {listas.map((l) => (
              <Chip key={l.id} label={l.nome} ativo={filtro === `lista:${l.id}`} onPress={() => setFiltro(`lista:${l.id}`)} />
            ))}
            <TouchableOpacity style={styles.novaLista} onPress={() => setFolha('listas')} accessibilityLabel="Minhas listas">
              <Plus size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </ScrollView>
        </View>
      ) : null}

      {verLigacoes ? (
        <FlatList
          data={linhasDeLigacao}
          keyExtractor={(l) => l.ligacao.id}
          refreshControl={refresco}
          contentContainerStyle={styles.lista}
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
                <ChatAvatar uri={fotoDaConversa(conversa, userId)} grupo={ehGrupo(conversa)} size={50} />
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
        <FlatList
          data={visiveis}
          keyExtractor={(c) => c.id}
          refreshControl={refresco}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.lista}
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
              <TouchableOpacity
                style={styles.item}
                onPress={() => abrir(c.id)}
                onLongPress={() => setSelecionada(c)}
                activeOpacity={0.7}
              >
                <ChatAvatar uri={fotoDaConversa(c, userId)} grupo={ehGrupo(c)} size={50} />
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
                    <Contador total={novas} />
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {!verLigacoes ? (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: colors.primary }]}
          onPress={() => setFolha('nova')}
          accessibilityLabel="Nova conversa"
        >
          <Plus size={26} color="#fff" />
        </TouchableOpacity>
      ) : null}

      <SheetModal visible={folha === 'menu'} onClose={() => setFolha(null)} title="Opções">
        <Opcao
          icon={Pencil}
          label="Minhas listas"
          onPress={() => {
            setFolha(null);
            depoisDeFechar(() => setFolha('listas'));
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
      </SheetModal>

      <SheetModal
        visible={Boolean(selecionada)}
        onClose={() => setSelecionada(null)}
        title={selecionada ? nomeDaConversa(selecionada, userId) : ''}
      >
        {selecionada ? (
          <>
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
  cresce: { flex: 1 },
  cabecalho: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 4 },
  botao: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  filtros: { gap: 8, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  novaLista: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  lista: { paddingTop: 4, paddingBottom: 96 },
  carregando: { marginTop: 40 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 },
  corpo: { flex: 1, minWidth: 0, paddingVertical: 13, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nome: { flex: 1, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  data: { fontSize: 12, fontWeight: '500' },
  baixo: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3, minHeight: 20 },
  previa: { flex: 1, fontSize: 14 },
  negrito: { fontWeight: '600' },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 22,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
});
