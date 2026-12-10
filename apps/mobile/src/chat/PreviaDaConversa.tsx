import React, { useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import { useTheme } from '../context/ThemeContext';
import { chatApi, chaves } from './api';
import { ehGrupo, ehSistema, lerLigacao, nomeDaConversa } from './format';
import FundoDaConversa from './FundoDaConversa';
import Mensagem from './Mensagem';
import type { ItemDoMenu } from './MenuSuspenso';
import { coresDoTema, useTemaChat } from './tema';
import type { Conversa } from './types';

const nada = () => {};

/**
 * Segurar uma conversa na lista, como no WhatsApp: mostra o fim dela (sem marcar como lida) e o menu
 * logo abaixo. Arrastando a prévia dá para ler as mensagens; tocar nela abre a conversa.
 */
export default function PreviaDaConversa({
  conversa,
  userId,
  itens,
  onAbrir,
  onClose,
}: {
  conversa: Conversa | null;
  userId: string;
  itens: ItemDoMenu[];
  onAbrir: (chatId: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={Boolean(conversa)} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {conversa ? (
        <Conteudo conversa={conversa} userId={userId} itens={itens} onAbrir={onAbrir} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

function Conteudo({
  conversa,
  userId,
  itens,
  onAbrir,
  onClose,
}: {
  conversa: Conversa;
  userId: string;
  itens: ItemDoMenu[];
  onAbrir: (chatId: string) => void;
  onClose: () => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { tema } = useTemaChat(userId, conversa.id);
  const cores = coresDoTema(tema, isDark);
  const consulta = useQuery({ queryKey: chaves.conversa(conversa.id), queryFn: () => chatApi.conversa(conversa.id) });
  const grupo = ehGrupo(conversa);

  const aberto = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(aberto, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 280, mass: 0.8 }).start();
  }, [aberto]);

  // Mais nova primeiro (lista invertida); o aviso de ligação "iniciada" some quando já há o resultado.
  const mensagens = useMemo(() => {
    const todas = consulta.data?.messages ?? [];
    const encerradas = new Set(
      todas.map((m) => {
        const l = lerLigacao(m.content);
        return l && !l.started ? l.callId : undefined;
      }),
    );
    return todas
      .filter((m) => {
        const l = lerLigacao(m.content);
        return !(l?.started && l.callId && encerradas.has(l.callId));
      })
      .reverse();
  }, [consulta.data?.messages]);

  const cartao = { backgroundColor: isDark ? '#1f2937' : '#ffffff' };
  const abrir = () => {
    onClose();
    onAbrir(conversa.id);
  };

  return (
    <View style={[styles.tela, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
      {Platform.OS === 'ios' ? (
        <BlurView intensity={30} tint={isDark ? 'dark' : 'default'} style={StyleSheet.absoluteFill} />
      ) : null}
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]}
        onPress={onClose}
        accessibilityLabel="Fechar"
      />
      <Animated.View
        pointerEvents="box-none"
        style={[styles.conteudo, { transform: [{ scale: aberto.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}
      >
        <View style={[styles.previa, cartao, { height: height * 0.46 }]}>
          <Pressable onPress={abrir} accessibilityLabel="Abrir conversa">
            <Text style={[styles.nome, { color: colors.text }]} numberOfLines={1}>
              {nomeDaConversa(conversa, userId)}
            </Text>
          </Pressable>
          <View style={styles.mensagens}>
            <FundoDaConversa tema={tema} />
            {consulta.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.carregando} />
            ) : (
              <FlatList
                inverted
                data={mensagens}
                keyExtractor={(m) => m.id}
                contentContainerStyle={styles.lista}
                renderItem={({ item, index }) => {
                  const anterior = mensagens[index + 1];
                  const novoDia =
                    !anterior || new Date(anterior.createdAt).toDateString() !== new Date(item.createdAt).toDateString();
                  const minha = item.senderId === userId;
                  const comeca =
                    novoDia ||
                    anterior.senderId !== item.senderId ||
                    (ehSistema(anterior) && !lerLigacao(anterior.content));
                  return (
                    // O toque no balão abre a conversa; os botões de dentro dele ficam desligados aqui.
                    <Pressable onPress={abrir}>
                    <View pointerEvents="none">
                    <Mensagem
                      comPonta={comeca}
                      mensagem={item}
                      minha={minha}
                      meuId={userId}
                      novoDia={novoDia}
                      mostrarNome={grupo && !minha && comeca}
                      fixada={false}
                      cores={minha ? cores.minha : cores.deles}
                      onMenu={nada}
                      onAnexo={nada}
                      onResponder={nada}
                      onConversar={nada}
                    />
                    </View>
                    </Pressable>
                  );
                }}
              />
            )}
          </View>
        </View>

        <View style={[styles.menu, cartao]}>
          <ScrollView bounces={false}>
            {itens.map(({ icon: Icone, label, onPress, perigo }) => {
              const cor = perigo ? colors.error : colors.text;
              return (
                <TouchableOpacity
                  key={label}
                  style={styles.item}
                  activeOpacity={0.6}
                  onPress={() => {
                    onClose();
                    onPress();
                  }}
                >
                  <Icone size={20} color={cor} strokeWidth={2} />
                  <Text style={[styles.rotulo, { color: cor }]} numberOfLines={1}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  tela: { flex: 1, paddingHorizontal: 16 },
  conteudo: { flex: 1, justifyContent: 'center', gap: 10 },
  previa: { borderRadius: 22, overflow: 'hidden' },
  nome: { fontSize: 16.5, fontWeight: '700', textAlign: 'center', paddingHorizontal: 16, paddingVertical: 13 },
  mensagens: { flex: 1, overflow: 'hidden' },
  carregando: { marginTop: 40 },
  lista: { paddingVertical: 8 },
  // Encolhe e rola quando a tela é baixa.
  menu: { alignSelf: 'flex-start', width: '75%', flexShrink: 1, borderRadius: 18, overflow: 'hidden', paddingVertical: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 12 },
  rotulo: { flex: 1, fontSize: 16 },
});
