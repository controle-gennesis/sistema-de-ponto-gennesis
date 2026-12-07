import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { chatApi } from './api';
import { dataDaLista, nomeDaConversa, textoVisivel } from './format';
import type { Conversa } from './types';
import { useCoresChat } from './ui';

/** Mensagens que têm o que foi pesquisado, de todas as conversas. */
export default function ResultadosDaBusca({
  busca,
  conversas,
  userId,
  onAbrir,
}: {
  busca: string;
  conversas: Conversa[];
  userId: string;
  onAbrir: (chatId: string, messageId: string) => void;
}) {
  const { colors, linha } = useCoresChat();
  const [termo, setTermo] = useState('');
  useEffect(() => {
    const espera = setTimeout(() => setTermo(busca.trim()), 350);
    return () => clearTimeout(espera);
  }, [busca]);
  const { data = [], isFetching } = useQuery({
    queryKey: ['chat', 'busca', termo],
    queryFn: () => chatApi.buscar(termo),
    enabled: termo.length >= 2,
  });

  if (busca.trim().length < 2) return null;
  return (
    <View>
      <Text style={[styles.titulo, { color: colors.textSecondary }]}>Mensagens</Text>
      {isFetching && !data.length ? <ActivityIndicator color={colors.primary} /> : null}
      {!isFetching && termo && !data.length ? (
        <Text style={[styles.vazio, { color: colors.textSecondary }]}>Nenhuma mensagem encontrada</Text>
      ) : null}
      {data.map((r) => {
        const conversa = conversas.find((c) => c.id === r.chatId);
        const quem = r.sender?.id === userId ? 'Você' : r.sender?.name?.split(' ')[0];
        return (
          <TouchableOpacity
            key={r.id}
            style={[styles.item, { borderBottomColor: linha }]}
            onPress={() => onAbrir(r.chatId, r.id)}
            activeOpacity={0.7}
          >
            <View style={styles.topo}>
              <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                {conversa ? nomeDaConversa(conversa, userId) : (r.sender?.name ?? 'Conversa')}
              </Text>
              <Text style={[styles.data, { color: colors.textSecondary }]}>{dataDaLista(r.createdAt)}</Text>
            </View>
            <Text style={[styles.trecho, { color: colors.textSecondary }]} numberOfLines={2}>
              {quem ? `${quem}: ` : ''}
              {textoVisivel(r.content) || r.attachments[0]?.fileName || 'Anexo'}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  titulo: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  vazio: { fontSize: 14, paddingHorizontal: 16, paddingVertical: 8 },
  item: { paddingVertical: 11, marginHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nome: { flex: 1, fontSize: 15, fontWeight: '700' },
  data: { fontSize: 12 },
  trecho: { fontSize: 14, marginTop: 2 },
});
