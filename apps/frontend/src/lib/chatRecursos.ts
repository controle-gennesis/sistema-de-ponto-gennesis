import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { getWsCallsUrl } from '@/lib/wsCallUrl';

export type Reacao = { userId: string; emoji: string; user?: { id: string; name: string } };

export type ResultadoDaBusca = {
  id: string;
  chatId: string;
  content: string;
  createdAt: string;
  sender?: { id: string; name: string } | null;
  attachments: { fileName: string }[];
};

export type Agendada = { id: string; content: string; sendAt: string; error: string | null };

export type PreviaDeLink = { url: string; title: string; description: string | null; image: string | null; site: string };

const dados = <T,>(res: { data: { data: T } }) => res.data.data;
const BASE = '/chats/direct';

export const recursosApi = {
  reagir: (messageId: string, emoji: string | null) => api.put(`${BASE}/messages/${messageId}/reaction`, { emoji }),
  silenciar: (chatId: string, muted: boolean, minutes?: number) => api.put(`${BASE}/${chatId}/mute`, { muted, minutes }),
  preferencias: async () =>
    dados<{ preferences: Record<string, unknown[]> }>(await api.get(`${BASE}/preferences`)),
  salvarPreferencia: (key: string, value: unknown[]) => api.put(`${BASE}/preferences`, { key, value }),
  buscar: async (q: string) => dados<ResultadoDaBusca[]>(await api.get(`${BASE}/search`, { params: { q } })),
  lembrar: (messageId: string, remindAt: string) => api.post(`${BASE}/messages/${messageId}/reminder`, { remindAt }),
  agendadas: async (chatId: string) => dados<Agendada[]>(await api.get(`${BASE}/${chatId}/scheduled`)),
  agendar: (chatId: string, content: string, sendAt: string, topicId?: string | null) =>
    api.post(`${BASE}/${chatId}/scheduled`, { content, sendAt, topicId }),
  cancelarAgendada: (id: string) => api.delete(`${BASE}/scheduled/${id}`),
  encaminhar: (messageId: string, chatId: string) => api.post(`${BASE}/messages/${messageId}/forward`, { chatId }),
  previa: async (url: string) => dados<PreviaDeLink | null>(await api.get(`${BASE}/link-preview`, { params: { url } })),
};

export const usePreferenciasDoChat = (ligado = true) =>
  useQuery({ queryKey: ['chatPreferences'], queryFn: recursosApi.preferencias, enabled: ligado, staleTime: 30_000 });

/**
 * Mantém uma lista guardada no navegador igual à do servidor (e, com isso, à do celular).
 * Na primeira vez, o que só existe aqui sobe para o servidor.
 */
export function usePreferenciaSincronizada<T>(
  chave: 'favorites' | 'lists' | 'pinned' | 'archived',
  valor: T[],
  aplicar: (novo: T[]) => void,
  pronto: boolean,
) {
  const queryClient = useQueryClient();
  const { data } = usePreferenciasDoChat(pronto);
  const doServidor = data?.preferences[chave] as T[] | undefined;
  const ultimo = useRef<string | null>(null);
  const anterior = useRef(valor);

  const enviar = (novo: T[]) => {
    void recursosApi.salvarPreferencia(chave, novo).catch(() => {});
    queryClient.setQueryData(['chatPreferences'], (atual: typeof data) =>
      atual ? { ...atual, preferences: { ...atual.preferences, [chave]: novo } } : atual,
    );
  };

  useEffect(() => {
    if (!pronto || !data) return;
    if (doServidor) {
      const json = JSON.stringify(doServidor);
      if (json === ultimo.current) return;
      ultimo.current = json;
      aplicar(doServidor);
    } else if (ultimo.current === null) {
      ultimo.current = JSON.stringify(valor);
      if (valor.length) enviar(valor);
    }
  }, [pronto, data]);

  useEffect(() => {
    if (anterior.current === valor) return;
    anterior.current = valor;
    const json = JSON.stringify(valor);
    if (ultimo.current === null || json === ultimo.current) return;
    ultimo.current = json;
    enviar(valor);
  }, [valor]);
}

export type Escrevendo = Record<string, Record<string, 'typing' | 'recording'>>;

/** "Digitando…" e "gravando áudio…", e atualização na hora quando alguém reage. */
export function useChatAoVivo(ligado: boolean) {
  const queryClient = useQueryClient();
  const [escrevendo, setEscrevendo] = useState<Escrevendo>({});
  const ws = useRef<WebSocket | null>(null);
  const ultimoAviso = useRef<{ chave: string; em: number }>({ chave: '', em: 0 });

  useEffect(() => {
    if (!ligado) return;
    let parado = false;
    let volta: number | undefined;
    let ping: number | undefined;
    const validade = new Map<string, number>();

    const tirar = (chatId: string, userId: string) =>
      setEscrevendo((antes) => {
        if (!antes[chatId]?.[userId]) return antes;
        const daConversa = { ...antes[chatId] };
        delete daConversa[userId];
        return { ...antes, [chatId]: daConversa };
      });

    const conectar = () => {
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      if (!token) return;
      const socket = new WebSocket(`${getWsCallsUrl()}?channel=chat&token=${encodeURIComponent(token)}`);
      ws.current = socket;
      socket.onopen = () => {
        ping = window.setInterval(() => socket.send('ping'), 25_000);
      };
      socket.onmessage = (evento) => {
        let msg: { type?: string; chatId?: string; userId?: string; kind?: string; online?: boolean };
        try {
          msg = JSON.parse(String(evento.data));
        } catch {
          return;
        }
        const { chatId, userId, kind } = msg;
        // Alguém entrou ou saiu: a bolinha de online muda na hora.
        if (msg.type === 'chat:presence' && userId) {
          queryClient.setQueryData<string[]>(['chatOnline'], (antes) => {
            if (!antes) return antes;
            const sem = antes.filter((id) => id !== userId);
            return msg.online ? [...sem, userId] : sem;
          });
          return;
        }
        if (!chatId) return;
        if (msg.type === 'chat:changed') {
          // Mensagem nova, lida ou reação: a conversa e a lista (✓✓ azul, prévia) atualizam na hora.
          void queryClient.invalidateQueries({ queryKey: ['directChat', chatId] });
          void queryClient.invalidateQueries({ queryKey: ['directChats'] });
          return;
        }
        if (msg.type !== 'chat:typing' || !userId) return;
        const chave = `${chatId}:${userId}`;
        window.clearTimeout(validade.get(chave));
        if (kind === 'stop') return tirar(chatId, userId);
        setEscrevendo((antes) => ({
          ...antes,
          [chatId]: { ...antes[chatId], [userId]: kind === 'recording' ? 'recording' : 'typing' },
        }));
        // Se o "parei" se perder, some sozinho.
        validade.set(chave, window.setTimeout(() => tirar(chatId, userId), 6000));
      };
      socket.onclose = () => {
        window.clearInterval(ping);
        if (!parado) volta = window.setTimeout(conectar, 4000);
      };
    };

    conectar();
    return () => {
      parado = true;
      window.clearTimeout(volta);
      window.clearInterval(ping);
      validade.forEach((t) => window.clearTimeout(t));
      ws.current?.close();
      ws.current = null;
    };
  }, [ligado, queryClient]);

  /** No máximo um aviso a cada 3 s do mesmo tipo; 'stop' vai na hora. */
  const avisar = useCallback((chatId: string, kind: 'typing' | 'recording' | 'stop') => {
    const chave = `${chatId}:${kind}`;
    const agora = Date.now();
    if (kind === 'stop') {
      if (!ultimoAviso.current.chave.startsWith(`${chatId}:`)) return;
      ultimoAviso.current = { chave: '', em: 0 };
    } else {
      if (ultimoAviso.current.chave === chave && agora - ultimoAviso.current.em < 3000) return;
      ultimoAviso.current = { chave, em: agora };
    }
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({ type: 'chat:typing', chatId, kind }));
    }
  }, []);

  return { escrevendo, avisar };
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
