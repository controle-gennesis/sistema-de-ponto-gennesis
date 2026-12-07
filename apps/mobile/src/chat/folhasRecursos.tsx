import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Clock, Trash2 } from 'lucide-react-native';
import SheetModal, { SheetPrimaryButton } from '../components/SheetModal';
import { showAppToast } from '../components/AppToast';
import { useTheme } from '../context/ThemeContext';
import { createPlannerTask } from '../services/plannerTasks';
import { chatApi, chaves } from './api';
import { alternar, erro, EscolherPessoas, useUsuarios } from './folhasLista';
import type { ChatMessage, Conversa } from './types';
import { Campo, Opcao, Opcoes, useCoresChat } from './ui';

/** Silenciada agora? (o prazo vencido não conta) */
export const estaSilenciada = (c?: Pick<Conversa, 'mute'> | null) =>
  Boolean(c?.mute && (!c.mute.until || +new Date(c.mute.until) > Date.now()));

export const quandoPorExtenso = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const daquiAUmaHora = () => new Date(Date.now() + 3_600_000);
const amanhaCedo = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d;
};

/** Data e hora. No Android o seletor é uma janela que abre ao tocar; no iPhone fica na própria folha. */
function CampoQuando({ rotulo, valor, onMudar }: { rotulo: string; valor: Date; onMudar: (d: Date) => void }) {
  const { colors, isDark } = useTheme();
  const [escolhendo, setEscolhendo] = useState<'date' | 'time' | null>(null);
  const seletor = (modo: 'date' | 'time') => (
    <DateTimePicker
      value={valor}
      mode={modo}
      locale="pt-BR"
      themeVariant={isDark ? 'dark' : 'light'}
      accentColor={colors.primary}
      display={Platform.OS === 'ios' ? 'compact' : 'default'}
      onChange={(evento, escolhida) => {
        setEscolhendo(null);
        if (evento.type !== 'dismissed' && escolhida) onMudar(escolhida);
      }}
    />
  );
  return (
    <View style={styles.linha}>
      <Text style={[styles.cresce, styles.texto, { color: colors.text }]}>{rotulo}</Text>
      {Platform.OS === 'ios' ? (
        <>
          {seletor('date')}
          {seletor('time')}
        </>
      ) : (
        <>
          <TouchableOpacity style={styles.data} onPress={() => setEscolhendo('date')}>
            <Text style={{ color: colors.text }}>{valor.toLocaleDateString('pt-BR')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.data} onPress={() => setEscolhendo('time')}>
            <Text style={{ color: colors.text }}>
              {valor.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </TouchableOpacity>
          {escolhendo ? seletor(escolhendo) : null}
        </>
      )}
    </View>
  );
}

export function SilenciarSheet({
  conversa,
  onClose,
}: {
  /** `null` = fechada. */
  conversa: Pick<Conversa, 'id' | 'mute'> | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const silenciar = (muted: boolean, minutos?: number) => {
    const chatId = conversa?.id;
    onClose();
    if (!chatId) return;
    chatApi
      .silenciar(chatId, muted, minutos)
      .then(() => queryClient.invalidateQueries({ queryKey: chaves.lista }))
      .catch((e) => erro(e, 'Não foi possível silenciar'));
  };
  const silenciada = estaSilenciada(conversa);
  return (
    <SheetModal visible={Boolean(conversa)} onClose={onClose} title={silenciada ? 'Notificações' : 'Silenciar conversa'}>
      <Opcoes>
        {silenciada ? <Opcao icon={Bell} label="Reativar notificações" onPress={() => silenciar(false)} /> : null}
        <Opcao icon={BellOff} label="Silenciar por 8 horas" onPress={() => silenciar(true, 480)} />
        <Opcao icon={BellOff} label="Silenciar por 1 semana" onPress={() => silenciar(true, 10_080)} />
        <Opcao icon={BellOff} label="Silenciar sempre" onPress={() => silenciar(true)} />
      </Opcoes>
    </SheetModal>
  );
}

export function LembrarSheet({ mensagem, onClose }: { mensagem: ChatMessage | null; onClose: () => void }) {
  const [quando, setQuando] = useState(daquiAUmaHora);
  useEffect(() => {
    if (mensagem) setQuando(daquiAUmaHora());
  }, [mensagem?.id]);
  const lembrar = (data: Date) => {
    const id = mensagem?.id;
    onClose();
    if (!id) return;
    chatApi
      .lembrar(id, data.toISOString())
      .then(() => showAppToast({ type: 'success', text1: `Lembrete para ${quandoPorExtenso(data.toISOString())}` }))
      .catch((e) => erro(e, 'Não foi possível criar o lembrete'));
  };
  return (
    <SheetModal visible={Boolean(mensagem)} onClose={onClose} title="Lembrar depois">
      <Opcoes>
        <Opcao icon={Clock} label="Em 1 hora" onPress={() => lembrar(daquiAUmaHora())} />
        <Opcao icon={Clock} label="Amanhã às 9h" onPress={() => lembrar(amanhaCedo())} />
      </Opcoes>
      <CampoQuando rotulo="Outro horário" valor={quando} onMudar={setQuando} />
      <SheetPrimaryButton label="Lembrar neste horário" onPress={() => lembrar(quando)} />
    </SheetModal>
  );
}

export function AgendarSheet({
  visible,
  onClose,
  chatId,
  topicId,
  textoInicial,
  onAgendada,
}: {
  visible: boolean;
  onClose: () => void;
  chatId: string;
  topicId?: string;
  textoInicial: string;
  onAgendada: () => void;
}) {
  const { colors } = useCoresChat();
  const queryClient = useQueryClient();
  const [texto, setTexto] = useState('');
  const [quando, setQuando] = useState(daquiAUmaHora);
  const [salvando, setSalvando] = useState(false);
  const { data: agendadas = [] } = useQuery({
    queryKey: chaves.agendadas(chatId),
    queryFn: () => chatApi.agendadas(chatId),
    enabled: visible,
  });
  useEffect(() => {
    if (!visible) return;
    setTexto(textoInicial);
    setQuando(daquiAUmaHora());
  }, [visible]);
  const atualizar = () => queryClient.invalidateQueries({ queryKey: chaves.agendadas(chatId) });

  const agendar = async () => {
    setSalvando(true);
    try {
      await chatApi.agendar(chatId, texto.trim(), quando.toISOString(), topicId);
      await atualizar();
      showAppToast({ type: 'success', text1: `Agendada para ${quandoPorExtenso(quando.toISOString())}` });
      onAgendada();
      onClose();
    } catch (e) {
      erro(e, 'Não foi possível agendar');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <SheetModal visible={visible} onClose={onClose} title="Agendar mensagem">
      <Campo value={texto} onChangeText={setTexto} placeholder="Mensagem" multiline maxLength={4000} />
      <CampoQuando rotulo="Enviar em" valor={quando} onMudar={setQuando} />
      <SheetPrimaryButton label="Agendar" loading={salvando} disabled={!texto.trim()} onPress={() => void agendar()} />
      {agendadas.length ? <Text style={[styles.titulo, { color: colors.textSecondary }]}>Agendadas nesta conversa</Text> : null}
      {agendadas.map((a) => (
        <View key={a.id} style={styles.linha}>
          <View style={styles.cresce}>
            <Text style={[styles.texto, { color: colors.text }]} numberOfLines={2}>
              {a.content}
            </Text>
            <Text style={[styles.detalhe, { color: a.error ? colors.error : colors.textSecondary }]}>
              {a.error ? `Não foi enviada: ${a.error}` : quandoPorExtenso(a.sendAt)}
            </Text>
          </View>
          <TouchableOpacity
            hitSlop={10}
            accessibilityLabel="Cancelar agendamento"
            onPress={() => void chatApi.cancelarAgendada(a.id).then(atualizar).catch((e) => erro(e, 'Não foi possível cancelar'))}
          >
            <Trash2 size={19} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ))}
    </SheetModal>
  );
}

/** A mensagem vira tarefa, com responsável e prazo. */
export function TarefaSheet({ mensagem, texto, onClose }: { mensagem: ChatMessage | null; texto: string; onClose: () => void }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [titulo, setTitulo] = useState('');
  const [comPrazo, setComPrazo] = useState(false);
  const [prazo, setPrazo] = useState(amanhaCedo);
  const [responsaveis, setResponsaveis] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const { data: usuarios = [] } = useUsuarios(Boolean(mensagem));
  useEffect(() => {
    if (!mensagem) return;
    setTitulo(texto.split('\n')[0].slice(0, 120));
    setComPrazo(false);
    setPrazo(amanhaCedo());
    setResponsaveis([]);
  }, [mensagem?.id]);

  const criar = async () => {
    if (!mensagem) return;
    setSalvando(true);
    try {
      await createPlannerTask({
        title: titulo.trim(),
        notes: `Da conversa (${mensagem.sender?.name ?? 'mensagem'}):\n${texto}`,
        dueDate: comPrazo ? prazo.toISOString() : null,
        assigneeIds: responsaveis,
      });
      void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('planner') });
      showAppToast({ type: 'success', text1: 'Tarefa criada' });
      onClose();
    } catch (e) {
      erro(e, 'Não foi possível criar a tarefa');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <SheetModal visible={Boolean(mensagem)} onClose={onClose} title="Criar tarefa">
      <Campo value={titulo} onChangeText={setTitulo} placeholder="Título da tarefa" maxLength={200} />
      <View style={styles.linha}>
        <Text style={[styles.cresce, styles.texto, { color: colors.text }]}>Definir prazo</Text>
        <Switch value={comPrazo} onValueChange={setComPrazo} trackColor={{ true: colors.primary }} />
      </View>
      {comPrazo ? <CampoQuando rotulo="Prazo" valor={prazo} onMudar={setPrazo} /> : null}
      <Text style={[styles.titulo, { color: colors.textSecondary }]}>
        {responsaveis.length ? `Responsáveis (${responsaveis.length})` : 'Responsáveis (sem ninguém, fica com você)'}
      </Text>
      <EscolherPessoas usuarios={usuarios} marcados={responsaveis} onAlternar={(id) => setResponsaveis((r) => alternar(r, id))} />
      <SheetPrimaryButton label="Criar tarefa" loading={salvando} disabled={!titulo.trim()} onPress={() => void criar()} />
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  cresce: { flex: 1, minWidth: 0 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, marginVertical: 4 },
  texto: { fontSize: 15 },
  detalhe: { fontSize: 12.5, marginTop: 2 },
  titulo: { fontSize: 13, fontWeight: '700', marginTop: 10, marginBottom: 4 },
  data: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(127,127,127,0.14)' },
});
