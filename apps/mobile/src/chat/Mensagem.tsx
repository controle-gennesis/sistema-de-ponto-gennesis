import React, { memo, useEffect, useRef } from 'react';
import { Alert, Animated, Easing, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ban, Check, CheckCheck, Clock, Pin, Star } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import {
  corDoNome,
  coresDaCitacao,
  ehAudio,
  ehImagem,
  ehMinhaMencao,
  ehSistema,
  hora,
  lerLigacao,
  resumoDaMensagem,
  rotuloDoDia,
  separarMencoes,
  textoDeSistema,
  textoVisivel,
} from './format';
import type { CoresDoBalao } from './tema';
import { AlbumCartao, ArquivoAcoes, ArquivoCartao, AudioCartao, FotoCartao, LigacaoCartao } from './cartoes';
import type { ChatAttachment, ChatMessage } from './types';
import ExtraCartao from './ExtraCartao';
import { PreviaDeLink, primeiroLink } from './extrasDaMensagem';
import ArrastarMensagem from './ArrastarMensagem';
import type { LugarNaTela } from './MenuDaMensagem';
import Resumo from './Resumo';

type Props = {
  mensagem: ChatMessage;
  minha: boolean;
  meuId: string;
  /** Nome em cima do balão (grupos, primeira da sequência). */
  mostrarNome: boolean;
  /** Canto de cima mais reto: primeira da sequência (padrão: sim). */
  comPonta?: boolean;
  /** Primeira mensagem do dia. */
  novoDia: boolean;
  fixada: boolean;
  /** Resultado atual da pesquisa na conversa. */
  destacada?: boolean;
  /** Faixa atrás da destacada, na cor do tema da conversa. */
  corDestaque?: string;
  cores: CoresDoBalao;
  onMenu: (m: ChatMessage, lugar: LugarNaTela) => void;
  /** Arrastar a mensagem para o lado. */
  onArrastar?: (m: ChatMessage) => void;
  /** Arrastar para a esquerda (só nas minhas). */
  onDados?: (m: ChatMessage) => void;
  onAnexo: (a: ChatAttachment) => void;
  onResponder: (m: ChatMessage, valores: string[]) => void;
  onConversar: (userId: string) => void;
  /** Tocar no nome de quem enviou (grupos). */
  onPessoa?: (m: ChatMessage) => void;
  /** Tocar no trecho respondido leva até a mensagem original. */
  onCitada?: (messageId: string) => void;
  /** Aviso do grupo com a data e a hora abertas (tocar). */
  detalhes?: boolean;
  onDetalhes?: (messageId: string) => void;
};

/** Destaca as menções (@Nome) dentro do texto. */
/**
 * Menções na cor do tema. A que é para mim ganha um fundinho, como no WhatsApp.
 */
function ComMencoes({ texto, cor }: { texto: string; cor: string }) {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  // No escuro o vermelho do tema some no balão; um tom mais claro dele.
  const tema = isDark ? '#f87171' : colors.primary;
  return (
    <Text style={[styles.texto, { color: cor }]}>
      {separarMencoes(texto).map((parte, i) =>
        i % 2 === 1 ? (
          <Text
            key={i}
            style={[
              styles.mencao,
              { color: tema },
              ehMinhaMencao(parte, user?.name) ? { backgroundColor: `${tema}2e` } : null,
            ]}
          >
            {parte}
          </Text>
        ) : (
          parte
        ),
      )}
    </Text>
  );
}

/** Aviso do grupo com quem fez e o alvo (pessoas, mensagem, nome novo) em negrito. */
function avisoComDestaques(texto: string) {
  const partes =
    /^(.+?)( (?:fixou a mensagem: |fixou uma mensagem|desfixou a mensagem|saiu|alterou o nome do grupo para |(?:removeu|definiu|alterou) a descrição do grupo|adicionou |removeu ))([\s\S]*?)(\.?)$/.exec(
      texto,
    );
  if (!partes) return texto;
  const [, autor, acao, alvo, ponto] = partes;
  const forte = { fontWeight: '700' as const };
  return (
    <>
      <Text style={forte}>{autor}</Text>
      {acao}
      <Text style={forte}>{alvo}</Text>
      {ponto}
    </>
  );
}

/** A data e a hora do aviso abrem e fecham deslizando. */
function DetalheDoAviso({ aberto, children }: { aberto: boolean; children: React.ReactNode }) {
  const valor = useRef(new Animated.Value(aberto ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(valor, {
      toValue: aberto ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      // A altura muda junto, e ela não anima no driver nativo.
      useNativeDriver: false,
    }).start();
  }, [aberto, valor]);
  return (
    <Animated.View
      style={{
        overflow: 'hidden',
        opacity: valor,
        maxHeight: valor.interpolate({ inputRange: [0, 1], outputRange: [0, 24] }),
      }}
      accessibilityElementsHidden={!aberto}
      importantForAccessibility={aberto ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

function Mensagem({ comPonta = true, mensagem: m, minha, meuId, mostrarNome, novoDia, fixada, destacada, corDestaque, cores, onMenu, onArrastar, onDados, onAnexo, onResponder, onConversar, onPessoa, onCitada, detalhes, onDetalhes }: Props) {
  const { colors, isDark } = useTheme();
  const linha = useRef<React.ComponentRef<typeof View>>(null);
  // Ainda enviando: sem menu nem gestos, porque o servidor não a conhece.
  const pendente = m.id.startsWith('pendente-');
  const abrirMenu = () => {
    if (!pendente) linha.current?.measureInWindow((_x, y, _l, altura) => onMenu(m, { y, altura }));
  };
  const pilula = { backgroundColor: isDark ? '#1f2937' : '#ffffff' };
  const reacoes = m.deletedAt ? [] : (m.reactions ?? []);
  const reacao = reacoes.length > 0;
  const verQuemReagiu = () =>
    Alert.alert('Reações', reacoes.map((r) => `${r.emoji}  ${r.userId === meuId ? 'Você' : (r.user?.name ?? 'Alguém')}`).join('\n'));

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
        <TouchableOpacity
          style={[styles.pilula, pilula]}
          activeOpacity={0.8}
          onPress={onDetalhes ? () => onDetalhes(m.id) : undefined}
        >
          <Text style={[styles.pilulaTexto, styles.avisoTexto, { color: colors.textSecondary }]}>
            {avisoComDestaques(textoDeSistema(m.content))}
          </Text>
          <DetalheDoAviso aberto={Boolean(detalhes)}>
            <Text style={[styles.pilulaDetalhe, { color: colors.textSecondary }]}>
              {new Date(m.createdAt).toLocaleDateString('pt-BR')} às {hora(m.createdAt)}
            </Text>
          </DetalheDoAviso>
        </TouchableOpacity>
      </View>
    );
  }

  const apagada = Boolean(m.deletedAt);
  const texto = textoVisivel(m.content);
  const link = !apagada && !m.extra && texto ? primeiroLink(texto) : undefined;
  const caixa = { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' };
  const citada = m.replyTo ? coresDaCitacao(m.replyTo.sender, meuId, isDark) : null;

  const montarMeta = (cor: string, corLida: string) => (
    <View style={styles.meta}>
      {fixada ? <Pin size={11} color={cor} /> : null}
      {m.favorites?.length ? <Star size={11} color="#f59e0b" fill="#f59e0b" /> : null}
      {m.editedAt && !apagada ? <Text style={[styles.hora, { color: cor }]}>editada</Text> : null}
      <Text style={[styles.hora, { color: cor }]}>{hora(m.createdAt)}</Text>
      {pendente ? (
        <Clock size={12} color={cor} strokeWidth={2.4} />
      ) : minha && !apagada ? (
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
  const fotos = m.attachments.flatMap((a) => {
    const uri = ehImagem(a.mimeType) ? resolveMediaUrl(a.fileUrl) : undefined;
    return uri ? [{ id: a.id, uri, anexo: a }] : [];
  });
  const album = fotos.length > 1 ? fotos : [];
  // Só fotos, sem texto: a hora fica por cima delas.
  const soAlbum = !apagada && !texto && album.length > 0 && album.length === m.attachments.length;
  // Como no site: a hora vai no canto do bloco, e não numa linha a mais embaixo dele.
  const horaNoBloco = !apagada && ['contact', 'location', 'ficha', 'orcamento', 'poll', 'event'].includes(m.extra?.type ?? '');
  const metaNoCartao = Boolean(ligacao) || horaNoBloco || soAlbum || Boolean(unico && (fotoUnica || !ehImagem(unico.mimeType)));
  // Foto, arquivo, ligação e resposta: o balão vira só uma bordinha em volta do cartão (ou da citação).
  // Evento, contato e mapa vão até a borda fina; a enquete ganha o respiro do texto.
  const comBloco = Boolean(m.extra && m.extra.type !== 'poll');
  const bordaFina =
    !apagada &&
    (Boolean(ligacao) || Boolean(citada) || comBloco || m.attachments.some((a) => !ehAudio(a.mimeType)));
  const recuo = bordaFina ? styles.recuo : null;
  // Foto ou arquivo com legenda: o balão fica da largura do cartão e o texto quebra dentro dele,
  // em vez de o balão crescer com a legenda e sobrar um vão ao lado do cartão.
  const larguraDoCartao = !apagada && !ligacao && m.attachments.some((a) => !ehAudio(a.mimeType));

  return (
    <View>
      {dia}
      <ArrastarMensagem
        onResponder={onArrastar && !apagada && !pendente ? () => onArrastar(m) : undefined}
        onDados={onDados && minha && !apagada && !pendente ? () => onDados(m) : undefined}
      >
      <View
        ref={linha}
        collapsable={false}
        style={[styles.linha, destacada ? { backgroundColor: corDestaque } : null, comPonta && !novoDia ? styles.inicioDoGrupo : null, minha ? styles.direita : styles.esquerda, reacao ? styles.comReacao : null]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onLongPress={abrirMenu}
          delayLongPress={250}
          style={[
            styles.balao,
            { backgroundColor: cores.fundo },
            comPonta ? (minha ? styles.balaoMeu : styles.balaoDeles) : null,
            bordaFina ? styles.balaoFino : null,
            larguraDoCartao ? styles.balaoDoCartao : null,
          ]}
        >
          {mostrarNome ? (
            <TouchableOpacity
              style={styles.nomeToque}
              hitSlop={8}
              activeOpacity={0.6}
              onPress={onPessoa ? () => onPessoa(m) : undefined}
              onLongPress={abrirMenu}
              delayLongPress={250}
            >
              <Text style={[styles.nome, recuo, { color: corDoNome(m.senderId, isDark) }]} numberOfLines={1}>
                {m.sender?.name}
              </Text>
            </TouchableOpacity>
          ) : null}

          {apagada ? (
            <View style={styles.apagada}>
              <Ban size={14} color={cores.suave} />
              <Text style={[styles.apagadaTexto, { color: cores.suave }]}>Mensagem apagada</Text>
            </View>
          ) : ligacao ? (
            <LigacaoCartao ligacao={ligacao} minha={minha} cores={cores} meta={meta} onLongPress={abrirMenu} quando={m.createdAt} chatId={m.chatId} />
          ) : (
            <>
              {m.replyTo && citada ? (
                <TouchableOpacity
                  style={[styles.citacao, minha ? caixa : { backgroundColor: citada.fundo }]}
                  activeOpacity={0.6}
                  onPress={onCitada ? () => onCitada(m.replyTo!.id) : undefined}
                  onLongPress={abrirMenu}
                  delayLongPress={250}
                >
                  {/* Faixa à parte: como borda, ela acompanhava a curva do canto. */}
                  <View style={[styles.citacaoBarra, { backgroundColor: citada.cor }]} />
                  <View style={styles.citacaoCorpo}>
                    <Text style={[styles.citacaoNome, { color: citada.cor }]} numberOfLines={1}>
                      {m.replyTo.sender?.name}
                    </Text>
                    <Resumo texto={resumoDaMensagem(m.replyTo)} style={{ color: cores.suave, fontSize: 13 }} numberOfLines={2} />
                  </View>
                </TouchableOpacity>
              ) : null}

              {m.extra ? (
                <View style={comBloco ? null : recuo}>
                  <ExtraCartao
                    mensagem={m}
                    extra={m.extra}
                    meuId={meuId}
                    cores={cores}
                    onResponder={onResponder}
                    onConversar={onConversar}
                    onLongPress={abrirMenu}
                    meta={horaNoBloco ? meta : undefined}
                  />
                </View>
              ) : null}

              {album.length ? (
                <AlbumCartao
                  fotos={album}
                  meta={soAlbum ? montarMeta('#ffffff', '#7dd3fc') : undefined}
                  onPress={(i) => onAnexo(album[i].anexo)}
                  onLongPress={abrirMenu}
                />
              ) : null}

              {m.attachments.map((a) => {
                if (album.some((f) => f.id === a.id)) return null;
                const url = resolveMediaUrl(a.fileUrl);
                if (ehImagem(a.mimeType) && url) {
                  return (
                    <FotoCartao
                      key={a.id}
                      uri={url}
                      meta={fotoUnica ? montarMeta('#ffffff', '#7dd3fc') : undefined}
                      onPress={() => onAnexo(a)}
                      onLongPress={abrirMenu}
                    />
                  );
                }
                const dentro = metaNoCartao ? meta : undefined;
                return ehAudio(a.mimeType) ? (
                  <View key={a.id} style={recuo}>
                    <AudioCartao
                      anexo={a}
                      foto={m.sender?.profilePhotoUrl}
                      nome={m.sender?.name}
                      chatId={m.chatId}
                      cores={cores}
                      meta={dentro}
                      onPress={() => onAnexo(a)}
                      onLongPress={abrirMenu}
                    />
                  </View>
                ) : (
                  <ArquivoCartao
                    key={a.id}
                    anexo={a}
                    cores={cores}
                    meta={dentro}
                    onSalvar={() => onAnexo(a)}
                    onLongPress={abrirMenu}
                  />
                );
              })}

              {link ? <PreviaDeLink url={link} cores={cores} onLongPress={abrirMenu} /> : null}

              {/* Legenda de foto ou arquivo: respiro para não colar no que está em cima. */}
              {texto && !m.extra ? (
                <View style={[recuo, m.attachments.length ? styles.legenda : null]}>
                  <ComMencoes texto={texto} cor={cores.texto} />
                </View>
              ) : null}
            </>
          )}

          {metaNoCartao ? null : <View style={[styles.metaFim, recuo]}>{meta}</View>}

          {/* Ver / Salvar do arquivo, embaixo do balão (depois da legenda e da hora). */}
          {!apagada
            ? m.attachments
                .filter((a) => !ehAudio(a.mimeType) && !(ehImagem(a.mimeType) && resolveMediaUrl(a.fileUrl)))
                .map((a) => <ArquivoAcoes key={`acoes-${a.id}`} anexo={a} cores={cores} onSalvar={() => onAnexo(a)} />)
            : null}

          {reacao ? (
            <TouchableOpacity style={[styles.reacao, pilula, minha ? { right: 8 } : { left: 8 }]} onPress={verQuemReagiu} hitSlop={6}>
              <Text style={{ fontSize: 14, color: colors.textSecondary }}>
                {[...new Set(reacoes.map((r) => r.emoji))].slice(0, 4).join('')}
                {reacoes.length > 1 ? ` ${reacoes.length}` : ''}
              </Text>
            </TouchableOpacity>
          ) : null}
        </TouchableOpacity>
      </View>
      </ArrastarMensagem>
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
  pilulaDetalhe: { fontSize: 11.5, textAlign: 'center', marginTop: 3, opacity: 0.8 },
  pilulaTexto: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  avisoTexto: { fontWeight: '400' },
  linha: { flexDirection: 'row', paddingHorizontal: 10, marginVertical: 2 },
  // Troca de quem fala: mais espaço antes, para separar uma pessoa da outra.
  inicioDoGrupo: { marginTop: 10 },
  direita: { justifyContent: 'flex-end' },
  esquerda: { justifyContent: 'flex-start' },
  comReacao: { marginBottom: 14 },
  balao: { maxWidth: '82%', minWidth: 90, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  balaoMeu: { borderTopRightRadius: 4 },
  balaoDeles: { borderTopLeftRadius: 4 },
  nomeToque: { alignSelf: 'flex-start', maxWidth: '100%' },
  // No Android a fonte parece menor e já deixa um respiro em cima do nome.
  nome: { fontSize: Platform.OS === 'ios' ? 14 : 15,fontWeight: '700', marginTop: Platform.OS === 'ios' ? 4 : 0, marginBottom: 5 },
  texto: { fontSize: 15.5, lineHeight: 21 },
  legenda: { marginTop: 7 },
  mencao: { fontWeight: '700' },
  apagada: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  apagadaTexto: { fontSize: 14, fontStyle: 'italic' },
  // Mesmo canto dos cartões. A faixa vai de ponta a ponta e é recortada pelo canto, com o lado de dentro reto.
  citacao: { flexDirection: 'row', borderRadius: 13, overflow: 'hidden', marginBottom: 5 },
  citacaoBarra: { width: 4 },
  citacaoCorpo: { flexGrow: 1, flexShrink: 1, paddingLeft: 9, paddingRight: 12, paddingVertical: 10, gap: 6 },
  citacaoNome: { fontSize: 12, fontWeight: '700' },
  balaoFino: { paddingHorizontal: 3, paddingVertical: 3 },
  // Cartões de foto e arquivo têm 252 de largura, mais a bordinha de 3 de cada lado.
  balaoDoCartao: { width: 258 },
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
