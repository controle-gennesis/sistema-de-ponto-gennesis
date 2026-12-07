import React from 'react';
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { chatApi } from './api';
import type { CoresDoBalao } from './tema';

export const primeiroLink = (texto: string) => /https?:\/\/[^\s<>"']+/i.exec(texto)?.[0].replace(/[).,;!?]+$/, '');

/** Cartão com título, descrição e imagem do primeiro link da mensagem. */
export function PreviaDeLink({ url, cores, onLongPress }: { url: string; cores: CoresDoBalao; onLongPress: () => void }) {
  const { data } = useQuery({
    queryKey: ['chat', 'previa', url],
    queryFn: () => chatApi.previaDoLink(url),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (!data) return null;
  return (
    <TouchableOpacity
      style={styles.previa}
      activeOpacity={0.8}
      onPress={() => void Linking.openURL(url).catch(() => {})}
      onLongPress={onLongPress}
    >
      {data.image ? <Image source={{ uri: data.image }} style={styles.imagem} resizeMode="cover" /> : null}
      <View style={styles.corpo}>
        <Text style={[styles.titulo, { color: cores.texto }]} numberOfLines={2}>
          {data.title}
        </Text>
        {data.description ? (
          <Text style={[styles.menor, { color: cores.suave }]} numberOfLines={2}>
            {data.description}
          </Text>
        ) : null}
        <Text style={[styles.menor, { color: cores.suave }]} numberOfLines={1}>
          {data.site}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  previa: { width: 252, borderRadius: 13, overflow: 'hidden', backgroundColor: 'rgba(127,127,127,0.14)', marginBottom: 5 },
  imagem: { width: '100%', height: 130 },
  corpo: { padding: 9, gap: 2 },
  titulo: { fontSize: 14, fontWeight: '700' },
  menor: { fontSize: 12 },
});
