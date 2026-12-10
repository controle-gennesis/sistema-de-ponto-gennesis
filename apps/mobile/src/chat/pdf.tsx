import React from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useQuery } from '@tanstack/react-query';
import { Share, X } from 'lucide-react-native';
import { HeaderIconButton } from '../components/AppHeader';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import { chatApi } from './api';

/** Página do PDF como imagem. Guardada pelo arquivo (sem os parâmetros do link, que mudam). */
function usePagina(url: string, pagina: number, largura: number, ligado = true) {
  return useQuery({
    queryKey: ['chat-pdf', url.split('?')[0], pagina, largura],
    queryFn: () => chatApi.paginaDoPdf(url, pagina, largura),
    enabled: ligado,
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: false,
  });
}

/** O topo da primeira página, em cima do cartão do arquivo. Sem prévia, o cartão fica sozinho. */
export function PdfPrevia({ url, onPress, onLongPress }: { url: string; onPress: () => void; onLongPress: () => void }) {
  const { data, isError } = usePagina(url, 1, 600);
  if (isError) return null;
  return (
    <TouchableOpacity
      style={styles.previa}
      activeOpacity={0.9}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel="Abrir o PDF"
    >
      {data ? (
        <Image source={{ uri: data.imagem }} style={{ width: '100%', aspectRatio: data.largura / data.altura }} />
      ) : (
        <ActivityIndicator style={styles.previaCarregando} color="#9ca3af" />
      )}
    </TouchableOpacity>
  );
}

function Pagina({ url, pagina }: { url: string; pagina: number }) {
  const { data, isError } = usePagina(url, pagina, 1200);
  return (
    <View style={[styles.pagina, { aspectRatio: data ? data.largura / data.altura : 0.72 }]}>
      {data ? (
        <Image source={{ uri: data.imagem }} style={styles.cheio} resizeMode="contain" />
      ) : isError ? (
        <Text style={styles.falhaPagina}>Não foi possível carregar a página {pagina}</Text>
      ) : (
        <ActivityIndicator color="#9ca3af" />
      )}
    </View>
  );
}

/** Leitor de PDF dentro do app: as páginas uma embaixo da outra, com pinça para aproximar no iPhone. */
export function LeitorPdf({
  url,
  nome,
  visible,
  onClose,
  onSalvar,
}: {
  url: string;
  nome: string;
  visible: boolean;
  onClose: () => void;
  onSalvar: () => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const primeira = usePagina(url, 1, 1200, visible);
  const paginas = Array.from({ length: primeira.data?.paginas ?? 0 }, (_, i) => i + 1);

  const abrirFora = () => {
    const endereco = resolveMediaUrl(url);
    if (Platform.OS === 'ios' && endereco) void WebBrowser.openBrowserAsync(endereco);
    else onSalvar();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.cheio, { backgroundColor: isDark ? '#0b0f19' : '#e5e7eb' }]}>
        <View style={[styles.topo, { paddingTop: insets.top + 6, backgroundColor: isDark ? '#111827' : '#ffffff' }]}>
          <HeaderIconButton onPress={onClose} accessibilityLabel="Fechar">
            <X size={22} color={colors.text} />
          </HeaderIconButton>
          <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
            {nome}
          </Text>
          <HeaderIconButton onPress={onSalvar} accessibilityLabel="Salvar ou compartilhar">
            <Share size={20} color={colors.text} />
          </HeaderIconButton>
        </View>

        {primeira.isLoading ? (
          <ActivityIndicator style={styles.carregando} color={colors.primary} />
        ) : primeira.isError ? (
          <View style={styles.falha}>
            <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>Não foi possível mostrar o PDF aqui.</Text>
            <TouchableOpacity style={[styles.botao, { backgroundColor: colors.primary }]} onPress={abrirFora}>
              <Text style={styles.botaoTexto}>Abrir de outro jeito</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={paginas}
            keyExtractor={String}
            renderItem={({ item }) => <Pagina url={url} pagina={item} />}
            contentContainerStyle={{ padding: 8, gap: 8, paddingBottom: insets.bottom + 8 }}
            maximumZoomScale={3}
            minimumZoomScale={1}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
            windowSize={5}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1, width: '100%' },
  previa: { height: 128, borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff', marginBottom: 4 },
  previaCarregando: { marginTop: 52 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  nome: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  pagina: { width: '100%', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  falhaPagina: { color: '#6b7280', fontSize: 13 },
  carregando: { marginTop: 60 },
  falha: { marginTop: 60, paddingHorizontal: 32, alignItems: 'center', gap: 16 },
  botao: { borderRadius: 22, paddingHorizontal: 20, paddingVertical: 11 },
  botaoTexto: { color: '#fff', fontWeight: '700' },
});
