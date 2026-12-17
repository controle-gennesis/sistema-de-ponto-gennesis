'use client';

import React from 'react';
import Link from 'next/link';
import { useRoutePermission } from '@/hooks/usePermissions';

/** Abas de Relatórios e Análises: painel (req 40), Relatórios de Chamados, Previsões (req 45) e Acervo de documentos (req 31/33). */

const TABS = [
  { id: 'painel', label: 'Indicadores', href: '/ponto/sistema-gestao-os/painel' },
  { id: 'relatorios', label: 'Relatórios de Chamados', href: '/ponto/sistema-gestao-os/relatorios' },
  { id: 'previsoes', label: 'Previsões', href: '/ponto/sistema-gestao-os/previsoes' },
  { id: 'acervo', label: 'Acervo de documentos', href: '/ponto/sistema-gestao-os/acervo' },
] as const;

export function RelatoriosTabs({ current }: { current: (typeof TABS)[number]['id'] }) {
  const painel = useRoutePermission(TABS[0].href).hasAccess;
  const relatorios = useRoutePermission(TABS[1].href).hasAccess;
  const previsoes = useRoutePermission(TABS[2].href).hasAccess;
  const acervo = useRoutePermission(TABS[3].href).hasAccess;
  const access = { painel, relatorios, previsoes, acervo };

  return (
    <nav className="flex gap-1 border-b border-gray-200 dark:border-gray-700" aria-label="Relatórios e análises">
      {TABS.filter((t) => access[t.id] || t.id === current).map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${
            t.id === current
              ? 'border-red-500 text-red-600 dark:text-red-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
