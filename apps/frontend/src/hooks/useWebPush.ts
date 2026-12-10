'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { desligarWebPush, ligarWebPush, sincronizarWebPush, type EstadoWebPush } from '@/lib/webPush';

/** Avisos no navegador para o usuário logado. */
export function useWebPush() {
  const { data: userData } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const userId: string = typeof userData?.data?.id === 'string' ? userData.data.id : '';
  const [estado, setEstado] = useState<EstadoWebPush>('carregando');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let ativo = true;
    sincronizarWebPush(userId)
      .then((e) => ativo && setEstado(e))
      .catch(() => ativo && setEstado('desligado'));
    return () => {
      ativo = false;
    };
  }, [userId]);

  const alternar = useCallback(async () => {
    if (!userId || ocupado) return;
    setOcupado(true);
    try {
      const novo = estado === 'ligado' ? await desligarWebPush() : await ligarWebPush(userId);
      setEstado(novo);
      if (novo === 'ligado') toast.success('Avisos ativados neste computador.');
      if (novo === 'bloqueado') toast.error('O navegador bloqueou os avisos. Libere no cadeado ao lado do endereço.');
    } catch {
      toast.error('Não foi possível mudar os avisos deste computador.');
    } finally {
      setOcupado(false);
    }
  }, [estado, ocupado, userId]);

  return { estado, ocupado, alternar };
}
