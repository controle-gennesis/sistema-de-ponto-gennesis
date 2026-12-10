import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Preferências do chat guardadas no aparelho (no site ficam no navegador): favoritas, listas,
 * tema e emojis recentes. Favoritas, listas, fixadas e arquivadas também vão para o servidor. Todas as telas que usam a mesma chave se atualizam juntas.
 */
const cache = new Map<string, unknown>();
const ouvintes = new Map<string, Set<(v: unknown) => void>>();

/** Lê de uma vez o que começa com o prefixo, para a tela já abrir com o valor certo. */
export async function preCarregarGuardados(prefixo: string) {
  const chaves = (await AsyncStorage.getAllKeys()).filter((c) => c.startsWith(prefixo) && !cache.has(c));
  for (const [chave, texto] of await AsyncStorage.multiGet(chaves)) {
    if (texto && !cache.has(chave)) cache.set(chave, JSON.parse(texto));
  }
}

export function useGuardado<T>(chave: string | null, padrao: T): [T, (v: T) => void] {
  const [valor, setValor] = useState<T>(() => (chave && cache.has(chave) ? (cache.get(chave) as T) : padrao));

  useEffect(() => {
    if (!chave) return;
    const ouvinte = (v: unknown) => setValor(v as T);
    const conjunto = ouvintes.get(chave) ?? new Set();
    conjunto.add(ouvinte);
    ouvintes.set(chave, conjunto);
    if (cache.has(chave)) {
      setValor(cache.get(chave) as T);
    } else {
      setValor(padrao);
      void AsyncStorage.getItem(chave)
        .then((texto) => {
          if (cache.has(chave)) return;
          const lido = texto ? (JSON.parse(texto) as T) : padrao;
          cache.set(chave, lido);
          ouvintes.get(chave)?.forEach((f) => f(lido));
        })
        .catch(() => {});
    }
    return () => {
      conjunto.delete(ouvinte);
    };
    // `padrao` costuma ser um objeto novo a cada render; só a chave importa.
  }, [chave]);

  const gravar = useCallback(
    (v: T) => {
      if (!chave) return;
      cache.set(chave, v);
      ouvintes.get(chave)?.forEach((f) => f(v));
      void AsyncStorage.setItem(chave, JSON.stringify(v)).catch(() => {});
    },
    [chave],
  );

  return [valor, gravar];
}

export type ListaDeConversas = { id: string; nome: string; chatIds: string[] };

const SEM_LISTA: never[] = [];

export function useFavoritas(userId: string) {
  const [favoritas, gravar] = useGuardado<string[]>(userId ? `chat-favoritas:${userId}` : null, SEM_LISTA);
  return {
    favoritas,
    alternarFavorita: (chatId: string) =>
      gravar(favoritas.includes(chatId) ? favoritas.filter((i) => i !== chatId) : [...favoritas, chatId]),
  };
}

export const MAXIMO_FIXADAS = 3;

/** Conversas presas no topo da lista. */
export function useFixadas(userId: string) {
  const [fixadas, gravar] = useGuardado<string[]>(userId ? `chat-fixadas:${userId}` : null, SEM_LISTA);
  return {
    fixadas,
    /** `existentes`: conversas que ainda estão na lista (as que sumiram não ocupam vaga). */
    alternarFixada: (chatId: string, existentes: string[]) => {
      if (fixadas.includes(chatId)) {
        gravar(fixadas.filter((i) => i !== chatId));
        return true;
      }
      const atuais = fixadas.filter((i) => existentes.includes(i));
      if (atuais.length >= MAXIMO_FIXADAS) return false;
      gravar([...atuais, chatId]);
      return true;
    },
  };
}

const SEM_APAGADAS: Record<string, string> = {};

/**
 * Conversas apagadas da lista, guardando a data da última mensagem daquele momento: chegando
 * mensagem nova, a data muda e a conversa volta.
 */
export function useApagadas(userId: string) {
  const [apagadas, gravar] = useGuardado<Record<string, string>>(userId ? `chat-apagadas:${userId}` : null, SEM_APAGADAS);
  return {
    estaApagada: (chatId: string, ultima?: string | null) => apagadas[chatId] === (ultima ?? ''),
    apagar: (chatId: string, ultima?: string | null) => gravar({ ...apagadas, [chatId]: ultima ?? '' }),
    apagadas,
  };
}

/** Conversas tiradas da lista principal; continuam arquivadas quando chega mensagem. */
/** Conversas que a pessoa marcou como "não lida" para voltar nelas depois (só neste aparelho). */
export function useMarcadasNaoLidas(userId: string) {
  const [marcadasNaoLidas, gravar] = useGuardado<string[]>(userId ? `chat-nao-lidas:${userId}` : null, SEM_LISTA);
  return {
    marcadasNaoLidas,
    marcarNaoLida: (chatId: string) => gravar([...new Set([...marcadasNaoLidas, chatId])]),
    desmarcarNaoLida: (chatId: string) => {
      if (marcadasNaoLidas.includes(chatId)) gravar(marcadasNaoLidas.filter((i) => i !== chatId));
    },
  };
}

export function useArquivadas(userId: string) {
  const [arquivadas, gravar] = useGuardado<string[]>(userId ? `chat-arquivadas:${userId}` : null, SEM_LISTA);
  return {
    arquivadas,
    arquivar: (chatIds: string[]) => gravar([...new Set([...arquivadas, ...chatIds])]),
    desarquivar: (chatIds: string[]) => gravar(arquivadas.filter((i) => !chatIds.includes(i))),
  };
}

export function useListas(userId: string) {
  const [listas, gravar] = useGuardado<ListaDeConversas[]>(userId ? `chat-listas:${userId}` : null, SEM_LISTA);
  return {
    listas,
    salvarLista: (lista: ListaDeConversas) =>
      gravar(
        listas.some((l) => l.id === lista.id)
          ? listas.map((l) => (l.id === lista.id ? lista : l))
          : [...listas, lista],
      ),
    excluirLista: (id: string) => gravar(listas.filter((l) => l.id !== id)),
  };
}
