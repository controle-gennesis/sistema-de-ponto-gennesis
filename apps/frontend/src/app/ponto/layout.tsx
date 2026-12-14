'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { MainLayout } from '@/components/layout/MainLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { CREDENCIADA_PORTAL_PATH, isCredenciadaUser } from '@/lib/postLoginPath';

/**
 * Shell persistente de /ponto — mantém Sidebar/TopNavbar montados entre navegações
 * (lista ↔ detalhe etc.), evitando o “piscar” do chrome a cada page.tsx.
 * Páginas que ainda envolvem MainLayout viram passthrough via contexto.
 */
export default function PontoLayout({ children }: { children: React.ReactNode }) {
  const { user } = usePermissions();
  const router = useRouter();
  // Req 02: login de credenciada só tem o Portal da Credenciada (o servidor também bloqueia).
  const credenciada = isCredenciadaUser(user as never);
  useEffect(() => {
    if (credenciada) router.replace(CREDENCIADA_PORTAL_PATH);
  }, [credenciada, router]);
  if (credenciada) return null;

  return (
    <MainLayout
      userRole={(user?.role as 'EMPLOYEE' | undefined) || 'EMPLOYEE'}
      userName={user?.name || ''}
    >
      {children}
    </MainLayout>
  );
}
