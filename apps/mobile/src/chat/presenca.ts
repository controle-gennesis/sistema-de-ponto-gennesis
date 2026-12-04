import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { chatApi, chaves } from './api';
import { ehGennecy } from './format';
import type { ChatUser } from './types';

const INTERVALO = 20_000;

/** Avisa o servidor que a pessoa está com o app aberto (o site faz o mesmo). */
export function useBatimentoDePresenca() {
  const userId = useAuth().user?.id;
  useEffect(() => {
    if (!userId) return;
    const bater = () => {
      if (AppState.currentState !== 'active') return;
      void api.post('/api/users/me/heartbeat').catch(() => {});
    };
    bater();
    const id = setInterval(bater, INTERVALO);
    const sub = AppState.addEventListener('change', bater);
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [userId]);
}

/** Devolve se a pessoa está online; indefinido enquanto não se sabe (e para a Gennecy). */
export function useOnline() {
  const { data } = useQuery({ queryKey: chaves.online, queryFn: chatApi.online, refetchInterval: INTERVALO });
  return useCallback(
    (pessoa?: ChatUser | null) => (data && pessoa && !ehGennecy(pessoa) ? data.includes(pessoa.id) : undefined),
    [data],
  );
}
