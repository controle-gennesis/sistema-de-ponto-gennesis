import React, { memo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ban, Check, CheckCheck, Pin, Star } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import {
  corDoNome,
  coresDaCitacao,
  ehAudio,
  ehImagem,
  ehSistema,
  hora,
  lerLigacao,
  resumoDaMensagem,
  rotuloDoDia,
  textoDeSistema,
  textoVisivel,
} from './format';
import type { CoresDoBalao } from './tema';
import { ArquivoCartao, AudioCartao, FotoCartao, LigacaoCartao } from './cartoes';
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
  /** Resultado atual da pesquisa na conversa. */
  destacada?: boolean;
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

function Mensagem({ mensagem: m, minha, meuId, mostrarNome, novoDia, fixada, reacao, destacada, cores, onMenu, onAnexo }: Props) {
  const { colors, isDark } = useTheme();
  const pilula = { backgroundColor: isDark ? '#1f2937' : '#ffffff' };

  const dia = novoDia ? (
    <View style={[styles.pilula, pilula]}>
      <Text style={[styles.pilulaTexto, { color: colors.textSecondary }]}>{rotuloDoDia(m.createdAt)}</Text>
    </View>
  ) : null;

  const ligacao = m.deletedAt ? null : lerLigacao(m.content);

  if (ehSistema(m) && !ligacao) {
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

  const montarMeta = (cor: string, corLida: string) => (
    <View style={styles.meta}>
      {fixada ? <Pin size={11} color={cor} /> : null}
      {m.favorites?.length ? <Star size={11} color="#f59e0b" fill="#f59e0b" /> : null}
      {m.editedAt && !apagada ? <Text style={[styles.hora, { color: cor }]}>editada</Text> : null}
      <Text style={[styles.hora, { color: cor }]}>{hora(m.createdAt)}</Text>
      {minha && !apagada ? (
        m.isRead ? (
          <CheckCheck size={14} color={corLida} strokeWidth={2.4} />
        ) : (
          <Check size={14} color={cor} strokeWidth={2.4} />
        )
      ) : null}
    </View>
  );
  const meta = montarMeta(cores.suave, cores.lida);
  // Ligação, ou um só áudio/arquivo sem texto: a hora vai dentro do cartão.
  const unico = !apagada && !texto && m.attachments.length === 1 ? m.attachments[0] : null;
  const fotoUnica = Boolean(unico && ehImagem(unico.mimeType) && resolveMediaUrl(unico.fileUrl));
  const metaNoCartao = Boolean(ligacao) || Boolean(unico && (fotoUnica || !ehImagem(unico.mimeType)));
  // Foto, arquivo e ligação: o balão vira só uma bordinha em volta do cartão.
  const bordaFina = !apagada && (Boolean(ligacao) || m.attachments.some((a) => !ehAudio(a.mimeType)));
  const recuo = bordaFina ? styles.recuo : null;

  return (
    <View>
      {dia}
      <View style={[styles.linha, destacada ? styles.destacada : null, minha ? styles.direita : styles.esquerda, reacao ? styles.comReacao : null]}>
        <TouchableOpacity
          activeOpacity={0.85}
          onLongPress={() => onMenu(m)}
          delayLongPress={250}
          style={[
            styles.balao,
            { backgroundColor: cores.fundo },
            minha ? styles.balaoMeu : styles.balaoDeles,
            bordaFina ? styles.balaoFino : null,
          ]}
        >
          {mostrarNome ? (
            <Text style={[styles.nome, recuo, { color: corDoNome(m.senderId, isDark) }]} numberOfLines={1}>
              {m.sender?.name}
            </Text>
          ) : null}

          {apagada ? (
            <View style={styles.apagada}>
              <Ban size={14} color={cores.suave} />
              <Text style={[styles.apagadaTexto, { color: cores.suave }]}>Mensagem apagada</Text>
            </View>
          ) : ligacao ? (
            <LigacaoCartao ligacao={ligacao} minha={minha} cores={cores} meta={meta} onLongPress={() => onMenu(m)} />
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
                    <FotoCartao
                      key={a.id}
                      uri={url}
                      meta={fotoUnica ? montarMeta('#ffffff', '#7dd3fc') : undefined}
                      onPress={() => onAnexo(a)}
                      onLongPress={() => onMenu(m)}
                    />
                  );
                }
                const dentro = metaNoCartao ? meta : undefined;
                return ehAudio(a.mimeType) ? (
                  <AudioCartao
                    key={a.id}
                    anexo={a}
                    foto={m.sender?.profilePhotoUrl}
                    cores={cores}
                    meta={dentro}
                    onPress={() => onAnexo(a)}
                    onLongPress={() => onMenu(m)}
                  />
                ) : (
                  <ArquivoCartao
                    key={a.id}
                    anexo={a}
                    cores={cores}
                    meta={dentro}
                    onSalvar={() => onAnexo(a)}
                    onLongPress={() => onMenu(m)}
                  />
                );
              })}

              {texto ? (
                <View style={recuo}>
                  <ComMencoes texto={texto} cor={cores.texto} destaque={cores.destaque} />
                </View>
              ) : null}
            </>
          )}

          {metaNoCartao ? null : <View style={[styles.metaFim, recuo]}>{meta}</View>}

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
  destacada: { backgroundColor: 'rgba(250,204,21,0.28)', paddingVertical: 4 },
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
  balaoFino: { paddingHorizontal: 3, paddingVertical: 3 },
  recuo: { paddingHorizontal: 6 },
  metaFim: { alignSelf: 'flex-end' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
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
