'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';

type AgentInfo = {
  agentType: 'GERENCIADORA' | 'ADMINISTRACAO' | 'CREDENCIADA';
  label: string;
  provider: { id: string; name: string; tradeName: string | null } | null;
  isActive: boolean;
};

/**
 * Tipo de agente (POC 1.2, req 02): Gerenciadora (padrão) ou Administração (fiscais do órgão).
 * Login de credenciada é criado e gerenciado na Rede Credenciada.
 */
export function UserAgentTypeEditor({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const key = ['user-agent-type', userId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os/agentes/users/${userId}`)).data?.data as AgentInfo,
    enabled: !!userId,
    retry: false,
  });
  const [saving, setSaving] = useState(false);

  if (!data) return null;

  const save = async (agentType: string) => {
    setSaving(true);
    try {
      const res = await api.put(`/gestao-os/agentes/users/${userId}`, { agentType });
      queryClient.setQueryData(key, res.data?.data);
      toast.success('Tipo de agente salvo');
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível salvar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
      <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">Tipo de agente</div>
      {data.agentType === 'CREDENCIADA' ? (
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
          Credenciada: {data.provider ? data.provider.tradeName || data.provider.name : '—'}. Este login só vê o Portal da Credenciada e é
          gerenciado em Rede Credenciada → Acessos.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Gerenciadora é a equipe que opera o sistema (padrão). Administração são os fiscais do órgão contratante: usam o mesmo
            sistema, com as telas do perfil de acesso e a abrangência definidos acima.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ['GERENCIADORA', 'Gerenciadora'],
                ['ADMINISTRACAO', 'Administração'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={saving || data.agentType === value}
                onClick={() => save(value)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  data.agentType === value
                    ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
