import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, CheckCheck } from 'lucide-react-native';
import { HeaderIconButton } from '../../components/AppHeader';
import { useAuth } from '../../context/AuthContext';
import { chatApi, chaves } from '../../chat/api';
import { coresDoTema, useTemaChat } from '../../chat/tema';
import FundoDaConversa from '../../chat/FundoDaConversa';
import Mensagem from '../../chat/Mensagem';
import { ChatAvatar, useCoresChat } from '../../chat/ui';
import { hora, rotuloDoDia } from '../../chat/format';

const nada = () => {};

/** "hoje 08:35", "ontem 17:10" ou "02/12/2026 09:00". */
const quandoFoi = (iso: string) => {
  const dia = rotuloDoDia(iso);
  return `${dia === 'Hoje' || dia === 'Ontem' ? dia.toLowerCase() : dia} ${hora(iso)}`;
};

/** Dados da mensagem: a própria mensagem em cima e, embaixo, quando foi enviada e quem leu. */
export default function DadosMensagemScreen() {
  const navigation = useNavigation<any>();
  const { chatId, messageId } = useRoute<RouteProp<{ d: { chatId: string; messageId: string } }, 'd'>>().params;
  const userId = useAuth().user?.id ?? '';
  const insets = useSafeAreaInsets();
  const { colors, isDark, linha } = useCoresChat();
  const { tema } = useTemaChat(userId, chatId);

  const { data: conversa } = useQuery({ queryKey: chaves.conversa(chatId), queryFn: () => chatApi.conversa(chatId) });
  const mensagem = conversa?.messages.find((m) => m.id === messageId);
  const leituras = useQuery({
    queryKey: ['chat', 'leituras', messageId],
    queryFn: () => chatApi.leituras(messageId),
    refetchInterval: 8_000,
  });

  const lidas = leituras.data?.read ?? [];
  const faltam = leituras.data?.unread ?? [];
  const direta = conversa?.chatType === 'DIRECT';
  const cartao = { backgroundColor: isDark ? '#1f2937' : '#ffffff' };

  const titulo = (icone: React.ReactNode, texto: string, valor?: string, primeira = true) => (
    <View style={[styles.linha, !primeira && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: linha }]}>
      {icone}
      <Text style={[styles.rotulo, { color: colors.text }]}>{texto}</Text>
      {valor ? <Text style={[styles.valor, { color: colors.textSecondary }]}>{valor}</Text> : null}
    </View>
  );
  const pessoa = (id: string, nome: string, foto: string | null | undefined, valor: string) => (
    <View key={id} style={[styles.linha, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: linha }]}>
      <ChatAvatar uri={foto} size={34} />
      <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
        {nome}
      </Text>
      <Text style={[styles.valor, { color: colors.textSecondary }]}>{valor}</Text>
    </View>
  );

  return (
    <View style={[styles.tela, { backgroundColor: isDark ? '#0b1120' : '#f2f2f7' }]}>
      <View style={[styles.topo, { paddingTop: insets.top + 6 }]}>
        <HeaderIconButton onPress={() => navigation.goBack()} accessibilityLabel="Voltar">
          <ArrowLeft size={22} color={colors.text} strokeWidth={2.2} />
        </HeaderIconButton>
        <Text style={[styles.cabecalho, { color: colors.text }]}>Dados da mensagem</Text>
        {/* Mesmo espaço do botão, para o título ficar no meio. */}
        <View style={styles.espelho} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        {mensagem ? (
          <View pointerEvents="none" style={[styles.conversa, { borderColor: linha }]}>
            <FundoDaConversa tema={tema} />
            <Mensagem
              mensagem={mensagem}
              minha
              meuId={userId}
              novoDia
              mostrarNome={false}
              fixada={
                conversa?.pinnedMessages
                  ? conversa.pinnedMessages.some((p) => p.messageId === mensagem.id)
                  : conversa?.pinnedMessage?.id === mensagem.id
              }
              cores={coresDoTema(tema, isDark).minha}
              onMenu={nada}
              onAnexo={nada}
              onResponder={nada}
              onConversar={nada}
            />
          </View>
        ) : null}

        {leituras.isLoading ? (
          <ActivityIndicator color={colors.primary} style={styles.carregando} />
        ) : leituras.isError || !leituras.data ? (
          <Text style={[styles.falha, { color: colors.textSecondary }]}>Não foi possível carregar.</Text>
        ) : (
          <>
            <View style={[styles.cartao, cartao]}>
              {titulo(
                <CheckCheck size={20} color="#0ea5e9" />,
                direta ? 'Lida' : 'Lida por',
                direta ? (lidas[0] ? quandoFoi(lidas[0].readAt) : '○○○') : lidas.length ? undefined : '○○○',
              )}
              {direta ? null : lidas.map((l) => pessoa(l.user.id, l.user.name, l.user.profilePhotoUrl, quandoFoi(l.readAt)))}
              {mensagem
                ? titulo(<Check size={20} color={colors.textSecondary} />, 'Enviada', quandoFoi(mensagem.createdAt), false)
                : null}
            </View>

            {!direta && faltam.length ? (
              <View style={[styles.cartao, cartao]}>
                {titulo(<CheckCheck size={20} color={colors.textSecondary} />, 'Ainda não leu')}
                {faltam.map((p) => pessoa(p.id, p.name, p.profilePhotoUrl, ''))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1 },
  topo: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8 },
  cabecalho: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700' },
  espelho: { width: 44 },
  conversa: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  carregando: { marginTop: 32 },
  falha: { textAlign: 'center', marginTop: 32 },
  cartao: { marginHorizontal: 16, marginTop: 18, borderRadius: 22, paddingHorizontal: 18 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8 },
  rotulo: { flex: 1, fontSize: 17 },
  nome: { flex: 1, fontSize: 15.5 },
  valor: { fontSize: 13.5 },
});
