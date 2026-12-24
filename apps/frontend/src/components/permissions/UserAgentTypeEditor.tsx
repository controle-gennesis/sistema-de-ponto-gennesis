'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { UserCog } from 'lucide-react';
import api from '@/lib/api';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { AppSegmentedButton, AppSegmentedControl } from '@/components/ui/AppTabButton';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';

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
    <Card className={cadastroListClasses.card}>
      {/* Sem conteúdo abaixo, o respiro de baixo fica igual ao de cima (p-6). */}
      <CardHeader className={data.agentType === 'CREDENCIADA' ? cadastroListClasses.cardHeader : 'border-b-0 !pb-6'}>
        <div className={cadastroListClasses.cardHeaderRow}>
          <div className={cadastroListClasses.cardHeaderIconRow}>
            <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
              <UserCog className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Tipo de agente</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400">Define se a pessoa é da equipe que opera o sistema ou fiscal do órgão.</p>
            </div>
          </div>
          {data.agentType !== 'CREDENCIADA' ? (
            <AppSegmentedControl aria-label="Tipo de agente" className="shrink-0">
              {(
                [
                  ['GERENCIADORA', 'Gerenciadora'],
                  ['ADMINISTRACAO', 'Administração'],
                ] as const
              ).map(([value, label]) => (
                <AppSegmentedButton
                  key={value}
                  active={data.agentType === value}
                  disabled={saving}
                  onClick={() => {
                    if (data.agentType !== value) void save(value);
                  }}
                >
                  {label}
                </AppSegmentedButton>
              ))}
            </AppSegmentedControl>
          ) : null}
        </div>
      </CardHeader>
      {data.agentType === 'CREDENCIADA' ? (
        <CardContent>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Credenciada: {data.provider ? data.provider.tradeName || data.provider.name : '—'}. Este login só vê o Portal da Credenciada e é
            gerenciado em Rede Credenciada → Acessos.
          </p>
        </CardContent>
      ) : null}
    </Card>
  );
}
