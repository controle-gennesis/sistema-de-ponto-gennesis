'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Lock } from 'lucide-react';
import api from '@/lib/api';

type PinConfig = { temAcesso: boolean; exigePin: boolean; temPin: boolean };

/**
 * Gerenciar permissões → tela de proteção da Controladoria Gennesis (TV da diretoria).
 * Fica logo abaixo do acesso ao módulo e aparece assim que o acesso é marcado. Marcado o
 * "Exigir PIN", o usuário precisa digitar o PIN de 3 dígitos para ver os dados; vale 2 horas.
 * O PIN é salvo aqui mesmo (botão próprio), sem depender de salvar as permissões.
 */
export function ControladoriaPinEditor({ userId, embutido = false }: { userId: string; embutido?: boolean }) {
  const queryClient = useQueryClient();
  const key = ['controladoria-pin-config', userId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await api.get<{ data: PinConfig }>(`/metricas/controle-gennesis/pin/usuarios/${userId}`)).data.data,
    enabled: !!userId,
    retry: false,
  });
  const [exigePin, setExigePin] = useState(false);
  const [pin, setPin] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (data) setExigePin(data.exigePin);
    setPin('');
  }, [data]);

  if (!data) return null;

  const precisaPin = exigePin && !data.temPin;
  const mudou = exigePin !== data.exigePin || pin.length > 0;
  const pinIncompleto = pin.length > 0 && pin.length !== 3;

  const salvar = async () => {
    if (precisaPin && pin.length !== 3) {
      toast.error('Digite o PIN de 3 números.');
      return;
    }
    setSalvando(true);
    try {
      const res = await api.put<{ data: PinConfig }>(`/metricas/controle-gennesis/pin/usuarios/${userId}`, {
        exigePin,
        pin: pin || undefined,
      });
      queryClient.setQueryData(key, res.data.data);
      toast.success(exigePin ? 'Tela de proteção salva.' : 'Tela de proteção desligada.');
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div
      className={
        embutido
          ? 'mt-2 max-w-xl rounded-lg border border-gray-200 bg-gray-50/80 p-3 dark:border-gray-700 dark:bg-gray-900/40'
          : 'rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900'
      }
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <Lock className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden />
        Tela de proteção da Controladoria Gennesis
      </div>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        Para a TV da diretoria: ao abrir o módulo, ao religar a tela e a cada 2 horas, este usuário precisa digitar o
        PIN para ver as informações.
      </p>
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <input
          type="checkbox"
          checked={exigePin}
          onChange={(e) => setExigePin(e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
        />
        Exigir PIN para ver a Controladoria Gennesis
      </label>
      {exigePin ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={`pin-${userId}`} className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
              {data.temPin ? 'Novo PIN (deixe em branco para manter o atual)' : 'PIN de 3 números'}
            </label>
            <input
              id={`pin-${userId}`}
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={3}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 3))}
              placeholder="•••"
              className="w-28 rounded-lg border border-gray-300 bg-white px-3 py-2 text-center text-lg tracking-[0.5em] text-gray-900 focus:border-red-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            />
          </div>
          {data.temPin && !pin ? (
            <span className="pb-2 text-xs text-green-700 dark:text-green-400">PIN cadastrado</span>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3">
        <button
          type="button"
          onClick={() => void salvar()}
          disabled={salvando || !mudou || pinIncompleto || (precisaPin && pin.length !== 3)}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </div>
  );
}
