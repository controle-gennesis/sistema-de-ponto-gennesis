import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { chatApi, chaves } from './api';
import { combina, ehGennecy, ehGrupo } from './format';
import type { ChatUser } from './types';
import { ChatAvatar, useCoresChat } from './ui';
import { useOnline } from './presenca';

/** Pessoas do sistema, no mesmo desenho da lista de conversas: frequentes primeiro, depois todas em ordem. */
export default function ListaDeContatos({
  busca,
  onEscolher,
  onNovoGrupo,
}: {
  busca: string;
  onEscolher: (userId: string) => void;
  /** Com ela, aparece o bloco "Novo grupo" no alto. */
  onNovoGrupo?: () => void;
}) {
  const { colors, linha } = useCoresChat();
  const userId = useAuth().user?.id;
  const estaOnline = useOnline();
  const { data: usuarios = [], isLoading } = useQuery({ queryKey: chaves.usuarios, queryFn: chatApi.usuarios, staleTime: 60_000 });
  const { data: conversas = [] } = useQuery({ queryKey: chaves.lista, queryFn: chatApi.conversas });

  const procurando = Boolean(busca.trim());
  const visiveis = usuarios
    .filter((u) => !ehGennecy(u) && (combina(u.name, busca) || combina(u.employee?.department, busca)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  // Com quem se falou por último (só sem busca).
  const frequentes = procurando
    ? []
    : conversas
        .filter((c) => !ehGrupo(c) && c.lastMessageAt)
        .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)))
        .map((c) => visiveis.find((u) => u.id !== userId && (u.id === c.initiator?.id || u.id === c.recipient?.id)))
        .filter((u): u is ChatUser => Boolean(u))
        .slice(0, 5);

  const titulo = (texto: string) => <Text style={[styles.secao, { color: colors.textSecondary }]}>{texto}</Text>;
  // A divisória começa no texto, como na lista de conversas.
  const divisa = <View style={[styles.divisa, { backgroundColor: linha }]} />;
  const contatos = (nome: string, lista: ChatUser[]) =>
    lista.length ? (
      <>
        {titulo(nome)}
        {lista.map((u, i) => (
          <View key={u.id}>
            {i ? divisa : null}
            <TouchableOpacity style={styles.contato} activeOpacity={0.7} onPress={() => onEscolher(u.id)}>
              <ChatAvatar uri={u.profilePhotoUrl} size={56} online={estaOnline(u)} />
              <View style={styles.texto}>
                <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                  {u.name}
                </Text>
                {u.employee?.department ? (
                  <Text style={[styles.setor, { color: colors.textSecondary }]} numberOfLines={1}>
                    {u.employee.department}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
          </View>
        ))}
      </>
    ) : null;

  return (
    <ScrollView style={styles.cheio} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {onNovoGrupo && !procurando ? (
        <TouchableOpacity style={[styles.contato, styles.novoGrupo]} activeOpacity={0.7} onPress={onNovoGrupo}>
          <ChatAvatar grupo size={56} />
          <View style={styles.texto}>
            <Text style={[styles.nome, { color: colors.text }]}>Novo grupo</Text>
          </View>
          <ChevronRight size={19} color={colors.textSecondary} strokeWidth={2} />
        </TouchableOpacity>
      ) : null}
      {isLoading ? titulo('Carregando...') : null}
      {contatos('Contatos frequentes', frequentes)}
      {contatos(procurando ? 'Resultados' : 'Todos os contatos', visiveis)}
      {procurando && !isLoading && !visiveis.length ? titulo('Nenhuma pessoa encontrada') : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cheio: { flex: 1 },
  novoGrupo: { marginTop: 6 },
  secao: { fontSize: 13, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 18, marginBottom: 4 },
  contato: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  texto: { flex: 1, minWidth: 0 },
  nome: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  setor: { fontSize: 14, marginTop: 3 },
  divisa: { height: StyleSheet.hairlineWidth, marginLeft: 68 },
});
