'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { useRoutePermission } from '@/hooks/usePermissions';

/** Abas de Relatórios e Análises: painel (req 40), Relatórios de Chamados, Previsões (req 45) e Acervo de documentos (req 31/33). */

const TABS = [
  { id: 'painel', label: 'Indicadores', href: '/ponto/sistema-gestao-os/painel' },
  { id: 'relatorios', label: 'Relatórios de Chamados', href: '/ponto/sistema-gestao-os/relatorios' },
  { id: 'previsoes', label: 'Previsões', href: '/ponto/sistema-gestao-os/previsoes' },
  { id: 'acervo', label: 'Acervo de Documentos', href: '/ponto/sistema-gestao-os/acervo' },
] as const;

export function RelatoriosTabs({ current }: { current: (typeof TABS)[number]['id'] }) {
  const router = useRouter();
  const painel = useRoutePermission(TABS[0].href).hasAccess;
  const relatorios = useRoutePermission(TABS[1].href).hasAccess;
  const previsoes = useRoutePermission(TABS[2].href).hasAccess;
  const acervo = useRoutePermission(TABS[3].href).hasAccess;
  const access = { painel, relatorios, previsoes, acervo };

  return (
    <AppUnderlineTabList aria-label="Relatórios e análises">
      {TABS.filter((t) => access[t.id] || t.id === current).map((t) => (
        <AppUnderlineTabButton
          key={t.id}
          active={t.id === current}
          onClick={() => {
            if (t.id !== current) router.push(t.href);
          }}
          className="whitespace-nowrap px-2 py-2.5 text-xs sm:px-3 sm:text-sm"
        >
          {t.label}
        </AppUnderlineTabButton>
      ))}
    </AppUnderlineTabList>
  );
}
