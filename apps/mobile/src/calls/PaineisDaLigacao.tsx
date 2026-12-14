import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Check, Hand, Lock, LockOpen, MicOff, Search, UserMinus, UserPlus, X } from 'lucide-react-native';
import { ChatAvatar } from '../chat/ui';
import { chatApi } from '../chat/api';

/** Mesmas cores dos painéis da chamada no site. */
const PAINEL = '#1e1f20';
const LINHA = '#2b2d2f';
const AZUL = '#a8c7fa';
const AZUL_ESCURO = '#062e6f';

export type PessoaDoPainel = {
  id: string;
  nome: string;
  foto?: string | null;
  mudo: boolean;
  mao: boolean;
  eu?: boolean;
};

function Cabecalho({ titulo, onFechar }: { titulo: string; onFechar: () => void }) {
  return (
    <View style={styles.cabecalho}>
      <Text style={styles.titulo}>{titulo}</Text>
      <TouchableOpacity onPress={onFechar} style={styles.fechar} accessibilityLabel="Fechar painel" hitSlop={8}>
        <X size={22} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

/** Controles de quem criou a ligação em grupo (sem eles, o painel só mostra quem está). */
export type ControlesDoDono = {
  trancada: boolean;
  aguardando: { id: string; nome: string; foto?: string | null }[];
  onTrancar: (valor: boolean) => void;
  onSilenciar: (id: string) => void;
  onRemover: (id: string) => void;
  onAceitar: (id: string) => void;
};

/** Quem está na ligação, com microfone e mão levantada; dá para chamar mais gente (igual ao site). */
export function PainelPessoas({
  pessoas,
  onAdicionar,
  onFechar,
  dono,
}: {
  dono?: ControlesDoDono;
  pessoas: PessoaDoPainel[];
  /** Sem valor, a ligação ainda não começou e não dá para chamar ninguém. */
  onAdicionar?: () => void;
  onFechar: () => void;
}) {
  const insets = useSafeAreaInsets();
  // Remover pede um segundo toque (um alerta do sistema ficaria atrás da tela da ligação).
  const [removendo, setRemovendo] = useState<string | null>(null);
  return (
    <View style={[styles.folha, { paddingBottom: insets.bottom + 12 }]}>
      <Cabecalho titulo="Pessoas" onFechar={onFechar} />
      {onAdicionar ? (
        <TouchableOpacity style={styles.adicionar} onPress={onAdicionar} activeOpacity={0.8}>
          <UserPlus size={20} color={AZUL_ESCURO} />
          <Text style={styles.adicionarTexto}>Adicionar pessoas</Text>
        </TouchableOpacity>
      ) : null}
      {dono ? (
        <TouchableOpacity style={styles.trancar} onPress={() => dono.onTrancar(!dono.trancada)} activeOpacity={0.8}>
          {dono.trancada ? <LockOpen size={18} color="#ffffff" /> : <Lock size={18} color="#ffffff" />}
          <Text style={styles.trancarTexto}>{dono.trancada ? 'Liberar novas entradas' : 'Bloquear novas entradas'}</Text>
        </TouchableOpacity>
      ) : null}
      {dono?.aguardando.length ? (
        <View>
          <Text style={styles.secao}>Aguardando para entrar · {dono.aguardando.length}</Text>
          {dono.aguardando.map((a) => (
            <View key={a.id} style={styles.linha}>
              <ChatAvatar uri={a.foto} size={40} />
              <Text style={styles.nome} numberOfLines={1}>
                {a.nome}
              </Text>
              <TouchableOpacity style={styles.aceitar} onPress={() => dono.onAceitar(a.id)}>
                <Text style={styles.aceitarTexto}>Aceitar</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={styles.secao}>Na chamada · {pessoas.length}</Text>
      <FlatList
        data={pessoas}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <View style={styles.linha}>
            <ChatAvatar uri={item.foto} size={40} />
            <Text style={styles.nome} numberOfLines={1}>
              {item.eu ? `${item.nome} (você)` : item.nome}
            </Text>
            {item.mao ? <Hand size={18} color="#81c995" accessibilityLabel="Mão levantada" /> : null}
            {item.mudo ? <MicOff size={18} color="#f28b82" accessibilityLabel="Microfone desligado" /> : null}
            {dono && !item.eu ? (
              <>
                {!item.mudo ? (
                  <TouchableOpacity
                    style={styles.acao}
                    onPress={() => dono.onSilenciar(item.id)}
                    accessibilityLabel={`Silenciar ${item.nome}`}
                  >
                    <MicOff size={17} color="#ffffff" />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.acao, removendo === item.id && styles.acaoConfirmar]}
                  onPress={() => {
                    if (removendo !== item.id) return setRemovendo(item.id);
                    setRemovendo(null);
                    dono.onRemover(item.id);
                  }}
                  accessibilityLabel={`Remover ${item.nome} da chamada`}
                >
                  {removendo === item.id ? (
                    <Text style={styles.acaoTexto}>Remover?</Text>
                  ) : (
                    <UserMinus size={17} color="#ffffff" />
                  )}
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

/** Escolher quem chamar para a ligação (na ligação a dois, ela passa a ser em grupo). */
export function PainelAdicionar({
  naChamada,
  onConvidar,
  onFechar,
}: {
  /** Ids de quem já está na ligação (eu incluído): não aparecem na lista. */
  naChamada: string[];
  onConvidar: (ids: string[]) => void;
  onFechar: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const { data: usuarios, isLoading } = useQuery({ queryKey: ['chat', 'usuarios'], queryFn: chatApi.usuarios });

  const lista = useMemo(() => {
    const termo = busca
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    return (usuarios ?? [])
      .filter((u) => !naChamada.includes(u.id))
      .filter(
        (u) =>
          !termo ||
          (u.name ?? '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .includes(termo),
      )
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'pt-BR'));
  }, [usuarios, naChamada, busca]);

  const alternar = (id: string) =>
    setMarcados((antes) => (antes.includes(id) ? antes.filter((x) => x !== id) : [...antes, id]));

  return (
    <View style={[styles.folha, { paddingBottom: insets.bottom + 12 }]}>
      <Cabecalho titulo="Adicionar pessoas" onFechar={onFechar} />
      <View style={styles.busca}>
        <Search size={18} color="#9aa0a6" />
        <TextInput
          value={busca}
          onChangeText={setBusca}
          placeholder="Buscar pelo nome"
          placeholderTextColor="#9aa0a6"
          style={styles.buscaCampo}
          autoCorrect={false}
        />
      </View>
      {isLoading ? (
        <ActivityIndicator color="#ffffff" style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={lista}
          keyExtractor={(u) => u.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.vazio}>Ninguém encontrado</Text>}
          renderItem={({ item }) => {
            const marcado = marcados.includes(item.id);
            return (
              <TouchableOpacity style={styles.linha} onPress={() => alternar(item.id)} activeOpacity={0.7}>
                <ChatAvatar uri={item.profilePhotoUrl} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.nome} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.employee?.department ? (
                    <Text style={styles.sub} numberOfLines={1}>
                      {item.employee.department}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.marca, marcado && styles.marcaLigada]}>
                  {marcado ? <Check size={16} color={AZUL_ESCURO} strokeWidth={3} /> : null}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
      <TouchableOpacity
        style={[styles.convidar, marcados.length === 0 && { opacity: 0.4 }]}
        disabled={marcados.length === 0}
        onPress={() => onConvidar(marcados)}
        activeOpacity={0.8}
      >
        <Text style={styles.convidarTexto}>
          {marcados.length > 1 ? `Chamar ${marcados.length} pessoas` : 'Chamar'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  folha: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: '22%',
    backgroundColor: PAINEL,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    zIndex: 20,
    elevation: 20,
  },
  cabecalho: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 12 },
  titulo: { flex: 1, color: '#ffffff', fontSize: 18, fontWeight: '700' },
  fechar: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: LINHA },
  adicionar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'flex-start',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: AZUL,
    marginBottom: 14,
  },
  trancar: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 14, borderRadius: 10, backgroundColor: LINHA, marginBottom: 14 },
  trancarTexto: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  aceitar: { height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: AZUL, justifyContent: 'center' },
  aceitarTexto: { color: AZUL_ESCURO, fontSize: 14, fontWeight: '700' },
  acao: { minWidth: 34, height: 34, paddingHorizontal: 8, borderRadius: 17, backgroundColor: LINHA, alignItems: 'center', justifyContent: 'center' },
  acaoConfirmar: { backgroundColor: '#c5221f' },
  acaoTexto: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  adicionarTexto: { color: AZUL_ESCURO, fontSize: 15, fontWeight: '700' },
  secao: { color: '#9aa0a6', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 6 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  nome: { flex: 1, color: '#ffffff', fontSize: 15, fontWeight: '600' },
  sub: { color: '#9aa0a6', fontSize: 12.5, marginTop: 1 },
  busca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: LINHA,
    marginBottom: 8,
  },
  buscaCampo: { flex: 1, color: '#ffffff', fontSize: 15, paddingVertical: 0 },
  vazio: { color: '#9aa0a6', textAlign: 'center', marginTop: 24 },
  marca: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#5f6368',
    alignItems: 'center',
    justifyContent: 'center',
  },
  marcaLigada: { backgroundColor: AZUL, borderColor: AZUL },
  convidar: {
    height: 48,
    borderRadius: 10,
    backgroundColor: AZUL,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  convidarTexto: { color: AZUL_ESCURO, fontSize: 16, fontWeight: '700' },
});
