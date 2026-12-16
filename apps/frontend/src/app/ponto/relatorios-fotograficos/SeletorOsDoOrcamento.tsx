'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { SingleSelectSearchDropdown } from '@/components/ui/SingleSelectSearchDropdown';
import api from '@/lib/api';

type Orcamento = {
  id: string;
  familiaId?: string;
  versao?: number;
  nome?: string;
  osCodigo?: string;
  numeroPasta?: string;
  unidade?: string;
  localObra?: string;
};

/** O.S. do relatório, escolhida entre as dos orçamentos do contrato (código e pasta). */
export function SeletorOsDoOrcamento({
  costCenterId,
  value,
  onChange,
  disabled,
}: {
  costCenterId?: string;
  value: string;
  onChange: (os: string, unidade: string, local: string, pasta: string) => void;
  disabled?: boolean;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['relatorios-fotograficos', 'os-do-orcamento', costCenterId],
    queryFn: async () => (await api.get(`/orcamento/${costCenterId}`)).data as { orcamentos?: Orcamento[] },
    enabled: Boolean(costCenterId),
  });

  // Uma opção por O.S.: entre revisões (ou orçamentos) com a mesma, fica a mais recente.
  const porOs = new Map<string, Orcamento>();
  for (const o of data?.orcamentos ?? []) {
    const os = [o.osCodigo, o.numeroPasta].map((s) => (s || '').trim()).filter(Boolean).join(' - ');
    const atual = porOs.get(os);
    if (os && (!atual || (o.versao ?? 1) > (atual.versao ?? 1))) porOs.set(os, o);
  }
  const options = [...porOs.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    .map(([os]) => ({ value: os, label: os }));
  // Relatório antigo, com a O.S. digitada à mão: continua aparecendo escolhida.
  if (value && !porOs.has(value)) options.unshift({ value, label: value });

  return (
    <SingleSelectSearchDropdown
      value={value}
      onChange={(v) => onChange(v, (porOs.get(v)?.unidade || '').trim(), (porOs.get(v)?.localObra || '').trim(), (porOs.get(v)?.numeroPasta || '').trim())}
      options={options}
      allowEmpty
      disabled={disabled || !costCenterId || isLoading}
      placeholder={
        !costCenterId ? 'Selecione o contrato primeiro' : isLoading ? 'Carregando O.S...' : 'Selecione a O.S.'
      }
      searchPlaceholder="Pesquisar O.S..."
      emptyOptionsMessage="Nenhum orçamento com O.S. neste contrato"
      noFocusRing
    />
  );
}
