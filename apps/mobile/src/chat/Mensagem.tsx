import React, { memo } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ban, Check, CheckCheck, FileText, Mic, Pin, Star } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import {
  corDoNome,
  coresDaCitacao,
  ehAudio,
  ehImagem,
  ehSistema,
  hora,
  resumoDaMensagem,
  rotuloDoDia,
  tamanho,
  textoDeSistema,
  textoVisivel,
} from './format';
import type { CoresDoBalao } from './tema';
import type { ChatAttachment, ChatMessage } from './types';

type Props = {
  mensagem: ChatMessage;
  minha: boolean;
  meuId: string;
  /** Nome em cima do balão (grupos, primeira da sequência). */
  mostrarNome: boolean;
  /** Primeira mensagem do dia. */
  novoDia: boolean;
  fixada: boolean;
  reacao?: string;
  cores: CoresDoBalao;
  onMenu: (m: ChatMessage) => void;
  onAnexo: (a: ChatAttachment) => void;
};

/** Destaca as menções (@Nome) dentro do texto. */
function ComMencoes({ texto, cor, destaque }: { texto: string; cor: string; destaque: string }) {
  return (
    <Text style={[styles.texto, { color: cor }]}>
      {texto.split(/(@[a-zA-Z0-9À-ɏ_-]+)/g).map((parte, i) =>
        parte.startsWith('@') && parte.length > 1 ? (
          <Text key={i} style={{ color: destaque, fontWeight: '700' }}>
            {parte}
          </Text>
        ) : (
          parte
        ),
      )}
    </Text>
  );
}

function Mensagem({ mensagem: m, minha, meuId, mostrarNome, novoDia, fixada, reacao, cores, onMenu, onAnexo }: Props) {
  const { colors, isDark } = useTheme();
  const pilula = { backgroundColor: isDark ? '#1f2937' : '#ffffff' };

  const dia = novoDia ? (
    <View style={[styles.pilula, pilula]}>
      <Text style={[styles.pilulaTexto, { color: colors.textSecondary }]}>{rotuloDoDia(m.createdAt)}</Text>
    </View>
  ) : null;

  if (ehSistema(m)) {
    return (
      <View>
        {dia}
        <View style={[styles.pilula, pilula]}>
          <Text style={[styles.pilulaTexto, { color: colors.textSecondary }]}>
            {textoDeSistema(m.content)} · {hora(m.createdAt)}
          </Text>
        </View>
      </View>
    );
  }

  const apagada = Boolean(m.deletedAt);
  const texto = textoVisivel(m.content);
  const caixa = { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' };
  const citada = m.replyTo ? coresDaCitacao(m.replyTo.sender, meuId, isDark) : null;

  return (
    <View>
      {dia}
      <View style={[styles.linha, minha ? styles.direita : styles.esquerda, reacao ? styles.comReacao : null]}>
        <TouchableOpacity
          activeOpacity={0.85}
          onLongPress={() => onMenu(m)}
          delayLongPress={250}
          style={[styles.balao, { backgroundColor: cores.fundo }, minha ? styles.balaoMeu : styles.balaoDeles]}
        >
          {mostrarNome ? (
            <Text style={[styles.nome, { color: corDoNome(m.senderId, isDark) }]} numberOfLines={1}>
              {m.sender?.name}
            </Text>
          ) : null}

          {apagada ? (
            <View style={styles.apagada}>
              <Ban size={14} color={cores.suave} />
              <Text style={[styles.apagadaTexto, { color: cores.suave }]}>Mensagem apagada</Text>
            </View>
          ) : (
            <>
              {m.replyTo && citada ? (
                <View
                  style={[styles.citacao, minha ? caixa : { backgroundColor: citada.fundo }, { borderLeftColor: citada.cor }]}
                >
                  <Text style={[styles.citacaoNome, { color: citada.cor }]} numberOfLines={1}>
                    {m.replyTo.sender?.name}
                  </Text>
                  <Text style={{ color: cores.suave, fontSize: 13 }} numberOfLines={2}>
                    {resumoDaMensagem(m.replyTo)}
                  </Text>
                </View>
              ) : null}

              {m.attachments.map((a) => {
                const url = resolveMediaUrl(a.fileUrl);
                if (ehImagem(a.mimeType) && url) {
                  return (
                    <TouchableOpacity key={a.id} onPress={() => onAnexo(a)} onLongPress={() => onMenu(m)}>
                      <Image source={{ uri: url }} style={styles.imagem} resizeMode="cover" />
                    </TouchableOpacity>
                  );
                }
                const Icone = ehAudio(a.mimeType) ? Mic : FileText;
                return (
                  <TouchableOpacity
                    key={a.id}
                    style={[styles.arquivo, caixa]}
                    onPress={() => onAnexo(a)}
                    onLongPress={() => onMenu(m)}
                  >
                    <Icone size={22} color={cores.destaque} />
                    <View style={styles.cresce}>
                      <Text style={{ color: cores.texto, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>
                        {ehAudio(a.mimeType) ? 'Mensagem de voz' : a.fileName}
                      </Text>
                      <Text style={{ color: cores.suave, fontSize: 12 }}>
                        {[a.fileName.split('.').pop()?.toUpperCase(), tamanho(a.fileSize)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

              {texto ? <ComMencoes texto={texto} cor={cores.texto} destaque={cores.destaque} /> : null}
            </>
          )}

          <View style={styles.meta}>
            {fixada ? <Pin size={11} color={cores.suave} /> : null}
            {m.favorites?.length ? <Star size={11} color="#f59e0b" fill="#f59e0b" /> : null}
            {m.editedAt && !apagada ? <Text style={[styles.hora, { color: cores.suave }]}>editada</Text> : null}
            <Text style={[styles.hora, { color: cores.suave }]}>{hora(m.createdAt)}</Text>
            {minha && !apagada ? (
              m.isRead ? (
                <CheckCheck size={14} color={cores.lida} strokeWidth={2.4} />
              ) : (
                <Check size={14} color={cores.suave} strokeWidth={2.4} />
              )
            ) : null}
          </View>

          {reacao ? (
            <View style={[styles.reacao, pilula, minha ? { right: 8 } : { left: 8 }]}>
              <Text style={{ fontSize: 14 }}>{reacao}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default memo(Mensagem);

const styles = StyleSheet.create({
  pilula: {
    alignSelf: 'center',
    maxWidth: '88%',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginVertical: 6,
  },
  pilulaTexto: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  linha: { flexDirection: 'row', paddingHorizontal: 10, marginVertical: 2 },
  direita: { justifyContent: 'flex-end' },
  esquerda: { justifyContent: 'flex-start' },
  comReacao: { marginBottom: 14 },
  balao: { maxWidth: '82%', minWidth: 90, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  balaoMeu: { borderTopRightRadius: 4 },
  balaoDeles: { borderTopLeftRadius: 4 },
  nome: { fontSize: 13, fontWeight: '700', marginBottom: 5 },
  texto: { fontSize: 15.5, lineHeight: 21 },
  apagada: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  apagadaTexto: { fontSize: 14, fontStyle: 'italic' },
  citacao: { borderLeftWidth: 4, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginBottom: 5 },
  citacaoNome: { fontSize: 12, fontWeight: '700' },
  imagem: { width: 232, height: 232, borderRadius: 12, marginBottom: 4 },
  arquivo: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 232, borderRadius: 12, padding: 10, marginBottom: 4 },
  cresce: { flex: 1, minWidth: 0 },
  meta: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4, marginTop: 2 },
  hora: { fontSize: 11 },
  reacao: {
    position: 'absolute',
    bottom: -14,
    borderRadius: 12,
    paddingHorizontal: 6,
    paddingVertical: 1,
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
});
