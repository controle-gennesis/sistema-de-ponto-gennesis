'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { GestaoOsPrevisoes } from '@/components/gestao-os/GestaoOsPrevisoes';
import { RelatoriosTabs } from '../painel/RelatoriosTabs';

/** Aba Previsões de Relatórios e Análises (POC E2, req 45). */
export default function PrevisoesPage() {
  const router = useRouter();
  const { data: userData, isLoading } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };
  if (isLoading) return <Loading message="Carregando..." fullScreen size="lg" />;
  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/previsoes">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Relatórios e Análises"
            description="Consulte indicadores, relatórios, previsões e documentos das ordens de serviço."
          />
          <RelatoriosTabs current="previsoes" />
          <GestaoOsPrevisoes />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
