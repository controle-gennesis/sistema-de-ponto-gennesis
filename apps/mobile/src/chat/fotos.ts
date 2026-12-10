import { useEffect } from 'react';
import { Image } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { resolveMediaUrl } from '../utils/resolveMediaUrl';
import { chatApi, chaves } from './api';
import { fotoDaConversa } from './format';
import type { Conversa } from './types';

/** Fotos já pedidas nesta sessão do app, para não baixar de novo a cada atualização da lista. */
const jaBaixadas = new Set<string>();

/** Baixa as fotos das conversas em segundo plano; na hora que a tela pede, elas já estão no aparelho. */
export function baixarFotosDasConversas(conversas: Conversa[] | undefined, userId: string) {
  for (const c of conversas ?? []) {
    const url = resolveMediaUrl(fotoDaConversa(c, userId));
    if (!url || jaBaixadas.has(url)) continue;
    jaBaixadas.add(url);
    Image.prefetch(url).catch(() => jaBaixadas.delete(url));
  }
}

/**
 * Logo depois de entrar no app, carrega a lista de conversas e as fotos das pessoas, para que ao
 * abrir o Chat a lista e as fotos já apareçam prontas, sem a espera de baixar tudo naquela hora.
 */
export function usePreCarregarChat(userId: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    // Espera a tela inicial carregar primeiro, para não disputar a internet com ela.
    const t = setTimeout(() => {
      void queryClient
        .fetchQuery({ queryKey: chaves.lista, queryFn: chatApi.conversas, staleTime: 30_000 })
        .then((conversas) => baixarFotosDasConversas(conversas, userId))
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(t);
  }, [queryClient, userId]);
}
