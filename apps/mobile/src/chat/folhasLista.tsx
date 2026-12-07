import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Pencil, Plus } from 'lucide-react-native';
import ListaDeContatos from './ListaDeContatos';
import * as ImagePicker from 'expo-image-picker';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { showAppToast } from '../components/AppToast';
import { chatApi, chaves } from './api';
import { combina, ehGennecy, nomeDaConversa, fotoDaConversa, ehGrupo } from './format';
import type { ListaDeConversas } from './armazenamento';
import type { ArquivoLocal, ChatUser, Conversa } from './types';
import { Campo, CampoBusca, ChatAvatar, LinhaPessoa, Opcao, Opcoes, useCoresChat } from './ui';

export const erro = (e: unknown, padrao: string) =>
  showAppToast({ type: 'error', text1: (e instanceof Error && e.message) || padrao });

export async function escolherFoto(): Promise<ArquivoLocal | null> {
  const permissao = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (permissao.status !== 'granted') {
    showAppToast({ type: 'error', text1: 'Libere o acesso às fotos nas configurações.' });
    return null;
  }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  return { uri: a.uri, name: a.fileName || `foto-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg', size: a.fileSize };
}

export function useUsuarios(ativo: boolean) {
  return useQuery({ queryKey: chaves.usuarios, queryFn: chatApi.usuarios, enabled: ativo, staleTime: 60_000 });
}

/** Escolha de várias pessoas com busca (grupo novo e adicionar ao grupo). */
export function EscolherPessoas({
  usuarios,
  marcados,
  onAlternar,
  altura,
}: {
  usuarios: ChatUser[];
  marcados: string[];
  onAlternar: (id: string) => void;
  /** Altura máxima da lista, quando ela é a tela principal. */
  altura?: number;
}) {
  const [busca, setBusca] = useState('');
  const visiveis = usuarios.filter(
    (u) => !ehGennecy(u) && (combina(u.name, busca) || combina(u.employee?.department, busca)),
  );
  return (
    <>
      <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar pessoa..." />
      <ScrollView style={[styles.lista, altura ? { maxHeight: altura } : null]} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {visiveis.map((u) => (
          <LinhaPessoa
            key={u.id}
            nome={u.name}
            detalhe={u.employee?.department ?? undefined}
            foto={u.profilePhotoUrl}
            marcado={marcados.includes(u.id)}
            onPress={() => onAlternar(u.id)}
          />
        ))}
      </ScrollView>
    </>
  );
}

export const alternar = (lista: string[], id: string) =>
  lista.includes(id) ? lista.filter((i) => i !== id) : [...lista, id];

/** Nova conversa direta ou novo grupo. */
export function NovaConversaSheet({
  visible,
  onClose,
  onAbrir,
}: {
  visible: boolean;
  onClose: () => void;
  onAbrir: (chatId: string) => void;
}) {
  const { colors } = useCoresChat();
  const queryClient = useQueryClient();
  const { height: alturaDaTela } = useWindowDimensions();
  const { data: usuarios = [] } = useUsuarios(visible);
  // Grupo em duas etapas: primeiro as pessoas, depois foto, nome e descrição.
  const [modo, setModo] = useState<'direta' | 'pessoas' | 'dados'>('direta');
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [foto, setFoto] = useState<ArquivoLocal | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (visible) return;
    setModo('direta');
    setBusca('');
    setMarcados([]);
    setNome('');
    setDescricao('');
    setFoto(null);
  }, [visible]);

  const abrir = async (acao: () => Promise<Conversa>, falha: string) => {
    if (salvando) return;
    setSalvando(true);
    try {
      const conversa = await acao();
      await queryClient.invalidateQueries({ queryKey: chaves.lista });
      onClose();
      onAbrir(conversa.id);
    } catch (e) {
      erro(e, falha);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <SheetModal
      visible={visible}
      tituloCentro={modo === 'direta'}
      onClose={onClose}
      title={modo === 'direta' ? 'Nova conversa' : modo === 'pessoas' ? 'Adicionar participantes' : 'Novo grupo'}
      onBack={modo === 'direta' ? undefined : () => setModo(modo === 'dados' ? 'pessoas' : 'direta')}
      size="tall"
      scroll={modo !== 'direta'}
    >
      {modo === 'direta' ? (
        <View style={styles.cheio}>
          <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar usuário..." />
          <ListaDeContatos
            busca={busca}
            onEscolher={(id) => void abrir(() => chatApi.abrirDireta(id), 'Erro ao abrir conversa')}
            onNovoGrupo={() => setModo('pessoas')}
          />
        </View>
      ) : modo === 'pessoas' ? (
        <>
          <EscolherPessoas
            usuarios={usuarios}
            marcados={marcados}
            onAlternar={(id) => setMarcados((m) => alternar(m, id))}
            altura={alturaDaTela * 0.55}
          />
          <SheetPrimaryButton
            label={marcados.length ? `Próximo (${marcados.length})` : 'Próximo'}
            disabled={marcados.length === 0}
            onPress={() => setModo('dados')}
          />
        </>
      ) : (
        <>
          <TouchableOpacity
            style={styles.fotoGrupo}
            onPress={() => void escolherFoto().then((f) => f && setFoto(f))}
            accessibilityLabel="Escolher foto do grupo"
          >
            <ChatAvatar uri={foto?.uri} grupo size={84} />
            <View style={[styles.camera, { backgroundColor: colors.text }]}>
              <Camera size={14} color={colors.surface} />
            </View>
          </TouchableOpacity>
          <Campo value={nome} onChangeText={setNome} placeholder="Nome do grupo" maxLength={80} />
          <Campo value={descricao} onChangeText={setDescricao} placeholder="Descrição (opcional)" maxLength={300} />
          <SheetPrimaryButton
            label={`Criar grupo (${marcados.length})`}
            loading={salvando}
            disabled={!nome.trim() || marcados.length === 0}
            onPress={() =>
              void abrir(
                () =>
                  chatApi.criarGrupo({
                    nome: nome.trim(),
                    descricao: descricao.trim(),
                    participantes: marcados,
                    foto: foto ?? undefined,
                  }),
                'Erro ao criar grupo',
              )
            }
          />
        </>
      )}
    </SheetModal>
  );
}

/** Listas criadas pela pessoa: criar, renomear, escolher conversas e excluir. */
export function ListasSheet({
  visible,
  onClose,
  listas,
  conversas,
  userId,
  onSalvar,
  onExcluir,
}: {
  visible: boolean;
  onClose: () => void;
  listas: ListaDeConversas[];
  conversas: Conversa[];
  userId: string;
  onSalvar: (l: ListaDeConversas) => void;
  onExcluir: (id: string) => void;
}) {
  const [edicao, setEdicao] = useState<ListaDeConversas | null>(null);
  const [busca, setBusca] = useState('');

  useEffect(() => {
    if (!visible) {
      setEdicao(null);
      setBusca('');
    }
  }, [visible]);

  const existe = edicao ? listas.some((l) => l.id === edicao.id) : false;

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={edicao ? (existe ? 'Editar lista' : 'Nova lista') : 'Minhas listas'}
      onBack={edicao ? () => setEdicao(null) : undefined}
      size="tall"
    >
      {edicao ? (
        <>
          <Campo
            value={edicao.nome}
            onChangeText={(nome) => setEdicao({ ...edicao, nome })}
            placeholder="Nome da lista"
            maxLength={40}
          />
          <CampoBusca value={busca} onChangeText={setBusca} placeholder="Buscar conversa..." />
          <ScrollView style={styles.lista} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {conversas
              .filter((c) => combina(nomeDaConversa(c, userId), busca))
              .map((c) => (
                <LinhaPessoa
                  key={c.id}
                  nome={nomeDaConversa(c, userId)}
                  foto={fotoDaConversa(c, userId)}
                  grupo={ehGrupo(c)}
                  marcado={edicao.chatIds.includes(c.id)}
                  onPress={() => setEdicao({ ...edicao, chatIds: alternar(edicao.chatIds, c.id) })}
                />
              ))}
          </ScrollView>
          <SheetPrimaryButton
            label="Salvar"
            disabled={!edicao.nome.trim()}
            onPress={() => {
              onSalvar({ ...edicao, nome: edicao.nome.trim() });
              setEdicao(null);
            }}
          />
          {existe ? (
            <TouchableOpacity
              style={styles.excluir}
              onPress={() => {
                onExcluir(edicao.id);
                setEdicao(null);
              }}
            >
              <Text style={styles.excluirTexto}>Excluir lista</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : (
        <Opcoes>
          {listas.map((l) => (
            <Opcao key={l.id} icon={Pencil} label={l.nome} onPress={() => setEdicao(l)} />
          ))}
          <Opcao
            icon={Plus}
            label="Nova lista"
            onPress={() => setEdicao({ id: `l${Date.now()}`, nome: '', chatIds: [] })}
          />
        </Opcoes>
      )}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  lista: { maxHeight: 300, marginVertical: 8 },
  fotoGrupo: { alignSelf: 'center', marginBottom: 14 },
  camera: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  excluir: { alignItems: 'center', paddingVertical: 14 },
  excluirTexto: { color: '#dc2626', fontSize: 15, fontWeight: '700' },
});
