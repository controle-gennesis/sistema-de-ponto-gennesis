import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { API_CONFIG } from '../config/api';
import { chaves } from './api';

/**
 * "Digitando…" e "gravando áudio…", e atualização na hora quando alguém reage.
 * Um só canal para o app: as telas assinam e ele fecha quando nenhuma está aberta.
 */
export type Escrevendo = Record<string, Record<string, 'typing' | 'recording'>>;
type Tipo = 'typing' | 'recording' | 'stop';

let ws: WebSocket | null = null;
let abrindo = false;
let volta: ReturnType<typeof setTimeout> | undefined;
let ping: ReturnType<typeof setInterval> | undefined;
let escrevendo: Escrevendo = {};
const validade = new Map<string, ReturnType<typeof setTimeout>>();
const ouvintes = new Set<(e: Escrevendo) => void>();
const aoMudar = new Set<(chatId: string) => void>();
/** Alguém entrou ou saiu (bolinha de online). */
const aoPresenca = new Set<(userId: string, online: boolean) => void>();

function publicar(novo: Escrevendo) {
  escrevendo = novo;
  ouvintes.forEach((f) => f(novo));
}

function tirar(chatId: string, userId: string) {
  if (!escrevendo[chatId]?.[userId]) return;
  const daConversa = { ...escrevendo[chatId] };
  delete daConversa[userId];
  publicar({ ...escrevendo, [chatId]: daConversa });
}

function receber(texto: string) {
  let msg: { type?: string; chatId?: string; userId?: string; kind?: string; online?: boolean };
  try {
    msg = JSON.parse(texto);
  } catch {
    return;
  }
  const { chatId, userId, kind } = msg;
  if (msg.type === 'chat:presence' && userId) {
    aoPresenca.forEach((f) => f(userId, Boolean(msg.online)));
    return;
  }
  if (!chatId) return;
  if (msg.type === 'chat:changed') {
    aoMudar.forEach((f) => f(chatId));
    return;
  }
  if (msg.type !== 'chat:typing' || !userId) return;
  const chave = `${chatId}:${userId}`;
  clearTimeout(validade.get(chave));
  if (kind === 'stop') return tirar(chatId, userId);
  publicar({
    ...escrevendo,
    [chatId]: { ...escrevendo[chatId], [userId]: kind === 'recording' ? 'recording' : 'typing' },
  });
  // Se o "parei" se perder, some sozinho.
  validade.set(chave, setTimeout(() => tirar(chatId, userId), 6000));
}

async function conectar() {
  if (ws || abrindo || !ouvintes.size) return;
  abrindo = true;
  const token = await AsyncStorage.getItem('token').catch(() => null);
  abrindo = false;
  if (!token || ws || !ouvintes.size) return;
  const base = API_CONFIG.BASE_URL.replace(/\/$/, '').replace(/^http/i, 'ws');
  const socket = new WebSocket(`${base}/ws/calls?channel=chat&token=${encodeURIComponent(token)}`);
  ws = socket;
  socket.onopen = () => {
    ping = setInterval(() => socket.send('ping'), 25_000);
  };
  socket.onmessage = (evento) => receber(String(evento.data));
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    clearInterval(ping);
    if (ouvintes.size) volta = setTimeout(() => void conectar(), 4000);
  };
}

function desligar() {
  clearTimeout(volta);
  clearInterval(ping);
  validade.forEach((t) => clearTimeout(t));
  validade.clear();
  escrevendo = {};
  const atual = ws;
  ws = null;
  atual?.close();
}

export function useChatAoVivo() {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<Escrevendo>(escrevendo);
  const ultimoAviso = useRef({ chave: '', em: 0 });

  useEffect(() => {
    // Mensagem nova, lida ou reação: a conversa e a lista (✓✓ azul, prévia) atualizam na hora.
    const mudou = (chatId: string) => {
      void queryClient.invalidateQueries({ queryKey: chaves.conversa(chatId) });
      void queryClient.invalidateQueries({ queryKey: chaves.lista });
    };
    const presenca = (userId: string, online: boolean) =>
      queryClient.setQueryData<string[]>(chaves.online, (antes) => {
        if (!antes) return antes;
        const sem = antes.filter((id) => id !== userId);
        return online ? [...sem, userId] : sem;
      });
    ouvintes.add(setEstado);
    aoMudar.add(mudou);
    aoPresenca.add(presenca);
    void conectar();
    // Voltando para o app, reconecta sem esperar o intervalo.
    const voltou = AppState.addEventListener('change', (s) => {
      if (s === 'active') void conectar();
    });
    return () => {
      voltou.remove();
      ouvintes.delete(setEstado);
      aoMudar.delete(mudou);
      aoPresenca.delete(presenca);
      if (!ouvintes.size) desligar();
    };
  }, [queryClient]);

  /** No máximo um aviso a cada 3 s do mesmo tipo; 'stop' vai na hora. */
  const avisar = useCallback((chatId: string, kind: Tipo) => {
    const chave = `${chatId}:${kind}`;
    const agora = Date.now();
    if (kind === 'stop') {
      if (!ultimoAviso.current.chave.startsWith(`${chatId}:`)) return;
      ultimoAviso.current = { chave: '', em: 0 };
    } else {
      if (ultimoAviso.current.chave === chave && agora - ultimoAviso.current.em < 3000) return;
      ultimoAviso.current = { chave, em: agora };
    }
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'chat:typing', chatId, kind }));
  }, []);

  return { escrevendo: estado, avisar };
}

/** Texto do "digitando…" de uma conversa, ou null. */
export function textoDeEscrevendo(
  daConversa: Record<string, 'typing' | 'recording'> | undefined,
  nome: (userId: string) => string | undefined,
  grupo: boolean,
): string | null {
  const [primeiro] = Object.entries(daConversa ?? {});
  if (!primeiro) return null;
  const acao = primeiro[1] === 'recording' ? 'gravando áudio…' : 'digitando…';
  const quem = grupo ? nome(primeiro[0])?.split(' ')[0] : null;
  return quem ? `${quem} está ${acao}` : acao;
}
