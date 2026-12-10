import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Hash, Pencil, Plus, Trash2 } from 'lucide-react-native';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { chatApi, chaves } from './api';
import { erro } from './folhasLista';
import { dataDaLista } from './format';
import type { Topico } from './types';
import { Opcao, Opcoes, useCoresChat } from './ui';

/** Por onde a folha abre: a lista (dados da conversa), um tópico novo ou as opções de um tópico. */
export type AberturaDosTopicos = { tela: 'lista' } | { tela: 'novo' } | { tela: 'opcoes'; topico: Topico };

type Tela = AberturaDosTopicos | { tela: 'editar' | 'excluir'; topico: Topico };

/** Tudo sobre tópicos numa folha só: listar, criar, renomear e excluir. */
export default function TopicosSheet({
  abertura,
  onClose,
  chatId,
  topicos,
  podeExcluir,
  onCriado,
  onExcluido,
}: {
  /** `null` mantém a folha fechada. */
  abertura: AberturaDosTopicos | null;
  onClose: () => void;
  chatId: string;
  topicos: Topico[];
  podeExcluir: boolean;
  onCriado: (topicId: string) => void;
  onExcluido: (topicId: string) => void;
}) {
  const { colors, campo } = useCoresChat();
  const queryClient = useQueryClient();
  const [tela, setTela] = useState<Tela>({ tela: 'lista' });
  const [titulo, setTitulo] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!abertura) return;
    setTela(abertura);
    setTitulo('');
  }, [abertura]);

  const daLista = abertura?.tela === 'lista';
  const topico = 'topico' in tela ? tela.topico : null;
  const voltar =
    tela.tela === 'editar' || tela.tela === 'excluir'
      ? () => setTela({ tela: 'opcoes', topico: tela.topico })
      : daLista && tela.tela !== 'lista'
        ? () => setTela({ tela: 'lista' })
        : undefined;

  const atualizar = () => {
    void queryClient.invalidateQueries({ queryKey: chaves.topicos(chatId) });
    void queryClient.invalidateQueries({ queryKey: chaves.conversa(chatId) });
  };
  /** Terminou uma ação: quem veio da lista volta para ela, o resto fecha. */
  const concluir = () => (daLista ? setTela({ tela: 'lista' }) : onClose());

  const salvar = () => {
    setSalvando(true);
    const nome = titulo.trim();
    (topico ? chatApi.renomearTopico(chatId, topico.id, nome) : chatApi.criarTopico(chatId, nome))
      .then((salvo) => {
        atualizar();
        if (!topico) onCriado(salvo.id);
        concluir();
      })
      .catch((e) => erro(e, topico ? 'Erro ao editar tópico' : 'Erro ao criar tópico'))
      .finally(() => setSalvando(false));
  };

  const excluir = (id: string) => {
    setSalvando(true);
    chatApi
      .excluirTopico(chatId, id)
      .then(() => {
        onExcluido(id);
        atualizar();
        concluir();
      })
      .catch((e) => erro(e, 'Erro ao excluir tópico'))
      .finally(() => setSalvando(false));
  };

  const titulos = {
    lista: 'Tópicos',
    novo: 'Novo tópico',
    opcoes: topico?.title ?? '',
    editar: 'Editar tópico',
    excluir: 'Excluir tópico?',
  };

  return (
    <SheetModal visible={Boolean(abertura)} onClose={onClose} onBack={voltar} title={titulos[tela.tela]}>
      {tela.tela === 'lista' ? (
        <>
          {topicos.length ? (
            <View style={styles.lista}>
              {topicos.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={styles.linha}
                  activeOpacity={0.6}
                  onPress={() => setTela({ tela: 'opcoes', topico: t })}
                >
                  <View style={[styles.icone, { backgroundColor: campo }]}>
                    <Hash size={19} color={colors.textSecondary} />
                  </View>
                  <View style={styles.textos}>
                    <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
                      {t.title}
                    </Text>
                    <Text style={[styles.resumo, { color: colors.textSecondary }]} numberOfLines={1}>
                      {t.messageCount ? `${t.messageCount} ${t.messageCount === 1 ? 'mensagem' : 'mensagens'}` : 'Sem mensagens'}
                      {t.lastMessageAt ? ` · ${dataDaLista(t.lastMessageAt)}` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <Text style={[styles.texto, { color: colors.textSecondary }]}>
              Nenhum tópico ainda. Use tópicos para separar os assuntos da conversa.
            </Text>
          )}
          <SheetPrimaryButton
            label="Novo tópico"
            onPress={() => {
              setTitulo('');
              setTela({ tela: 'novo' });
            }}
          />
        </>
      ) : null}

      {tela.tela === 'opcoes' ? (
        <Opcoes>
          <Opcao
            icon={Pencil}
            label="Editar nome"
            onPress={() => {
              setTitulo(tela.topico.title);
              setTela({ tela: 'editar', topico: tela.topico });
            }}
          />
          {podeExcluir ? (
            <Opcao icon={Trash2} label="Excluir tópico" perigo onPress={() => setTela({ tela: 'excluir', topico: tela.topico })} />
          ) : null}
        </Opcoes>
      ) : null}

      {tela.tela === 'novo' || tela.tela === 'editar' ? (
        <>
          <TextInput
            style={[styles.entrada, { backgroundColor: campo, color: colors.text }]}
            value={titulo}
            onChangeText={setTitulo}
            placeholder="Assunto do tópico"
            placeholderTextColor={colors.textSecondary}
            maxLength={80}
            autoFocus
          />
          <SheetPrimaryButton
            label={tela.tela === 'editar' ? 'Salvar' : 'Criar tópico'}
            loading={salvando}
            disabled={titulo.trim().length < 2}
            onPress={salvar}
          />
        </>
      ) : null}

      {tela.tela === 'excluir' ? (
        <>
          <Text style={[styles.texto, { color: colors.textSecondary }]}>
            "{tela.topico.title}" será excluído. As mensagens continuam na conversa.
          </Text>
          <SheetPrimaryButton label="Excluir tópico" loading={salvando} onPress={() => excluir(tela.topico.id)} />
          <TouchableOpacity style={styles.cancelar} onPress={() => setTela({ tela: 'opcoes', topico: tela.topico })}>
            <Text style={[styles.cancelarTexto, { color: colors.textSecondary }]}>Cancelar</Text>
          </TouchableOpacity>
        </>
      ) : null}
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  lista: { marginBottom: 14 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  icone: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  textos: { flex: 1, minWidth: 0 },
  nome: { fontSize: 16, fontWeight: '700' },
  resumo: { fontSize: 13.5, marginTop: 2 },
  entrada: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, marginBottom: 14 },
  texto: { fontSize: 14.5, lineHeight: 20, textAlign: 'center', marginBottom: 16, paddingHorizontal: 8 },
  cancelar: { alignItems: 'center', paddingVertical: 14 },
  cancelarTexto: { fontSize: 15, fontWeight: '600' },
});
