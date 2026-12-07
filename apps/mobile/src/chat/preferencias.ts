import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chatApi, chaves } from './api';
import { useGuardado, type ListaDeConversas } from './armazenamento';

type Chave = 'favorites' | 'lists' | 'pinned' | 'archived';
type Preferencias = Awaited<ReturnType<typeof chatApi.preferencias>>;

export const usePreferenciasDoChat = (ligado = true) =>
  useQuery({ queryKey: chaves.preferencias, queryFn: chatApi.preferencias, enabled: ligado, staleTime: 15_000, refetchInterval: 30_000 });

const NADA: never[] = [];

/**
 * Mantém uma lista guardada no aparelho igual à do servidor (e, com isso, à do site).
 * O servidor vale; o que só existe aqui sobe na primeira vez.
 */
function useSincronizada<T>(chave: Chave, local: string | null) {
  const queryClient = useQueryClient();
  const [valor, gravar] = useGuardado<T[]>(local, NADA);
  const { data } = usePreferenciasDoChat(Boolean(local));
  const doServidor = data?.preferences[chave] as T[] | undefined;
  const ultimo = useRef<string | null>(null);
  const anterior = useRef(valor);

  const enviar = (novo: T[]) => {
    void chatApi.salvarPreferencia(chave, novo).catch(() => {});
    queryClient.setQueryData<Preferencias>(chaves.preferencias, (atual) =>
      atual ? { ...atual, preferences: { ...atual.preferences, [chave]: novo } } : atual,
    );
  };

  useEffect(() => {
    if (!local || !data) return;
    if (doServidor) {
      const json = JSON.stringify(doServidor);
      if (json === ultimo.current) return;
      ultimo.current = json;
      gravar(doServidor);
    } else if (ultimo.current === null) {
      ultimo.current = JSON.stringify(valor);
      if (valor.length) enviar(valor);
    }
  }, [local, data]);

  useEffect(() => {
    if (anterior.current === valor) return;
    anterior.current = valor;
    const json = JSON.stringify(valor);
    if (ultimo.current === null || json === ultimo.current) return;
    ultimo.current = json;
    enviar(valor);
  }, [valor]);
}

/** Favoritas, listas, fixadas e arquivadas iguais no site e no celular. */
export function useSincronizarPreferencias(userId: string) {
  useSincronizada<string>('favorites', userId ? `chat-favoritas:${userId}` : null);
  useSincronizada<ListaDeConversas>('lists', userId ? `chat-listas:${userId}` : null);
  useSincronizada<string>('pinned', userId ? `chat-fixadas:${userId}` : null);
  useSincronizada<string>('archived', userId ? `chat-arquivadas:${userId}` : null);
}
