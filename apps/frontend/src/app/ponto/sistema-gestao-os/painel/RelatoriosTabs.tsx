'use client';

import React from 'react';
import Link from 'next/link';
import { useRoutePermission } from '@/hooks/usePermissions';

/** As duas abas de Relatórios e Indicadores: o painel (req 40) e os Relatórios de Chamados. */

const TABS = [
  { id: 'painel', label: 'Indicadores', href: '/ponto/sistema-gestao-os/painel' },
  { id: 'relatorios', label: 'Relatórios de Chamados', href: '/ponto/sistema-gestao-os/relatorios' },
] as const;

export function RelatoriosTabs({ current }: { current: 'painel' | 'relatorios' }) {
  const painel = useRoutePermission(TABS[0].href).hasAccess;
  const relatorios = useRoutePermission(TABS[1].href).hasAccess;
  const access = { painel, relatorios };

  return (
    <nav className="flex gap-1 border-b border-gray-200 dark:border-gray-700" aria-label="Relatórios e indicadores">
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
