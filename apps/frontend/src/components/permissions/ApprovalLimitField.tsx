'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import {
  formatCurrencyInputBrFromNumber,
  maskCurrencyInputBrOrEmpty,
  parseCurrencyInputBr
} from '@/lib/maskCurrencyBr';

/**
 * Alçada de aprovação (req 07): campo «até R$» ao lado da permissão de aprovar.
 * Vale para o usuário (userId) ou para o cargo (position). Vazio = sem limite.
 */
type Scope = 'BUDGET' | 'MEASUREMENT';
type LimitInfo = { configured: boolean; maxAmount: number | null };
type Resp = {
  limits: Record<Scope, LimitInfo>;
  positionLimits: { position: string; limits: Record<Scope, LimitInfo> } | null;
  profileLimits?: { profileName: string; limits: Record<Scope, LimitInfo> } | null;
};

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function ApprovalLimitField({
  scope,
  userId,
  position,
  profileId
}: {
  scope: Scope;
  userId?: string;
  position?: string;
  /** Perfil de acesso (req 05). */
  profileId?: string;
}) {
  const queryClient = useQueryClient();
  const key = ['approval-limits', userId ?? '', position ?? '', profileId ?? ''];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await api.get('/permissions/approval-limits', { params: userId ? { userId } : profileId ? { profileId } : { position } })).data
        ?.data as Resp,
    enabled: !!(userId || position || profileId)
  });
  const own = data?.limits?.[scope];
  const fromProfile = data?.profileLimits?.limits?.[scope];
  const inherited = data?.positionLimits?.limits?.[scope];
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(own?.configured && own.maxAmount != null ? formatCurrencyInputBrFromNumber(own.maxAmount) : '');
  }, [own?.configured, own?.maxAmount]);

  const save = async (maxAmount: number | null | 'INHERIT') => {
    setSaving(true);
    try {
      await api.put('/permissions/approval-limits', { userId, position, profileId, scope, maxAmount });
      await queryClient.invalidateQueries({ queryKey: key });
      toast.success('Alçada salva');
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível salvar a alçada');
    } finally {
      setSaving(false);
    }
  };

  const onBlur = () => {
    const parsed = value.trim() ? parseCurrencyInputBr(value) : null;
    const current = own?.configured ? own.maxAmount : undefined;
    if (!value.trim()) {
      // Campo vazio: no usuário volta a herdar do cargo; no cargo, sem limite.
      if (own?.configured) void save('INHERIT');
      return;
    }
    if (parsed == null || parsed <= 0) {
      toast.error('Valor da alçada inválido');
      return;
    }
    if (parsed !== current) void save(parsed);
  };

  const inheritedText =
    userId && !own?.configured && fromProfile?.configured
      ? `Herdada do perfil ${data?.profileLimits?.profileName}: ${fromProfile.maxAmount == null ? 'sem limite' : `até ${money(fromProfile.maxAmount)}`}`
      : userId && !own?.configured && inherited?.configured
        ? `Herdada do cargo ${data?.positionLimits?.position}: ${inherited.maxAmount == null ? 'sem limite' : `até ${money(inherited.maxAmount)}`}`
        : null;
  const status = own?.configured
    ? own.maxAmount == null
      ? 'Sem limite'
      : `Aprova até ${money(own.maxAmount)}`
    : inheritedText ?? 'Sem limite (nenhuma alçada definida)';

  return (
    <div className="mt-2 max-w-xl">
      <p className="mb-1.5 text-xs text-gray-500 dark:text-gray-400">
        Alçada{scope === 'MEASUREMENT' ? ' para aprovar medição' : ''}: valor máximo que {userId ? 'esta pessoa' : profileId ? 'quem tem este perfil' : 'este cargo'} pode aprovar. Acima disso a aprovação não conclui e
        segue para quem tem alçada maior. Vazio = sem limite{userId ? ' (ou a alçada do perfil ou do cargo)' : ''}.
      </p>
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-600 dark:text-gray-300">até R$</span>
        <input
          className="w-40 rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          inputMode="decimal"
          placeholder="sem limite"
          value={value}
          disabled={saving}
          onChange={(e) => setValue(maskCurrencyInputBrOrEmpty(e.target.value))}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <span className="text-xs text-gray-500 dark:text-gray-400">{saving ? 'Salvando...' : status}</span>
      </div>
    </div>
  );
}
