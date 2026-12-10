import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Info, MessageCircle, Phone, Video, type LucideIcon } from 'lucide-react-native';
import SheetModal from '../components/SheetModal';
import { chatApi } from './api';
import type { ChatUser } from './types';
import { ChatAvatar, depoisDeFechar, useCoresChat } from './ui';

/** Cartão de uma pessoa do grupo (tocar no nome dela): conversar, ligar e ver os dados. */
export default function PessoaSheet({
  pessoa,
  online,
  onClose,
  onConversar,
  onLigar,
}: {
  /** `null` mantém a folha fechada. */
  pessoa: ChatUser | null;
  online?: boolean;
  onClose: () => void;
  onConversar: (userId: string) => void;
  onLigar: (pessoa: ChatUser, video: boolean) => void;
}) {
  const { colors, campo } = useCoresChat();
  /** Guarda a última pessoa, para a folha não esvaziar enquanto fecha. */
  const [atual, setAtual] = useState(pessoa);
  const [dados, setDados] = useState(false);

  useEffect(() => {
    if (!pessoa) return;
    setAtual(pessoa);
    setDados(false);
  }, [pessoa]);

  const contato = useQuery({
    queryKey: ['chat', 'contato', atual?.id],
    queryFn: () => chatApi.contato(atual!.id),
    enabled: Boolean(atual?.id),
    staleTime: 5 * 60 * 1000,
  });
  const telefone = contato.data?.telefone;
  const campos = (
    [
      ['Cargo', atual?.employee?.position],
      ['Setor', atual?.employee?.department],
      ['E-mail', contato.data?.email ?? atual?.email],
      ['Telefone', telefone],
    ] as [string, string | null | undefined][]
  ).filter((c): c is [string, string] => Boolean(c[1]));

  /** Fecha o cartão antes: o iPhone não mostra duas janelas ao mesmo tempo. */
  const sairE = (acao: () => void) => () => {
    onClose();
    depoisDeFechar(acao);
  };

  const botao = (Icone: LucideIcon, rotulo: string, acao: () => void) => (
    <TouchableOpacity style={styles.acao} activeOpacity={0.6} onPress={sairE(acao)}>
      <View style={[styles.circulo, { backgroundColor: campo }]}>
        <Icone size={23} color={colors.text} strokeWidth={1.9} />
      </View>
      <Text style={[styles.rotulo, { color: colors.text }]}>{rotulo}</Text>
    </TouchableOpacity>
  );

  return (
    <SheetModal visible={Boolean(pessoa)} onClose={onClose} title="" fecharNoCanto>
      {atual ? (
        <>
          <View style={styles.topo}>
            <ChatAvatar uri={atual.profilePhotoUrl} size={96} online={online} />
            <Text style={[styles.nome, { color: colors.text }]} numberOfLines={2}>
              {atual.name}
            </Text>
            {telefone || atual.employee?.department ? (
              <Text style={[styles.subtitulo, { color: colors.textSecondary }]} numberOfLines={1}>
                {telefone || atual.employee?.department}
              </Text>
            ) : null}
          </View>

          <View style={styles.acoes}>
            {botao(MessageCircle, 'Conversar', () => onConversar(atual.id))}
            {botao(Phone, 'Ligar', () => onLigar(atual, false))}
            {botao(Video, 'Vídeo', () => onLigar(atual, true))}
          </View>

          <View style={[styles.cartao, { backgroundColor: campo }]}>
            <TouchableOpacity style={styles.linha} activeOpacity={0.6} onPress={() => setDados((v) => !v)}>
              <Info size={21} color={colors.text} strokeWidth={1.9} />
              <Text style={[styles.linhaTexto, { color: colors.text }]}>Dados</Text>
            </TouchableOpacity>
            {dados
              ? campos.map(([nome, valor]) => (
                  <View key={nome} style={styles.campo}>
                    <Text style={[styles.campoNome, { color: colors.textSecondary }]}>{nome}</Text>
                    <Text style={[styles.campoValor, { color: colors.text }]} selectable>
                      {valor}
                    </Text>
                  </View>
                ))
              : null}
            {dados && !campos.length ? (
              <Text style={[styles.campo, styles.campoNome, { color: colors.textSecondary }]}>
                {contato.isLoading ? 'Carregando…' : 'Sem dados cadastrados.'}
              </Text>
            ) : null}
          </View>
        </>
      ) : null}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  topo: { alignItems: 'center', paddingTop: 6, paddingBottom: 20 },
  nome: { fontSize: 23, fontWeight: '800', marginTop: 12, textAlign: 'center' },
  subtitulo: { fontSize: 15, marginTop: 3 },
  acoes: { flexDirection: 'row', justifyContent: 'center', gap: 30, marginBottom: 20 },
  acao: { alignItems: 'center', gap: 7 },
  circulo: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  rotulo: { fontSize: 13 },
  cartao: { borderRadius: 22, paddingHorizontal: 18, marginBottom: 6 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 },
  linhaTexto: { fontSize: 16 },
  campo: { paddingBottom: 14 },
  campoNome: { fontSize: 12.5 },
  campoValor: { fontSize: 15.5, marginTop: 2 },
});
