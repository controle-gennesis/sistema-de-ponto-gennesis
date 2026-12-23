'use client';

import React, { useRef } from 'react';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { NotificationCountBadge } from '@/components/ui/NotificationCountBadge';

export type ContratoAba =
  | 'resumo'
  | 'obras'
  | 'controle'
  | 'producao'
  | 'os'
  | 'pleitos'
  | 'faturamento'
  | 'medicao'
  | 'empenhos'
  | 'empreiteiros'
  | 'fluig'
  | 'reunioes'
  | 'dados';

const ABA_LABEL: Record<ContratoAba, string> = {
  resumo: 'Resumo',
  obras: 'Obras',
  controle: 'Controle Geral',
  producao: 'Produção Semanal',
  os: 'Ordens de Serviço',
  pleitos: 'Pleitos',
  faturamento: 'Faturamento',
  medicao: 'Medição',
  empenhos: 'Empenhos',
  empreiteiros: 'Empreiteiros',
  fluig: 'Fluig',
  reunioes: 'Reuniões',
  dados: 'Dados',
};

/** Abas agrupadas por tipo de trabalho: a barra de cima mostra os grupos e a de baixo as abas do grupo. */
const GRUPOS: Array<{ id: string; label: string; abas: ContratoAba[] }> = [
  { id: 'resumo', label: 'Resumo', abas: ['resumo'] },
  { id: 'operacao', label: 'Operação', abas: ['obras', 'os', 'producao', 'empreiteiros'] },
  { id: 'financeiro', label: 'Financeiro', abas: ['faturamento', 'medicao', 'pleitos', 'empenhos', 'controle'] },
  { id: 'acompanhamento', label: 'Acompanhamento', abas: ['fluig', 'reunioes'] },
  { id: 'dados', label: 'Dados', abas: ['dados'] },
];

type Props = {
  /** Abas que o usuário pode ver neste contrato. */
  allowed: ContratoAba[];
  active: ContratoAba;
  onChange: (aba: ContratoAba) => void;
  /** Quantidade pendente nas Reuniões (bolinha vermelha). */
  reunioesPendentes?: number;
  trailing?: React.ReactNode;
};

export function ContratoAbasNav({ allowed, active, onChange, reunioesPendentes = 0, trailing }: Props) {
  // Lembra a última aba aberta em cada grupo, para voltar nela ao trocar de grupo.
  const ultimaPorGrupo = useRef<Record<string, ContratoAba>>({});

  const grupos = GRUPOS.map((g) => ({ ...g, abas: g.abas.filter((a) => allowed.includes(a)) })).filter(
    (g) => g.abas.length > 0
  );
  const grupoAtivo = grupos.find((g) => g.abas.includes(active));
  if (grupoAtivo) ultimaPorGrupo.current[grupoAtivo.id] = active;

  const badge = (aba: ContratoAba) =>
    aba === 'reunioes' && reunioesPendentes > 0 ? (
      <NotificationCountBadge count={reunioesPendentes} inline />
    ) : null;

  return (
    <>
      <AppUnderlineTabList aria-label="Seções do contrato" centered={false} className="mt-1" trailing={trailing}>
        {grupos.map((g) => {
          const unica = g.abas.length === 1;
          const abaDestino = ultimaPorGrupo.current[g.id] ?? g.abas[0];
          return (
            <AppUnderlineTabButton
              key={g.id}
              active={grupoAtivo?.id === g.id}
              onClick={() => onChange(abaDestino)}
              className="inline-flex items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm"
            >
              {unica ? ABA_LABEL[g.abas[0]] : g.label}
              {g.abas.some((a) => badge(a)) ? <NotificationCountBadge count={reunioesPendentes} inline /> : null}
            </AppUnderlineTabButton>
          );
        })}
      </AppUnderlineTabList>

      {grupoAtivo && grupoAtivo.abas.length > 1 ? (
        <AppUnderlineTabList
          key={grupoAtivo.id}
          aria-label={`Abas de ${grupoAtivo.label}`}
          centered={false}
          className="mt-1"
        >
          {grupoAtivo.abas.map((aba) => (
            <AppUnderlineTabButton
              key={aba}
              active={active === aba}
              onClick={() => onChange(aba)}
              className="inline-flex items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm"
            >
              {ABA_LABEL[aba]}
              {badge(aba)}
            </AppUnderlineTabButton>
          ))}
        </AppUnderlineTabList>
      ) : null}
    </>
  );
}
