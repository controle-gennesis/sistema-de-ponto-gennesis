import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FileText, Mic, Pause, PhoneIncoming, PhoneMissed, PhoneOutgoing, Play, Video, VideoOff } from 'lucide-react-native';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import { useGuardado } from './armazenamento';
import { mudarVelocidade, tocarOuPausar, useTocando } from './tocador';
import { useTheme } from '../context/ThemeContext';
import { useLigacoes } from '../calls/CallProvider';
import { SituacaoAoVivo } from '../calls/AoVivo';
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

/** Várias fotos na mesma mensagem: duas em pé, três com uma em pé e duas empilhadas, quatro em quadrado; o conjunto é quadrado. */
export function AlbumCartao({
  fotos,
  meta,
  onPress,
  onLongPress,
}: {
  fotos: { id: string; uri: string }[];
  meta?: React.ReactNode;
  onPress: (indice: number) => void;
  onLongPress: () => void;
}) {
  const visiveis = fotos.slice(0, 4);
  // Com mais de quatro, o último quadrado conta ele e as que não aparecem.
  const escondidas = fotos.length > 4 ? fotos.length - 3 : 0;
  const medida = (i: number) =>
    fotos.length === 2 || (fotos.length === 3 && !i) ? styles.albumEmPe : styles.albumQuadrada;
  return (
    <View style={[styles.album, fotos.length === 3 && styles.albumTres]}>
      {visiveis.map((foto, i) => (
        <TouchableOpacity
          key={foto.id}
          style={medida(i)}
          activeOpacity={0.9}
          onPress={() => onPress(i)}
          onLongPress={onLongPress}
          accessibilityLabel={`Foto ${i + 1} de ${fotos.length}`}
        >
          <Image source={{ uri: foto.uri }} style={styles.albumImagem} resizeMode="cover" />
          {escondidas && i === 3 ? (
            <View style={styles.albumMais}>
              <Text style={styles.albumMaisTexto}>+{escondidas}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      ))}
      {meta ? <View style={styles.metaFoto}>{meta}</View> : null}
    </View>
  );
}

export function AudioCartao({
  anexo,
  foto,
  nome,
  chatId,
  cores,
  meta,
  onPress,
  onLongPress,
}: Base & { anexo: ChatAttachment; foto?: string | null; nome?: string | null; chatId?: string; onPress: () => void }) {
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
  const atual = useTocando();
  const deste = atual.id === anexo.id;
  const [velocidade, guardarVelocidade] = useGuardado<number>('chat-velocidade-audio', 1);
  const proximaVelocidade = () => {
    const nova = velocidade === 1 ? 1.5 : velocidade === 1.5 ? 2 : 1;
    guardarVelocidade(nova);
    mudarVelocidade(nova);
  };
  const ouvir = () => {
    if (!tocarOuPausar(anexo, resolveMediaUrl(anexo.fileUrl), velocidade, onPress, { nome, foto, chatId })) onPress();
  };
  const tempo = segundos ? `${Math.floor(Math.round(segundos) / 60)}:${String(Math.round(segundos) % 60).padStart(2, '0')}` : ' ';

  return (
    <TouchableOpacity
      style={styles.audio}
      activeOpacity={0.8}
      onPress={ouvir}
      onLongPress={onLongPress}
      accessibilityLabel="Ouvir mensagem de voz"
    >
      <View style={[styles.play, { backgroundColor: cores.destaque }]}>
        {deste && atual.tocando ? (
          <Pause size={18} color={cores.fundo} fill={cores.fundo} />
        ) : (
          <Play size={18} color={cores.fundo} fill={cores.fundo} style={styles.playIcone} />
        )}
      </View>
      <View style={styles.audioMeio}>
        <View style={styles.ondas}>
          {barras.map((altura, i) => (
            <View
              key={i}
              style={[
                styles.onda,
                { height: `${altura}%`, backgroundColor: cores.destaque },
                // O que já tocou fica cheio.
                deste && i / barras.length < atual.progresso ? styles.ouvida : null,
              ]}
            />
          ))}
        </View>
        <View style={styles.audioBaixo}>
          <Text style={[styles.menor, { color: cores.suave }]}>{tempo}</Text>
          {meta}
        </View>
      </View>
      {deste ? (
        // Enquanto toca, a foto dá lugar à velocidade.
        <TouchableOpacity style={styles.velocidade} onPress={proximaVelocidade} accessibilityLabel="Mudar velocidade">
          <Text style={[styles.velocidadeTexto, { color: cores.texto }]}>{String(velocidade).replace('.', ',')}x</Text>
        </TouchableOpacity>
      ) : (
        <View>
          <ChatAvatar uri={foto} size={44} />
          <View style={[styles.mic, { backgroundColor: selo === 'rgba(255,255,255,0.10)' ? cores.fundo : '#fff' }]}>
            <Mic size={11} color={cores.destaque} strokeWidth={2.4} />
          </View>
        </View>
      )}
    </TouchableOpacity>
  );
}

export function LigacaoCartao({
  ligacao,
  minha,
  cores,
  meta,
  onLongPress,
  quando,
  chatId,
}: Base & { ligacao: Ligacao_; minha: boolean; quando: string; chatId: string }) {
  const { caixa, selo } = useFundos();
  const { isDark } = useTheme();
  const { ligacao: emCurso } = useLigacoes();
  const video = ligacao.type === 'video';
  // Começou há um tempo e nunca teve registro de encerramento: ninguém atendeu.
  const aoVivo =
    ligacao.started && emCurso && emCurso.fase !== 'encerrada' && emCurso.callId === ligacao.callId
      ? emCurso
      : null;
  const antiga =
    ligacao.started && ligacao.mode !== 'group' && !aoVivo && Date.now() - new Date(quando).getTime() > 60_000;
  const semResposta = antiga && !ligacao.answered;
  const naoCompletou = semResposta || (!ligacao.started && ligacao.status !== 'answered');
  // Verde só na ligação que recebi e foi atendida; na minha fica a cor do tema.
  const atendidaDeOutro = !minha && !naoCompletou && (ligacao.started ? Boolean(ligacao.answered) : true);
  const Icone = naoCompletou ? (video ? VideoOff : PhoneMissed) : video ? Video : minha ? PhoneOutgoing : PhoneIncoming;
  const vermelho = isDark ? '#fca5a5' : '#dc2626';
  const titulo = `${video ? 'Videochamada' : 'Ligação de voz'}${ligacao.mode === 'group' ? ' em grupo' : ''}`;
  const situacao = semResposta
    ? 'Não atendida'
    : antiga
    ? 'Atendida'
    : ligacao.started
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
        <View style={[styles.redondo, { backgroundColor: naoCompletou ? '#dc2626' : selo }]}>
          <Icone size={18} color={naoCompletou ? '#ffffff' : atendidaDeOutro ? '#10b981' : cores.destaque} />
        </View>
        <View style={styles.cresce}>
          <Text style={[styles.titulo, { color: cores.texto }]}>{titulo}</Text>
          {aoVivo ? (
            <SituacaoAoVivo
              desde={aoVivo.fase === 'emCurso' ? aoVivo.desde : undefined}
              style={[styles.menor, styles.aoLadoDaHora, { color: '#10b981', fontWeight: '600' }]}
            />
          ) : (
            <Text
              style={[styles.menor, styles.aoLadoDaHora, { color: naoCompletou ? vermelho : cores.suave }, naoCompletou && { fontWeight: '600' }]}
              numberOfLines={1}
            >
              {situacao}
            </Text>
          )}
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
        <View style={[styles.arquivoLinha, styles.arquivoNoAlto]}>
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

/** Ver / Salvar do arquivo: linha de ponta a ponta no fim do balão, com divisória em cima (como no site). */
export function ArquivoAcoes({
  anexo,
  cores,
  onSalvar,
}: {
  anexo: ChatAttachment;
  cores: CoresDoBalao;
  onSalvar: () => void;
}) {
  const nome = nomeDoArquivo(anexo.fileName);
  const tipo = nome.includes('.') ? nome.split('.').pop()?.toUpperCase() : 'ARQUIVO';
  const pdf = tipo === 'PDF' && anexo.fileUrl ? anexo.fileUrl : null;
  const [lendo, setLendo] = useState(false);
  const fio = { borderTopColor: cores.suave };
  return (
    <View style={[styles.acoes, fio]}>
      {pdf ? (
        <TouchableOpacity style={styles.acao} activeOpacity={0.6} onPress={() => setLendo(true)}>
          <Text style={[styles.acaoTexto, { color: cores.destaque }]}>Ver</Text>
        </TouchableOpacity>
      ) : null}
      {pdf ? <View style={[styles.acaoDivisoria, { backgroundColor: cores.suave }]} /> : null}
      <TouchableOpacity style={styles.acao} activeOpacity={0.6} onPress={onSalvar}>
        <Text style={[styles.acaoTexto, { color: cores.destaque }]}>Salvar</Text>
      </TouchableOpacity>
      {pdf && lendo ? <LeitorPdf url={pdf} nome={nome} visible onClose={() => setLendo(false)} onSalvar={onSalvar} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  acoes: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 7,
    marginHorizontal: -3,
    marginBottom: -3,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    overflow: 'hidden',
  },
  acao: { flex: 1, paddingVertical: 11, alignItems: 'center', justifyContent: 'center' },
  acaoTexto: { fontSize: 14.5, fontWeight: '700' },
  acaoDivisoria: { width: StyleSheet.hairlineWidth },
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
  ouvida: { opacity: 1 },
  velocidade: { width: 44, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(127,127,127,0.25)' },
  velocidadeTexto: { fontSize: 13, fontWeight: '800' },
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
  album: { width: 252, flexDirection: 'row', flexWrap: 'wrap', gap: 3, borderRadius: 13, overflow: 'hidden' },
  albumEmPe: { width: 124.5, height: 252 },
  // Preenche de cima para baixo: a primeira ocupa a coluna e as outras duas ficam ao lado.
  albumTres: { flexDirection: 'column', height: 252 },
  albumQuadrada: { width: 124.5, height: 124.5 },
  albumImagem: { width: '100%', height: '100%' },
  albumMais: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  albumMaisTexto: { color: '#ffffff', fontSize: 28, fontWeight: '700' },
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
  arquivo: { width: 252, gap: 3 },
  arquivoCaixa: { borderRadius: 13, padding: 10 },
  arquivoLinha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  arquivoNoAlto: { alignItems: 'flex-start' },
  selo: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
