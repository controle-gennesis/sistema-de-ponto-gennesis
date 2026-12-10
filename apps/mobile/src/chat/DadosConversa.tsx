import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Image, Linking, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Hash,
  Camera,
  Phone as Telefone,
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileText,
  Image as ImageIcon,
  List,
  LogOut,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Search,
  Star,
  UserPlus,
  type LucideIcon,
} from 'lucide-react-native';
import { HeaderIconButton } from '../components/AppHeader';
import { GlassBlur } from '../components/GlassBg';
import { SheetPrimaryButton } from '../components/SheetModal';
import { useTheme } from '../context/ThemeContext';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import { chatApi } from './api';
import {
  combina,
  dataDaLista,
  ehGrupo,
  ehImagem,
  fotoDaConversa,
  nomeDaConversa,
  nomeDoArquivo,
  outraPessoa,
  tamanho,
  textoVisivel,
} from './format';
import { alternar, erro, escolherFoto, EscolherPessoas, useUsuarios } from './folhasLista';
import MenuSuspenso from './MenuSuspenso';
import MidiaConversa, { separarMidia } from './MidiaConversa';
import type { ChatAttachment, Conversa } from './types';
import { Campo, CampoBusca, ChatAvatar } from './ui';

type Tela = 'inicio' | 'midia' | 'adicionar' | 'editar' | 'mudancas';

/** Avisos do grupo que falam de quem entrou, saiu ou foi removido. */
const MUDANCA_DE_MEMBRO = / (adicionou|removeu) (?!a |o |uma |um )| saiu\.$/;
type Aba = 'membros' | 'midia' | 'config';

const ABAS: [Aba, string][] = [
  ['membros', 'Membros'],
  ['midia', 'Mídia'],
  ['config', 'Configurações'],
];
/** Espaço que as abas presas no topo ocupam. */
const ALTURA_ABAS = 52;

type Props = {
  visible: boolean;
  onClose: () => void;
  conversa: Conversa;
  userId: string;
  onMudou: () => Promise<unknown>;
  onSaiu: () => void;
  /** Estes fecham a tela antes: o iPhone não mostra duas janelas ao mesmo tempo. */
  onBuscar: () => void;
  onFavoritas: () => void;
  onTema: () => void;
  onLimpar: () => void;
  silenciada: boolean;
  onSilenciar: () => void;
  totalTopicos: number;
  onTopicos: () => void;
  onImagem: (a: ChatAttachment) => void;
  onArquivo: (a: ChatAttachment) => void;
};

function useCores() {
  const { colors, isDark } = useTheme();
  return {
    colors,
    fundo: isDark ? '#0b0f19' : '#f2f2f7',
    cartao: isDark ? '#1a2130' : '#ffffff',
    fio: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.09)',
  };
}

/** Botão redondo de vidro com o nome embaixo. */
function Atalho({ icon: Icone, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const { colors } = useCores();
  return (
    <TouchableOpacity style={styles.atalho} onPress={onPress} activeOpacity={0.7}>
      <View style={styles.atalhoBotao}>
        <GlassBlur white glassOnIos radius={29} />
        <Icone size={23} color={colors.text} strokeWidth={1.9} />
      </View>
      <Text style={[styles.atalhoTexto, { color: colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Cartao({ children }: { children: React.ReactNode }) {
  const { cartao } = useCores();
  return <View style={[styles.cartao, { backgroundColor: cartao }]}>{children}</View>;
}

function Linha({
  icon: Icone,
  label,
  valor,
  perigo,
  primeira,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  valor?: string | number;
  perigo?: boolean;
  primeira?: boolean;
  onPress: () => void;
}) {
  const { colors, fio } = useCores();
  const cor = perigo ? colors.error : colors.text;
  return (
    <TouchableOpacity style={styles.linha} onPress={onPress} activeOpacity={0.6}>
      <Icone size={22} color={cor} strokeWidth={1.9} />
      <View style={[styles.linhaCorpo, primeira ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fio }]}>
        <Text style={[styles.linhaTexto, { color: cor }]}>{label}</Text>
        {valor !== undefined ? <Text style={[styles.valor, { color: colors.textSecondary }]}>{valor}</Text> : null}
        {perigo ? null : <ChevronRight size={18} color={colors.textSecondary} />}
      </View>
    </TouchableOpacity>
  );
}

const formatarCpf = (cpf?: string | null) => {
  const n = (cpf ?? '').replace(/\D/g, '');
  return n.length === 11 ? `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}` : cpf;
};

/** Informação só de leitura: nome do campo em cima, valor embaixo. */
function Campos({ rotulo, valor, primeiro }: { rotulo: string; valor: string; primeiro?: boolean }) {
  const { colors, fio } = useCores();
  return (
    <View style={[styles.campo, primeiro ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fio }]}>
      <Text style={[styles.setor, { color: colors.textSecondary }]}>{rotulo}</Text>
      <Text style={[styles.campoValor, { color: colors.text }]} selectable>
        {valor}
      </Text>
    </View>
  );
}

/** Fundo translúcido do topo, o mesmo da tela inicial. */
function FundoDoTopo() {
  const { isDark } = useTheme();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {Platform.OS === 'ios' ? (
        <BlurView
          intensity={55}
          tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(17,24,39,0.92)' : 'rgba(255,255,255,0.92)' }]} />
      )}
      <View style={[styles.topoFio, { backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)' }]} />
    </View>
  );
}

/** Atalhos para os blocos da tela do grupo. */
function Abas({ atual, onIr }: { atual: Aba; onIr: (aba: Aba) => void }) {
  const { colors } = useCores();
  return (
    <View style={styles.abas}>
      {ABAS.map(([id, rotulo]) => (
        <TouchableOpacity key={id} style={styles.aba} onPress={() => onIr(id)}>
          {atual === id ? <GlassBlur white glassOnIos radius={19} /> : null}
          <Text style={[styles.abaTexto, { color: atual === id ? colors.text : colors.textSecondary }]}>{rotulo}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Dados do usuário ou do grupo, no padrão do iPhone. */
export default function DadosConversa(props: Props) {
  const { visible, onClose, conversa, userId, onMudou, onSaiu } = props;
  const { colors, fundo, fio } = useCores();
  const insets = useSafeAreaInsets();
  const grupo = ehGrupo(conversa);
  const pessoa = grupo ? null : outraPessoa(conversa, userId);
  const participantes = conversa.participants ?? [];
  const admin = grupo && participantes.some((p) => p.userId === userId && p.isAdmin);

  const [tela, setTela] = useState<Tela>('inicio');
  const [aba, setAba] = useState<Aba>('membros');
  const [menu, setMenu] = useState(false);
  const [verTudo, setVerTudo] = useState(false);
  const [busca, setBusca] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const { data: usuarios = [] } = useUsuarios(visible && tela === 'adicionar');
  // O topo flutua sobre o conteúdo: margem do aparelho, botões (44) e folga.
  const alturaTopo = insets.top + 58;
  const [rolado, setRolado] = useState(false);
  const [semNome, setSemNome] = useState(false);
  // A tela do grupo é uma só: as abas rolam até cada bloco e ficam presas no topo.
  const rolagem = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const posicoes = useRef({ nome: 0, abas: 0, membros: 0, midia: 0, config: 0 }).current;
  /** Depois de tocar numa aba, ela continua marcada até o dedo voltar a rolar. */
  const tocada = useRef(false);
  const [presas, setPresas] = useState(false);
  const irParaBloco = (id: Aba) => {
    tocada.current = true;
    setAba(id);
    rolagem.current?.scrollTo({ y: Math.max(0, posicoes[id] - alturaTopo - ALTURA_ABAS), animated: true });
  };
  const contato = useQuery({
    queryKey: ['chat', 'contato', pessoa?.id],
    queryFn: () => chatApi.contato(pessoa!.id),
    enabled: visible && Boolean(pessoa?.id),
    staleTime: 5 * 60 * 1000,
  });
  const campos = (
    [
      ['Cargo', pessoa?.employee?.position],
      ['Setor', pessoa?.employee?.department],
      ['E-mail', contato.data?.email ?? pessoa?.email],
      ['CPF', formatarCpf(contato.data?.cpf)],
      ['Telefone', contato.data?.telefone, Telefone],
    ] as [string, string | null | undefined][]
  ).filter((c): c is [string, string] => Boolean(c[1]));

  useEffect(() => {
    if (!visible) return;
    setTela('inicio');
    setAba('membros');
    setMenu(false);
    setVerTudo(false);
    setBusca(null);
    setMarcados([]);
  }, [visible, conversa.id]);

  // Cada tela começa do alto, com o topo limpo.
  useEffect(() => {
    setRolado(false);
    setSemNome(false);
    setPresas(false);
  }, [visible, conversa.id, tela]);

  const mensagens = (conversa.messages ?? []).filter((m) => !m.deletedAt);
  const totalMidia = separarMidia(mensagens).total;
  const mudancas = mensagens
    .filter(
      (m) =>
        m.isSystem &&
        !/fixou/.test(m.content) &&
        MUDANCA_DE_MEMBRO.test(m.content) &&
        Date.now() - +new Date(m.createdAt) < 60 * 24 * 60 * 60 * 1000,
    )
    .reverse();
  const favoritas = mensagens.filter((m) => m.favorites?.length).length;

  const fazer = async (acao: () => Promise<unknown>, falha: string) => {
    setSalvando(true);
    try {
      await acao();
      await onMudou();
      return true;
    } catch (e) {
      erro(e, falha);
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const sair = () =>
    Alert.alert('Sair do grupo?', 'Você deixa de receber as mensagens deste grupo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair',
        style: 'destructive',
        onPress: () => {
          chatApi
            .sairDoGrupo(conversa.id)
            .then(onSaiu)
            .catch((e) => erro(e, 'Erro ao sair do grupo'));
        },
      },
    ]);

  const remover = (id: string, quem: string) =>
    Alert.alert(quem, undefined, [
      {
        text: 'Remover do grupo',
        style: 'destructive',
        onPress: () => void fazer(() => chatApi.removerMembro(conversa.id, id), 'Erro ao remover'),
      },
      { text: 'Cancelar', style: 'cancel' },
    ]);

  const editar = () => {
    setNome(conversa.groupName ?? '');
    setDescricao(conversa.groupDescription ?? '');
    setTela('editar');
  };

  const trocarFoto = () =>
    void escolherFoto().then((f) => {
      if (f) void fazer(() => chatApi.fotoDoGrupo(conversa.id, f), 'Erro ao trocar a foto');
    });

  const titulos: Record<Tela, string> = {
    inicio: grupo ? '' : 'Dados do usuário',
    midia: '',
    adicionar: 'Adicionar membros',
    editar: 'Editar grupo',
    mudancas: 'Mudanças de membros',
  };

  const membros = participantes.filter((p) => combina(p.user.name, busca ?? ''));
  const fora = usuarios.filter((u) => !participantes.some((p) => p.userId === u.id));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {tela === 'midia' ? (
        <MidiaConversa
          mensagens={conversa.messages ?? []}
          onVoltar={() => setTela('inicio')}
          onImagem={props.onImagem}
          onArquivo={props.onArquivo}
        />
      ) : (
      <View style={[styles.cheio, { backgroundColor: fundo }]}>
        <ScrollView
          key={tela}
          ref={rolagem}
          scrollEventThrottle={16}
          scrollIndicatorInsets={{ top: alturaTopo }}
          onScrollBeginDrag={() => (tocada.current = false)}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            setRolado(contentOffset.y > 4);
            if (!grupo || tela !== 'inicio') return;
            setSemNome(contentOffset.y + alturaTopo > posicoes.nome);
            setPresas(contentOffset.y + alturaTopo >= posicoes.abas);
            if (tocada.current) return;
            const linha = contentOffset.y + alturaTopo + ALTURA_ABAS + 40;
            const noFim = contentOffset.y + layoutMeasurement.height >= contentSize.height - 4;
            setAba(noFim || linha >= posicoes.config ? 'config' : linha >= posicoes.midia ? 'midia' : 'membros');
          }}
          contentContainerStyle={[styles.conteudo, { paddingTop: alturaTopo + 8, paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {tela === 'mudancas' ? (
            <>
              <Text style={[styles.explicacao, { color: colors.textSecondary }]}>
                Quem foi adicionado, saiu ou foi removido do grupo nos últimos 60 dias.
              </Text>
              {mudancas.length ? (
                <Cartao>
                  {mudancas.map((m, i) => (
                    <Campos key={m.id} primeiro={!i} rotulo={dataDaLista(m.createdAt)} valor={m.content} />
                  ))}
                </Cartao>
              ) : (
                <Text style={[styles.vazio, { color: colors.textSecondary }]}>Nenhuma mudança de membros</Text>
              )}
            </>
          ) : null}

          {tela === 'adicionar' ? (
            <>
              <EscolherPessoas usuarios={fora} marcados={marcados} onAlternar={(id) => setMarcados((m) => alternar(m, id))} />
              <SheetPrimaryButton
                label={marcados.length ? `Adicionar (${marcados.length})` : 'Adicionar'}
                disabled={!marcados.length}
                loading={salvando}
                onPress={() =>
                  void fazer(() => chatApi.adicionarMembros(conversa.id, marcados), 'Erro ao adicionar').then((ok) => {
                    if (!ok) return;
                    setMarcados([]);
                    setTela('inicio');
                  })
                }
              />
            </>
          ) : null}

          {tela === 'editar' ? (
            <>
              <Campo value={nome} onChangeText={setNome} placeholder="Nome do grupo" maxLength={80} />
              <Campo value={descricao} onChangeText={setDescricao} placeholder="Descrição" multiline maxLength={300} />
              <SheetPrimaryButton
                label="Salvar"
                loading={salvando}
                disabled={!nome.trim()}
                onPress={() =>
                  void fazer(
                    () => chatApi.editarGrupo(conversa.id, { groupName: nome.trim(), groupDescription: descricao.trim() }),
                    'Erro ao salvar',
                  ).then((ok) => ok && setTela('inicio'))
                }
              />
            </>
          ) : null}

          {tela === 'inicio' ? (
            <>
              <TouchableOpacity style={styles.foto} disabled={!admin} onPress={trocarFoto} activeOpacity={0.8}>
                <ChatAvatar uri={fotoDaConversa(conversa, userId)} grupo={grupo} size={grupo ? 104 : 110} />
                {admin ? (
                  <View style={[styles.camera, { backgroundColor: colors.primary }]}>
                    <Camera size={15} color="#fff" />
                  </View>
                ) : null}
              </TouchableOpacity>
              <Text
                style={[styles.nome, { color: colors.text }]}
                onLayout={(e) => (posicoes.nome = e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
              >
                {nomeDaConversa(conversa, userId)}
              </Text>
              <Text style={[styles.detalhe, { color: colors.textSecondary }]} selectable={!grupo}>
                {grupo
                  ? `${participantes.length} ${participantes.length === 1 ? 'membro' : 'membros'}`
                  : pessoa?.email}
              </Text>
              {grupo && conversa.groupDescription ? (
                <TouchableOpacity onPress={() => setVerTudo((v) => !v)}>
                  <Text style={[styles.descricao, { color: colors.textSecondary }]} numberOfLines={verTudo ? undefined : 2}>
                    {conversa.groupDescription}
                  </Text>
                  {!verTudo && conversa.groupDescription.length > 70 ? (
                    <Text style={[styles.lerMais, { color: colors.primary }]}>Ler mais</Text>
                  ) : null}
                </TouchableOpacity>
              ) : null}

              <View style={styles.atalhos}>
                {admin ? <Atalho icon={UserPlus} label="Adicionar" onPress={() => setTela('adicionar')} /> : null}
                <Atalho icon={Search} label="Pesquisar" onPress={props.onBuscar} />
                <Atalho icon={Star} label="Favoritas" onPress={props.onFavoritas} />
                <Atalho icon={Palette} label="Tema" onPress={props.onTema} />
              </View>

              {!grupo ? (
                <>
                  {campos.length ? (
                    <Cartao>
                      {campos.map(([rotulo, valor], i) => (
                        <Campos key={rotulo} primeiro={!i} rotulo={rotulo} valor={valor} />
                      ))}
                    </Cartao>
                  ) : null}
                  <Cartao>
                    <Linha primeira icon={ImageIcon} label="Mídia, links e docs" valor={totalMidia} onPress={() => setTela('midia')} />
                    <Linha icon={Star} label="Favoritas" valor={favoritas} onPress={props.onFavoritas} />
                    <Linha icon={Hash} label="Tópicos" valor={props.totalTopicos} onPress={props.onTopicos} />
                  </Cartao>
                  <Cartao>
                    <Linha primeira icon={Search} label="Pesquisar na conversa" onPress={props.onBuscar} />
                    <Linha icon={props.silenciada ? BellOff : Bell} label="Notificações" valor={props.silenciada ? 'Silenciadas' : 'Ativas'} onPress={props.onSilenciar} />
                    <Linha icon={Palette} label="Tema da conversa" onPress={props.onTema} />
                    <Linha icon={Eraser} label="Limpar conversa" perigo onPress={props.onLimpar} />
                  </Cartao>
                </>
              ) : (
                <>
                  <View onLayout={(e) => (posicoes.abas = e.nativeEvent.layout.y)}>
                    <Abas atual={aba} onIr={irParaBloco} />
                  </View>

                  <View style={styles.bloco} onLayout={(e) => (posicoes.membros = e.nativeEvent.layout.y)}>
                      <View style={styles.contagem}>
                        <Text style={[styles.contagemTexto, { color: colors.textSecondary }]}>
                          {participantes.length} {participantes.length === 1 ? 'membro' : 'membros'}
                        </Text>
                        <TouchableOpacity
                          hitSlop={10}
                          accessibilityLabel="Buscar membro"
                          onPress={() => setBusca((v) => (v === null ? '' : null))}
                        >
                          <Search size={21} color={colors.text} />
                        </TouchableOpacity>
                      </View>
                      {busca !== null ? (
                        <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar membro..." sobreCinza />
                      ) : null}
                      <Cartao>
                        {admin ? (
                          <TouchableOpacity style={styles.membro} onPress={() => setTela('adicionar')}>
                            <View style={[styles.mais, { backgroundColor: fundo }]}>
                              <Plus size={22} color={colors.text} />
                            </View>
                            <View style={styles.membroCorpo}>
                              <Text style={[styles.linhaTexto, { color: colors.text }]}>Adicionar membros</Text>
                            </View>
                          </TouchableOpacity>
                        ) : null}
                        {membros.map((p, i) => {
                          const pode = admin && p.userId !== userId;
                          const setor = p.user.employee?.department;
                          return (
                            <TouchableOpacity
                              key={p.userId}
                              style={styles.membro}
                              disabled={!pode}
                              onPress={() => remover(p.userId, p.user.name)}
                            >
                              <ChatAvatar uri={p.user.profilePhotoUrl} size={42} />
                              <View
                                style={[
                                  styles.membroCorpo,
                                  admin || i ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fio } : null,
                                ]}
                              >
                                <View style={styles.cresce}>
                                  <Text style={[styles.membroNome, { color: colors.text }]} numberOfLines={1}>
                                    {p.userId === userId ? 'Você' : p.user.name}
                                  </Text>
                                  {setor ? (
                                    <Text style={[styles.setor, { color: colors.textSecondary }]} numberOfLines={1}>
                                      {setor}
                                    </Text>
                                  ) : null}
                                </View>
                                {p.isAdmin ? <Text style={[styles.valor, { color: colors.textSecondary }]}>Admin</Text> : null}
                                {pode ? <ChevronRight size={18} color={colors.textSecondary} /> : null}
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                        <Linha icon={List} label="Mostrar mudanças de membros" onPress={() => setTela('mudancas')} />
                      </Cartao>
                  </View>

                  <View style={styles.bloco} onLayout={(e) => (posicoes.midia = e.nativeEvent.layout.y)}>
                      <Text style={[styles.contagemTexto, styles.tituloBloco, { color: colors.textSecondary }]}>Mídia</Text>
                      <Cartao>
                        <Linha primeira icon={ImageIcon} label="Mídia, links e docs" valor={totalMidia} onPress={() => setTela('midia')} />
                        <Linha icon={Star} label="Favoritas" valor={favoritas} onPress={props.onFavoritas} />
                      </Cartao>
                  </View>

                  <View style={styles.bloco} onLayout={(e) => (posicoes.config = e.nativeEvent.layout.y)}>
                      <Text style={[styles.contagemTexto, styles.tituloBloco, { color: colors.textSecondary }]}>Configurações</Text>
                      <Cartao>
                        {admin ? <Linha primeira icon={Pencil} label="Editar nome e descrição" onPress={editar} /> : null}
                        {admin ? <Linha icon={Camera} label="Trocar foto" onPress={trocarFoto} /> : null}
                        <Linha primeira={!admin} icon={Search} label="Pesquisar na conversa" onPress={props.onBuscar} />
                        <Linha icon={props.silenciada ? BellOff : Bell} label="Notificações" valor={props.silenciada ? 'Silenciadas' : 'Ativas'} onPress={props.onSilenciar} />
                        <Linha icon={Palette} label="Tema da conversa" onPress={props.onTema} />
                        <Linha icon={Hash} label="Tópicos" valor={props.totalTopicos} onPress={props.onTopicos} />
                        {admin ? (
                          <View style={styles.chave}>
                            <Text style={[styles.linhaTexto, styles.cresce, { color: colors.text }]}>Só administradores enviam</Text>
                            <Switch
                              value={Boolean(conversa.onlyAdminsSend)}
                              disabled={salvando}
                              trackColor={{ true: colors.primary }}
                              onValueChange={(onlyAdminsSend) =>
                                void fazer(() => chatApi.editarGrupo(conversa.id, { onlyAdminsSend }), 'Erro ao salvar')
                              }
                            />
                          </View>
                        ) : null}
                      </Cartao>
                      <Cartao>
                        <Linha primeira icon={Eraser} label="Limpar conversa" perigo onPress={props.onLimpar} />
                        <Linha icon={LogOut} label="Sair do grupo" perigo onPress={sair} />
                      </Cartao>
                  </View>
                </>
              )}
            </>
          ) : null}
        </ScrollView>

        <View style={styles.topoFlutuante} pointerEvents="box-none">
          {rolado ? <FundoDoTopo /> : null}
          <View style={[styles.topo, { paddingTop: insets.top + 6 }]}>
            <View style={styles.lado}>
              <HeaderIconButton
                onPress={() => (tela === 'inicio' ? onClose() : setTela('inicio'))}
                accessibilityLabel="Voltar"
              >
                <ChevronLeft size={26} color={colors.text} />
              </HeaderIconButton>
            </View>
            <Text style={[styles.topoTitulo, { color: colors.text }]} numberOfLines={1}>
              {grupo && tela === 'inicio' && semNome ? nomeDaConversa(conversa, userId) : titulos[tela]}
            </Text>
            <View style={[styles.lado, styles.direita]}>
              {grupo && tela === 'inicio' ? (
                <HeaderIconButton onPress={() => setMenu(true)} accessibilityLabel="Mais opções">
                  <MoreHorizontal size={22} color={colors.text} />
                </HeaderIconButton>
              ) : null}
            </View>
          </View>
          {presas && grupo && tela === 'inicio' ? (
            <View style={styles.abasPresas}>
              <Abas atual={aba} onIr={irParaBloco} />
            </View>
          ) : null}
        </View>

        <MenuSuspenso
          visible={menu}
          onClose={() => setMenu(false)}
          itens={[
            ...(admin
              ? [
                  { icon: UserPlus, label: 'Adicionar membros', onPress: () => setTela('adicionar') },
                  { icon: Pencil, label: 'Editar nome e descrição', onPress: editar },
                  // O seletor de fotos só abre depois que o menu sai da tela.
                  { icon: Camera, label: 'Trocar foto', onPress: () => setTimeout(trocarFoto, 360) },
                ]
              : []),
            { icon: LogOut, label: 'Sair do grupo', perigo: true, onPress: () => setTimeout(sair, 360) },
          ]}
        />
      </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  cresce: { flex: 1, minWidth: 0 },
  topo: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8 },
  lado: { width: 48 },
  direita: { alignItems: 'flex-end' },
  topoTitulo: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700' },
  conteudo: { paddingHorizontal: 16, paddingTop: 8, gap: 14 },
  foto: { alignSelf: 'center' },
  camera: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nome: { fontSize: 26, fontWeight: '800', textAlign: 'center', letterSpacing: -0.4 },
  detalhe: { fontSize: 15, textAlign: 'center', marginTop: -9 },
  descricao: { fontSize: 15, textAlign: 'center' },
  lerMais: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  atalhos: { flexDirection: 'row', justifyContent: 'space-evenly', marginVertical: 6 },
  atalho: { alignItems: 'center', gap: 7, minWidth: 72 },
  atalhoBotao: { width: 66, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  atalhoTexto: { fontSize: 13 },
  cartao: { borderRadius: 18, paddingLeft: 16, overflow: 'hidden' },
  chave: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  linhaCorpo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingRight: 14, paddingVertical: 10 },
  linhaTexto: { flexShrink: 1, flexGrow: 1, fontSize: 16 },
  valor: { fontSize: 14.5 },
  abas: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  aba: { height: 38, borderRadius: 19, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  abaTexto: { fontSize: 15, fontWeight: '700' },
  topoFlutuante: { position: 'absolute', top: 0, left: 0, right: 0 },
  topoFio: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  abasPresas: { paddingBottom: 8 },
  bloco: { gap: 14 },
  tituloBloco: { paddingHorizontal: 12, marginTop: 6 },
  contagem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12 },
  contagemTexto: { fontSize: 16, fontWeight: '700' },
  membro: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  mais: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  membroCorpo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 58, paddingRight: 14 },
  setor: { fontSize: 13, marginTop: 1 },
  membroNome: { fontSize: 16 },
  explicacao: { fontSize: 15, lineHeight: 21, paddingHorizontal: 6 },
  campo: { paddingVertical: 10, paddingRight: 14, gap: 2 },
  campoValor: { fontSize: 16 },
  grade: { flexDirection: 'row', flexWrap: 'wrap' },
  quadro: { width: '33.333%', aspectRatio: 1, padding: 1.5 },
  quadroImagem: { width: '100%', height: '100%', borderRadius: 8 },
  vazio: { textAlign: 'center', paddingVertical: 24 },
});
