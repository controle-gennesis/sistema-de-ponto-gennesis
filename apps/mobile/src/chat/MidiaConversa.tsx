import React, { useRef, useState } from 'react';
import {
  Animated,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, FileText, Link2, Mic, Video } from 'lucide-react-native';
import { HeaderIconButton } from '../components/AppHeader';
import { GlassBlur } from '../components/GlassBg';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import { chatApi } from './api';
import { dataDaLista, ehImagem, nomeDoArquivo, tamanho, textoVisivel } from './format';
import type { ChatAttachment, ChatMessage } from './types';

type Aba = 'midia' | 'links' | 'docs';
type Anexo = ChatAttachment & { em: string };

const VAO = 3;
const MESES = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const ehVideo = (a: ChatAttachment) => Boolean(a.mimeType?.startsWith('video/'));
const ehSom = (a: ChatAttachment) => Boolean(a.mimeType?.startsWith('audio/'));
const ehMidia = (a: ChatAttachment) => ehImagem(a.mimeType) || ehVideo(a) || ehSom(a);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Separa o que foi trocado na conversa (mais antigo primeiro). */
export function separarMidia(mensagens: ChatMessage[]) {
  const vivas = mensagens.filter((m) => !m.deletedAt);
  const anexos: Anexo[] = vivas.flatMap((m) => m.attachments.map((a) => ({ ...a, em: m.createdAt })));
  const midia = anexos.filter(ehMidia);
  const docs = anexos.filter((a) => !ehMidia(a)).reverse();
  const links = vivas
    .flatMap((m) => (textoVisivel(m.content).match(/https?:\/\/[^\s]+/g) ?? []).map((url) => ({ url, em: m.createdAt })))
    .reverse();
  return { midia, docs, links, total: anexos.length + links.length };
}

function Som({ anexo }: { anexo: Anexo }) {
  const { colors } = useTheme();
  const medida = useQuery({
    queryKey: ['chat', 'duracao-audio', anexo.id],
    queryFn: () => chatApi.duracaoDoAudio(anexo.fileUrl ?? ''),
    enabled: Boolean(anexo.fileUrl),
    staleTime: Infinity,
  });
  const s = Math.round(medida.data?.segundos ?? 0);
  return (
    <>
      <View style={styles.ondas}>
        {[8, 14, 24, 38, 28, 44, 22, 32, 14, 8].map((h, i) => (
          <View key={i} style={[styles.onda, { height: h, backgroundColor: colors.text }]} />
        ))}
      </View>
      <View style={styles.selo}>
        <Mic size={14} color="#fff" />
        <Text style={styles.seloTexto}>{s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''}</Text>
      </View>
    </>
  );
}

/** "Mídia, links e docs" em tela cheia: grade de ponta a ponta com as abas de vidro por cima. */
export default function MidiaConversa({
  mensagens,
  onVoltar,
  onImagem,
  onArquivo,
}: {
  mensagens: ChatMessage[];
  onVoltar: () => void;
  onImagem: (a: ChatAttachment) => void;
  onArquivo: (a: ChatAttachment) => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [aba, setAba] = useState<Aba>('midia');
  const [mes, setMes] = useState('');
  const opacidade = useRef(new Animated.Value(0)).current;
  const grade = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const abriuNoFim = useRef(false);
  const { midia, docs, links } = separarMidia(mensagens);

  const lado = (width - VAO * 2) / 3;
  const topo = insets.top + 62;
  const fundo = isDark ? '#0b0f19' : '#ffffff';
  const cinza = isDark ? '#1f2937' : '#f2f2f7';

  const mostrarMes = (visivel: boolean) =>
    Animated.timing(opacidade, { toValue: visivel ? 1 : 0, duration: 180, delay: visivel ? 0 : 700, useNativeDriver: true }).start();

  // O mês é o da última linha visível.
  const aoRolar = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const linha = Math.floor((e.nativeEvent.contentOffset.y + height - topo - 90) / (lado + VAO));
    const item = midia[Math.max(0, Math.min(midia.length - 1, linha * 3))];
    if (!item) return;
    const d = new Date(item.em);
    setMes(`${MESES[d.getMonth()]} ${d.getFullYear()}`);
  };

  const contagem = [
    [midia.filter((a) => ehImagem(a.mimeType)).length, 'foto', 'fotos'] as const,
    [midia.filter(ehVideo).length, 'vídeo', 'vídeos'] as const,
    [midia.filter(ehSom).length, 'áudio', 'áudios'] as const,
  ]
    .filter(([n]) => n)
    .map(([n, um, varios]) => plural(n, um, varios))
    .join(', ');

  const vazio = <Text style={[styles.vazio, { color: colors.textSecondary }]}>Nada enviado ainda.</Text>;

  return (
    <View style={[styles.cheio, { backgroundColor: fundo }]}>
      {aba === 'midia' ? (
        <ScrollView
          ref={grade}
          onContentSizeChange={() => {
            // Abre no fim, onde estão os mais novos.
            if (!abriuNoFim.current) grade.current?.scrollToEnd({ animated: false });
            abriuNoFim.current = true;
          }}
          onScroll={aoRolar}
          scrollEventThrottle={32}
          onScrollBeginDrag={() => mostrarMes(true)}
          onScrollEndDrag={() => mostrarMes(false)}
          onMomentumScrollBegin={() => mostrarMes(true)}
          onMomentumScrollEnd={() => mostrarMes(false)}
          contentContainerStyle={{ paddingTop: topo, paddingBottom: insets.bottom + 16 }}
        >
          {!midia.length ? vazio : null}
          <View style={styles.grade}>
            {midia.map((a) => (
              <TouchableOpacity
                key={a.id}
                style={[styles.quadro, { width: lado, height: lado, backgroundColor: ehVideo(a) ? '#1f2937' : cinza }]}
                activeOpacity={0.8}
                onPress={() => (ehImagem(a.mimeType) ? onImagem(a) : onArquivo(a))}
              >
                {ehImagem(a.mimeType) ? (
                  <Image source={{ uri: resolveMediaUrl(a.fileUrl) }} style={styles.imagem} />
                ) : ehSom(a) ? (
                  <Som anexo={a} />
                ) : (
                  <View style={styles.selo}>
                    <Video size={16} color="#fff" />
                  </View>
                )}
              </TouchableOpacity>
            ))}
          </View>
          {contagem ? <Text style={[styles.contagem, { color: colors.text }]}>{contagem}</Text> : null}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ paddingTop: topo + 6, paddingHorizontal: 14, paddingBottom: insets.bottom + 16, gap: 8 }}>
          {aba === 'docs' ? (
            <>
              {!docs.length ? vazio : null}
              {docs.map((a) => (
                <TouchableOpacity key={a.id} style={[styles.linha, { backgroundColor: cinza }]} onPress={() => onArquivo(a)}>
                  <FileText size={22} color={colors.primary} />
                  <View style={styles.cheio}>
                    <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={1}>
                      {nomeDoArquivo(a.fileName)}
                    </Text>
                    <Text style={[styles.detalhe, { color: colors.textSecondary }]}>
                      {[tamanho(a.fileSize), dataDaLista(a.em)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              ))}
            </>
          ) : (
            <>
              {!links.length ? vazio : null}
              {links.map((l, i) => (
                <TouchableOpacity
                  key={`${l.url}-${i}`}
                  style={[styles.linha, { backgroundColor: cinza }]}
                  onPress={() => void Linking.openURL(l.url)}
                >
                  <Link2 size={22} color={colors.primary} />
                  <View style={styles.cheio}>
                    <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={2}>
                      {l.url}
                    </Text>
                    <Text style={[styles.detalhe, { color: colors.textSecondary }]}>{dataDaLista(l.em)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </>
          )}
        </ScrollView>
      )}

      <View style={[styles.topo, { top: insets.top + 6 }]} pointerEvents="box-none">
        <HeaderIconButton onPress={onVoltar} accessibilityLabel="Voltar">
          <ChevronLeft size={26} color={colors.text} />
        </HeaderIconButton>
        <View style={styles.abas}>
          <GlassBlur white glassOnIos radius={22} />
          {(
            [
              ['midia', 'Mídia'],
              ['links', 'Links'],
              ['docs', 'Docs'],
            ] as const
          ).map(([id, rotulo]) => (
            <TouchableOpacity
              key={id}
              style={[styles.aba, aba === id ? { backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.09)' } : null]}
              onPress={() => {
                abriuNoFim.current = false;
                setAba(id);
              }}
            >
              <Text style={[styles.abaTexto, { color: colors.text }]}>{rotulo}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.equilibrio} />
      </View>

      {aba === 'midia' && mes ? (
        <Animated.View pointerEvents="none" style={[styles.mes, { bottom: insets.bottom + 18, opacity: opacidade }]}>
          <Text style={[styles.mesTexto, { color: colors.text, backgroundColor: isDark ? '#1f2937' : '#ffffff' }]}>{mes}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1, minWidth: 0 },
  topo: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  abas: { flexDirection: 'row', height: 44, borderRadius: 22, padding: 4 },
  aba: { borderRadius: 18, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  abaTexto: { fontSize: 15.5, fontWeight: '600' },
  equilibrio: { width: 44 },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: VAO },
  quadro: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  imagem: { width: '100%', height: '100%' },
  ondas: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 12 },
  onda: { width: 3, borderRadius: 2 },
  selo: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  seloTexto: { color: '#fff', fontSize: 12.5, fontWeight: '600' },
  contagem: { textAlign: 'center', fontSize: 15, paddingTop: 18 },
  vazio: { textAlign: 'center', paddingVertical: 24 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  titulo: { fontSize: 15.5 },
  detalhe: { fontSize: 12.5, marginTop: 2 },
  mes: { position: 'absolute', right: 14 },
  mesTexto: { overflow: 'hidden', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, fontWeight: '700' },
});
