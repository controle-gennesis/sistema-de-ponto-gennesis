import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FileText, Mic, PhoneIncoming, PhoneMissed, PhoneOutgoing, Play, Video } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { duracao, nomeDoArquivo, tamanho, type Ligacao_ } from './format';
import { chatApi } from './api';
import type { CoresDoBalao } from './tema';
import type { ChatAttachment } from './types';
import { ChatAvatar } from './ui';
import { LeitorPdf, PdfPrevia } from './pdf';

/** Os cartões dos balões, no mesmo desenho do chat do site. */

type Base = {
  cores: CoresDoBalao;
  /** Hora e tiques, dentro do próprio cartão. */
  meta?: React.ReactNode;
  onLongPress: () => void;
};

function useFundos() {
  const { isDark } = useTheme();
  return {
    caixa: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)',
    selo: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)',
    linha: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
  };
}

/** Foto do balão, na proporção dela (sem deixar esticar demais), com a hora por cima. */
export function FotoCartao({
  uri,
  meta,
  onPress,
  onLongPress,
}: {
  uri: string;
  meta?: React.ReactNode;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const [proporcao, setProporcao] = useState(1);
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={onPress} onLongPress={onLongPress}>
      <Image
        source={{ uri }}
        style={[styles.foto, { aspectRatio: proporcao }]}
        resizeMode="cover"
        onLoad={(e) => {
          const { width, height } = e.nativeEvent.source ?? {};
          if (width && height) setProporcao(Math.min(1.8, Math.max(0.75, width / height)));
        }}
      />
      {meta ? <View style={styles.metaFoto}>{meta}</View> : null}
    </TouchableOpacity>
  );
}

export function AudioCartao({
  anexo,
  foto,
  cores,
  meta,
  onPress,
  onLongPress,
}: Base & { anexo: ChatAttachment; foto?: string | null; onPress: () => void }) {
  const { selo } = useFundos();
  const barras = useMemo(() => {
    let h = 7;
    for (const ch of anexo.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return Array.from({ length: 30 }, () => {
      h = (h * 1664525 + 1013904223) >>> 0;
      return 25 + ((h >>> 8) % 75);
    });
  }, [anexo.id]);
  const url = anexo.fileUrl ?? '';
  const medida = useQuery({
    queryKey: ['chat', 'duracao-audio', anexo.id],
    queryFn: () => chatApi.duracaoDoAudio(url),
    enabled: Boolean(url),
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
  });
  const segundos = medida.data?.segundos;
  const tempo = segundos ? `${Math.floor(Math.round(segundos) / 60)}:${String(Math.round(segundos) % 60).padStart(2, '0')}` : ' ';

  return (
    <TouchableOpacity
      style={styles.audio}
      activeOpacity={0.8}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel="Ouvir mensagem de voz"
    >
      <View style={[styles.play, { backgroundColor: cores.destaque }]}>
        <Play size={18} color={cores.fundo} fill={cores.fundo} style={styles.playIcone} />
      </View>
      <View style={styles.audioMeio}>
        <View style={styles.ondas}>
          {barras.map((altura, i) => (
            <View key={i} style={[styles.onda, { height: `${altura}%`, backgroundColor: cores.destaque }]} />
          ))}
        </View>
        <View style={styles.audioBaixo}>
          <Text style={[styles.menor, { color: cores.suave }]}>{tempo}</Text>
          {meta}
        </View>
      </View>
      <View>
        <ChatAvatar uri={foto} size={44} />
        <View style={[styles.mic, { backgroundColor: selo === 'rgba(255,255,255,0.10)' ? cores.fundo : '#fff' }]}>
          <Mic size={11} color={cores.destaque} strokeWidth={2.4} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function LigacaoCartao({ ligacao, minha, cores, meta, onLongPress }: Base & { ligacao: Ligacao_; minha: boolean }) {
  const { caixa, selo } = useFundos();
  const video = ligacao.type === 'video';
  const naoCompletou = !ligacao.started && ligacao.status !== 'answered';
  const Icone = video ? Video : naoCompletou ? PhoneMissed : minha ? PhoneOutgoing : PhoneIncoming;
  const titulo = `${video ? 'Videochamada' : 'Ligação de voz'}${ligacao.mode === 'group' ? ' em grupo' : ''}`;
  const situacao = ligacao.started
    ? ligacao.mode === 'group' && !minha
      ? `Iniciada por ${ligacao.initiatorName || 'alguém'}`
      : 'Iniciada'
    : ligacao.status === 'missed'
      ? 'Não atendida'
      : ligacao.status === 'rejected'
        ? 'Recusada'
        : ligacao.status === 'cancelled'
          ? 'Cancelada'
          : duracao(ligacao.durationSec ?? 0);

  return (
    <TouchableOpacity activeOpacity={0.85} onLongPress={onLongPress} style={[styles.ligacao, { backgroundColor: caixa }]}>
      <View style={styles.ligacaoLinha}>
        <View style={[styles.redondo, { backgroundColor: selo }]}>
          <Icone size={18} color={cores.destaque} />
        </View>
        <View style={styles.cresce}>
          <Text style={[styles.titulo, { color: cores.texto }]}>{titulo}</Text>
          <Text style={[styles.menor, styles.aoLadoDaHora, { color: cores.suave }]} numberOfLines={1}>
            {situacao}
          </Text>
        </View>
      </View>
      <View style={styles.metaCanto}>{meta}</View>
    </TouchableOpacity>
  );
}

export function ArquivoCartao({
  anexo,
  cores,
  meta,
  onSalvar,
  onLongPress,
}: Base & { anexo: ChatAttachment; onSalvar: () => void }) {
  const { caixa, selo } = useFundos();
  const nome = nomeDoArquivo(anexo.fileName);
  const tipo = nome.includes('.') ? nome.split('.').pop()?.toUpperCase() : 'ARQUIVO';
  const url = anexo.fileUrl;
  const pdf = tipo === 'PDF' && url ? url : null;
  const [lendo, setLendo] = useState(false);
  // PDF abre no leitor do app; os outros vão para o menu do celular, que salva ou abre.
  const abrir = () => (pdf ? setLendo(true) : onSalvar());

  return (
    <View style={styles.arquivo}>
      {pdf && (anexo.fileSize ?? 0) <= 15 * 1024 * 1024 ? (
        <PdfPrevia url={pdf} onPress={abrir} onLongPress={onLongPress} />
      ) : null}
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={abrir}
        onLongPress={onLongPress}
        style={[styles.arquivoCaixa, { backgroundColor: caixa }]}
      >
        <View style={styles.arquivoLinha}>
          <View style={[styles.selo, { backgroundColor: selo }]}>
            <FileText size={20} color={cores.destaque} />
          </View>
          <View style={styles.cresce}>
            <Text style={[styles.titulo, { color: cores.texto }]} numberOfLines={2}>
              {nome}
            </Text>
            <Text style={[styles.menor, meta ? styles.aoLadoDaHora : null, { color: cores.suave }]} numberOfLines={1}>
              {[tipo, tamanho(anexo.fileSize)].filter(Boolean).join(' • ')}
            </Text>
          </View>
        </View>
        {meta ? <View style={styles.metaCanto}>{meta}</View> : null}
      </TouchableOpacity>
      {pdf && lendo ? (
        <LeitorPdf url={pdf} nome={nome} visible onClose={() => setLendo(false)} onSalvar={onSalvar} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cresce: { flex: 1, minWidth: 0 },
  titulo: { fontSize: 14.5, fontWeight: '700' },
  menor: { fontSize: 12, marginTop: 1 },
  metaCanto: { position: 'absolute', right: 8, bottom: 4 },
  aoLadoDaHora: { paddingRight: 52 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 9, width: 256, height: 54 },
  audioMeio: { flex: 1, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center' },
  play: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  playIcone: { marginLeft: 2 },
  ondas: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 24 },
  onda: { flex: 1, borderRadius: 2, opacity: 0.55 },
  audioBaixo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 1 },
  mic: {
    position: 'absolute',
    left: -4,
    bottom: -2,
    width: 19,
    height: 19,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  foto: { width: 252, borderRadius: 13 },
  metaFoto: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    borderRadius: 9,
    paddingHorizontal: 6,
    paddingBottom: 2,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  ligacao: { width: 252, borderRadius: 12, padding: 10 },
  ligacaoLinha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  redondo: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  arquivo: { width: 252 },
  arquivoCaixa: { borderRadius: 12, padding: 10 },
  arquivoLinha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selo: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
