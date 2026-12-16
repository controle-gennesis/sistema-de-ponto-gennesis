import React, { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import { AlignLeft, Check, ClipboardList, FileSpreadsheet, Map as IconeMapa, MapPin, Megaphone, Navigation } from 'lucide-react-native';
import SheetModal from '../components/SheetModal';
import { useTheme } from '../context/ThemeContext';
import type { CoresDoBalao } from './tema';
import { buscarConversa, chatApi, chaves } from './api';
import type { ChatExtra, ChatMessage, RespostaDaMensagem } from './types';
import { ChatAvatar, LinhaPessoa, Opcao, Opcoes, useCoresChat } from './ui';
import { dinheiro, rotuloStatusFicha, rotuloStatusOrcamento } from './referencias';

type Props = {
  mensagem: ChatMessage;
  extra: ChatExtra;
  meuId: string;
  cores: CoresDoBalao;
  onResponder: (m: ChatMessage, valores: string[]) => void;
  onConversar: (userId: string) => void;
  onLongPress: () => void;
  /** Hora e check, quando vão dentro do bloco (contato e localização). */
  meta?: React.ReactNode;
};

const quandoEhOEvento = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
  return `${dia} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};

const PRESENCAS = [
  ['vou', 'Vou'],
  ['talvez', 'Talvez'],
  ['nao', 'Não vou'],
] as const;

/** Quem escolheu cada opção, numa janela. */
function QuemRespondeu({
  visible,
  onClose,
  titulo,
  grupos,
  respostas,
}: {
  visible: boolean;
  onClose: () => void;
  titulo: string;
  grupos: readonly (readonly [string, string])[];
  respostas: RespostaDaMensagem[];
}) {
  const { colors } = useCoresChat();
  return (
    <SheetModal visible={visible} onClose={onClose} title={titulo} scroll={false}>
      <ScrollView style={styles.quem}>
        {grupos.map(([valor, rotulo]) => {
          const gente = respostas.filter((r) => r.value === valor);
          return (
            <View key={valor} style={styles.quemGrupo}>
              <Text style={[styles.quemTitulo, { color: colors.text }]}>
                {rotulo} · {gente.length}
              </Text>
              {gente.map((r) => (
                <LinhaPessoa key={r.userId} nome={r.user.name} foto={r.user.profilePhotoUrl} />
              ))}
            </View>
          );
        })}
      </ScrollView>
    </SheetModal>
  );
}

/** Enquete, contato, evento ou localização dentro do balão. */
export default function ExtraCartao({ mensagem: m, extra, meuId, cores, onResponder, onConversar, onLongPress, meta }: Props) {
  const [verQuem, setVerQuem] = useState(false);
  const [escolhendoMapa, setEscolhendoMapa] = useState(false);
  const { isDark } = useTheme();
  const navigation = useNavigation<any>();
  const respostas = m.responses ?? [];
  const minhas = respostas.filter((r) => r.userId === meuId).map((r) => r.value);
  const fio = { borderTopColor: cores.suave };
  // O cartão guarda a foto do envio; mostra a atual da pessoa, igual ao resto do chat.
  const { data: usuarios } = useQuery({
    queryKey: chaves.usuarios,
    queryFn: chatApi.usuarios,
    staleTime: 60_000,
    enabled: extra.type === 'contact',
  });
  const pessoaDoContato = extra.type === 'contact' ? usuarios?.find((u) => u.id === extra.userId) : undefined;
  // A conversa já está carregada: é daqui que saem os membros do grupo.
  const { data: conversa } = useQuery({
    queryKey: chaves.conversa(m.chatId),
    queryFn: buscarConversa,
    enabled: extra.type === 'announcement',
    staleTime: 30_000,
  });

  if (extra.type === 'ficha' || extra.type === 'orcamento') {
    const ficha = extra.type === 'ficha';
    const Icone = ficha ? ClipboardList : FileSpreadsheet;
    const titulo = ficha ? `${extra.numero ? `#${extra.numero} - ` : ''}${extra.codigo}` : extra.nome;
    const linhas = ficha
      ? [extra.obra, rotuloStatusFicha(extra.status, extra.purchaseStatus), dinheiro(extra.custo)]
      : [extra.contrato, rotuloStatusOrcamento(extra.status), extra.total != null ? dinheiro(extra.total) : ''];
    return (
      // A ficha abre a lista de fichas; o orçamento só existe no site.
      <TouchableOpacity
        style={styles.evento}
        activeOpacity={ficha ? 0.7 : 1}
        onPress={() => (ficha ? navigation.navigate('FichasDemanda') : undefined)}
        onLongPress={onLongPress}
      >
        <View style={[styles.cabeca, styles.bloco, styles.noAlto, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' }]}>
          <View style={[styles.seloReferencia, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.75)' }]}>
            <Icone size={22} color={cores.destaque} />
          </View>
          <View style={styles.cresce}>
            <Text style={[styles.dica, { color: cores.suave, fontWeight: '700', textTransform: 'uppercase' }]}>
              {ficha ? 'FD' : 'Orçamento'}
            </Text>
            <Text style={[styles.titulo, { color: cores.texto }]} numberOfLines={2}>
              {titulo}
            </Text>
            {linhas.filter(Boolean).map((l, i, todas) => (
              <Text
                key={i}
                style={[styles.dica, meta && i === todas.length - 1 ? styles.aoLadoDaHora : null, { color: cores.suave }]}
                numberOfLines={1}
              >
                {l}
              </Text>
            ))}
          </View>
          {meta ? <View style={styles.metaCanto}>{meta}</View> : null}
        </View>
      </TouchableOpacity>
    );
  }

  if (extra.type === 'announcement') {
    const confirmaram = respostas.filter((r) => r.value === 'ciente');
    const faltam = (conversa?.participants ?? []).filter(
      (p) => p.userId !== m.senderId && !confirmaram.some((r) => r.userId === p.userId),
    );
    const souAutor = m.senderId === meuId;
    const confirmei = minhas.includes('ciente');
    return (
      <View style={styles.cartao}>
        <View style={styles.cabeca}>
          <Megaphone size={18} color={cores.destaque} />
          <Text style={[styles.acao, { color: cores.destaque }]}>Comunicado</Text>
        </View>
        <Text style={[styles.comunicado, { color: cores.texto }]}>{extra.text}</Text>
        {!souAutor ? (
          <TouchableOpacity
            style={[styles.ciente, { borderColor: cores.destaque }, confirmei && { backgroundColor: cores.destaque }]}
            disabled={confirmei}
            onPress={() => onResponder(m, ['ciente'])}
            onLongPress={onLongPress}
          >
            {confirmei ? <Check size={15} color={cores.fundo} strokeWidth={3} /> : null}
            <Text style={[styles.acao, { color: confirmei ? cores.fundo : cores.destaque }]}>
              {confirmei ? 'Você confirmou' : 'Li e estou ciente'}
            </Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[styles.rodape, fio]} onPress={() => setVerQuem(true)}>
          <Text style={[styles.acao, { color: cores.destaque }]}>
            {confirmaram.length} {confirmaram.length === 1 ? 'confirmou' : 'confirmaram'} · {faltam.length} {faltam.length === 1 ? 'falta' : 'faltam'}
          </Text>
        </TouchableOpacity>
        <QuemRespondeu
          visible={verQuem}
          onClose={() => setVerQuem(false)}
          titulo="Confirmações"
          grupos={[
            ['ciente', 'Confirmaram'],
            ['falta', 'Ainda não confirmaram'],
          ]}
          respostas={[...confirmaram, ...faltam.map((p) => ({ userId: p.userId, value: 'falta', user: p.user }))]}
        />
      </View>
    );
  }

  if (extra.type === 'poll') {
    const pessoas = new Set(respostas.map((r) => r.userId)).size;
    const votar = (id: string) => {
      const tinha = minhas.includes(id);
      if (extra.multiple) onResponder(m, tinha ? minhas.filter((v) => v !== id) : [...minhas, id]);
      else onResponder(m, tinha ? [] : [id]);
    };
    return (
      <View style={styles.evento}>
        <View style={styles.blocos}>
        <View style={[styles.bloco, styles.pergunta]}>
        <Text style={[styles.titulo, { color: cores.texto }]}>{extra.question}</Text>
        <Text style={[styles.dica, { color: cores.suave }]}>
          {extra.multiple ? 'Selecione uma ou mais opções' : 'Selecione uma opção'}
        </Text>
        </View>
        <View style={[styles.bloco, styles.opcoes]}>
        {extra.options.map((o) => {
          const votos = respostas.filter((r) => r.value === o.id);
          const marcada = minhas.includes(o.id);
          return (
            <TouchableOpacity key={o.id} style={styles.opcao} onPress={() => votar(o.id)} onLongPress={onLongPress}>
              <View style={[styles.bolinha, { borderColor: marcada ? cores.destaque : cores.suave }, marcada && { backgroundColor: cores.destaque }]}>
                {marcada ? <Check size={13} color={cores.fundo} strokeWidth={3.5} /> : null}
              </View>
              <View style={styles.cresce}>
                <View style={styles.opcaoTopo}>
                  <Text style={[styles.opcaoTexto, { color: cores.texto }]}>{o.text}</Text>
                  {votos.slice(0, 3).map((v) => (
                    <View key={v.userId} style={styles.carinha}>
                      <ChatAvatar uri={v.user.profilePhotoUrl} size={17} />
                    </View>
                  ))}
                  <Text style={[styles.contagem, { color: cores.texto }]}>{votos.length}</Text>
                </View>
                <View style={styles.trilho}>
                  <View style={[styles.preenchido, { backgroundColor: cores.destaque, width: `${pessoas ? (votos.length / pessoas) * 100 : 0}%` }]} />
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
        </View>
        </View>
        {meta ? <View style={styles.horaAcima}>{meta}</View> : null}
        <TouchableOpacity style={[styles.rodape, styles.rodapeEvento, fio]} onPress={() => setVerQuem(true)} disabled={!pessoas}>
          <Text style={[styles.acao, { color: pessoas ? cores.destaque : cores.suave }]}>
            {pessoas ? 'Ver votos' : 'Nenhum voto'}
          </Text>
        </TouchableOpacity>
        <QuemRespondeu
          visible={verQuem}
          onClose={() => setVerQuem(false)}
          titulo="Votos"
          grupos={extra.options.map((o) => [o.id, o.text] as const)}
          respostas={respostas}
        />
      </View>
    );
  }

  if (extra.type === 'event') {
    return (
      <View style={styles.evento}>
        <View style={styles.blocos}>
          {/* Bloco como o dos arquivos, de ponta a ponta no balão. */}
          <View style={[styles.cabeca, styles.noAlto, styles.bloco, styles.blocoData, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' }]}>
            <View style={styles.folhinha}>
              <Text style={styles.folhinhaMes}>
                {new Date(extra.startsAt).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '').toUpperCase()}
              </Text>
              <View style={styles.folhinhaCorpo}>
                <Text style={styles.folhinhaDia}>{new Date(extra.startsAt).getDate()}</Text>
              </View>
            </View>
            <View style={styles.cresce}>
              <Text style={[styles.titulo, { color: cores.texto }]}>{extra.title}</Text>
              <Text style={[styles.dica, { color: cores.suave }]}>{quandoEhOEvento(extra.startsAt)}</Text>
            </View>
          </View>
          {/* Mesmo bloco de cima, com a mesma margem em volta. */}
          {extra.local || extra.description ? (
            <View style={[styles.bloco, styles.informacoes, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' }]}>
              {extra.local ? (
                <View style={styles.informacao}>
                  <View style={styles.informacaoIcone}>
                    <View style={[styles.seloPequeno, { backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)' }]}>
                      <MapPin size={15} color={cores.destaque} strokeWidth={2.1} />
                    </View>
                  </View>
                  <Text style={[styles.informacaoTexto, { color: cores.texto }]} numberOfLines={2}>
                    {extra.local}
                  </Text>
                </View>
              ) : null}
              {extra.description ? (
                <View style={styles.informacao}>
                  <View style={styles.informacaoIcone}>
                    <View style={[styles.seloPequeno, { backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)' }]}>
                      <AlignLeft size={15} color={cores.destaque} strokeWidth={2.1} />
                    </View>
                  </View>
                  <Text style={[styles.informacaoTexto, { color: cores.texto }]}>{extra.description}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={[styles.presencas, styles.recuo]}>
          {PRESENCAS.map(([valor, rotulo]) => {
            const marcada = minhas.includes(valor);
            return (
              <TouchableOpacity
                key={valor}
                style={[styles.presenca, { borderColor: marcada ? cores.destaque : cores.suave }, marcada && { backgroundColor: cores.destaque }]}
                onPress={() => onResponder(m, marcada ? [] : [valor])}
                onLongPress={onLongPress}
              >
                <Text style={[styles.presencaTexto, { color: marcada ? cores.fundo : cores.texto }]}>{rotulo}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {meta ? <View style={styles.horaAcima}>{meta}</View> : null}
        <TouchableOpacity style={[styles.rodape, styles.rodapeEvento, fio]} onPress={() => setVerQuem(true)}>
          <Text style={[styles.acao, { color: cores.destaque }]}>Ver respostas</Text>
        </TouchableOpacity>
        <QuemRespondeu visible={verQuem} onClose={() => setVerQuem(false)} titulo="Respostas" grupos={PRESENCAS} respostas={respostas} />
      </View>
    );
  }

  if (extra.type === 'contact') {
    return (
      // Tocar no contato abre a conversa com a pessoa.
      <TouchableOpacity
        style={styles.evento}
        activeOpacity={0.7}
        onPress={() => (extra.userId === meuId ? undefined : onConversar(extra.userId))}
        onLongPress={onLongPress}
        accessibilityLabel={`Conversar com ${extra.name}`}
      >
        <View style={[styles.cabeca, styles.bloco, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' }]}>
          <ChatAvatar uri={pessoaDoContato ? pessoaDoContato.profilePhotoUrl : extra.photo} size={46} />
          <View style={styles.cresce}>
            <Text style={[styles.titulo, { color: cores.texto }]}>{extra.name}</Text>
            {extra.email ? (
              <Text style={[styles.dica, styles.aoLadoDaHora, { color: cores.suave }]} numberOfLines={1} selectable>
                {extra.email}
              </Text>
            ) : null}
          </View>
          {meta ? <View style={styles.metaCanto}>{meta}</View> : null}
        </View>
      </TouchableOpacity>
    );
  }

  const ponto = `${extra.lat},${extra.lng}`;
  // Endereços da web: abrem o app se estiver instalado e o site se não estiver.
  const mapas = [
    ['Waze', Navigation, `https://waze.com/ul?ll=${ponto}&navigate=yes`],
    ['Google Maps', MapPin, `https://www.google.com/maps/search/?api=1&query=${ponto}`],
    [
      'Mapas',
      IconeMapa,
      Platform.OS === 'ios'
        ? `https://maps.apple.com/?ll=${ponto}&q=${encodeURIComponent(extra.label || 'Localização')}`
        : `geo:${ponto}?q=${ponto}`,
    ],
  ] as const;
  const abrir = () => setEscolhendoMapa(true);
  const abrirEm = (url: string) => {
    setEscolhendoMapa(false);
    Linking.openURL(url).catch(() => Alert.alert('Localização', 'Não foi possível abrir este mapa.'));
  };
  const onde = { latitude: extra.lat, longitude: extra.lng };
  return (
    // A folha fica fora do cartão para o toque nela não contar como toque no mapa.
    <>
      <TouchableOpacity style={styles.cartaoDoMapa} onPress={abrir} onLongPress={onLongPress} activeOpacity={0.85}>
        {/* O toque é do cartão: o mapa é só a imagem. */}
        <View style={styles.mapa} pointerEvents="none">
          <MapView
            style={StyleSheet.absoluteFill}
            liteMode={Platform.OS === 'android'}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            initialRegion={{ ...onde, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
          >
            <Marker coordinate={onde} />
          </MapView>
        </View>
        <View style={[styles.cabeca, styles.bloco, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.05)' }]}>
          {/* Mesmo selo e cor do ícone dos arquivos: acompanha o tema da conversa. */}
          <View style={[styles.pino, { backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.75)' }]}>
            <MapPin size={20} color={cores.destaque} strokeWidth={2.1} />
          </View>
          <Text style={[styles.nomeDoLocal, styles.cresce, styles.aoLadoDaHora, { color: cores.texto }]} numberOfLines={2}>
            {extra.label || 'Localização'}
          </Text>
          {meta ? <View style={styles.metaCanto}>{meta}</View> : null}
        </View>
      </TouchableOpacity>
      <SheetModal visible={escolhendoMapa} onClose={() => setEscolhendoMapa(false)} title="Abrir com">
        <Opcoes>
          {mapas.map(([nome, icone, url]) => (
            <Opcao key={nome} icon={icone} label={nome} onPress={() => abrirEm(url)} />
          ))}
        </Opcoes>
      </SheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  cartao: { width: 250, gap: 8, paddingVertical: 2 },
  seloReferencia: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  evento: { width: 252, gap: 8 },
  // Entre o mapa e o endereço, a mesma distância da borda do balão.
  cartaoDoMapa: { width: 252, gap: 3 },
  bloco: { borderRadius: 13, padding: 10 },
  // No aparelho sobrava um ponto a mais em cima da folhinha do que embaixo.
  blocoData: { paddingTop: 9 },
  informacoes: { gap: 8 },
  informacao: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  // Sem sobra: o selo fica à mesma distância da esquerda que do alto do bloco, como a folhinha.
  informacaoIcone: { width: 26 },
  seloPequeno: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  // O respiro deixa a primeira linha no meio do selo.
  informacaoTexto: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, paddingTop: 3 },
  // Os dois blocos ficam à mesma distância um do outro que da borda do balão.
  blocos: { gap: 3 },
  recuo: { paddingHorizontal: 6 },
  // De ponta a ponta no fim do balão (que tem 3 de borda no evento e 10 / 7 de respiro na enquete).
  rodapeEvento: { marginHorizontal: -3, marginBottom: -3, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  // Enquete: dois blocos sem fundo, com o texto mais perto um do outro.
  pergunta: { paddingBottom: 4, gap: 1 },
  opcoes: { paddingTop: 6, gap: 12 },
  horaAcima: { alignSelf: 'flex-end', paddingRight: 8, marginBottom: -2 },
  cresce: { flex: 1, minWidth: 0 },
  cabeca: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Orçamento e ficha: o ícone fica no alto, alinhado com o começo do texto, como no site.
  noAlto: { alignItems: 'flex-start' },
  titulo: { fontSize: 16, fontWeight: '700' },
  dica: { fontSize: 12.5, marginTop: 1 },
  detalhe: { fontSize: 14 },
  opcao: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  bolinha: { width: 21, height: 21, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  opcaoTopo: { flexDirection: 'row', alignItems: 'center' },
  opcaoTexto: { flex: 1, fontSize: 15, paddingRight: 6 },
  carinha: { marginLeft: -5 },
  contagem: { fontSize: 13, fontWeight: '700', marginLeft: 6 },
  trilho: { height: 6, borderRadius: 3, marginTop: 5, backgroundColor: 'rgba(127,127,127,0.28)', overflow: 'hidden' },
  preenchido: { height: 6, borderRadius: 3 },
  rodape: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 11, alignItems: 'center' },
  acao: { fontSize: 14, fontWeight: '700' },
  comunicado: { fontSize: 15.5, lineHeight: 21 },
  ciente: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingVertical: 8 },
  // Quadrada; o número fica no meio da parte branca.
  folhinha: { width: 44, height: 44, borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff' },
  folhinhaMes: { alignSelf: 'stretch', textAlign: 'center', backgroundColor: '#ce3736', color: '#fff', fontSize: 11, lineHeight: 15, fontWeight: '700' },
  folhinhaCorpo: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  folhinhaDia: { fontSize: 19, lineHeight: 23, fontWeight: '800', color: '#111827', includeFontPadding: false },
  presencas: { flexDirection: 'row', gap: 6 },
  presenca: { flex: 1, borderWidth: 1, borderRadius: 999, paddingVertical: 7, alignItems: 'center' },
  presencaTexto: { fontSize: 13, fontWeight: '700' },
  mapa: { height: 140, borderRadius: 13, overflow: 'hidden' },
  nomeDoLocal: { fontSize: 15, fontWeight: '600' },
  // Como nos arquivos: a hora no canto do bloco.
  metaCanto: { position: 'absolute', right: 8, bottom: 4 },
  aoLadoDaHora: { paddingRight: 52 },
  pino: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  quem: { maxHeight: 420 },
  quemGrupo: { marginBottom: 14 },
  quemTitulo: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
});
