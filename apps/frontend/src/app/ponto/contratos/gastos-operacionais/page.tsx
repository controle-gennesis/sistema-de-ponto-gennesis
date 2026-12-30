'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import api from '@/lib/api';
import { ControleGeralGastosOperacionaisPanel } from '../controle-geral/ControleGeralGastosOperacionaisPanel';
import { GASTOS_OPERACIONAIS_TOTVS_QUERY_KEY } from '../controle-geral/fetchGastosOperacionaisTotvs';
import { useGastosOperacionaisTotvsQuery } from '../controle-geral/useGastosOperacionaisTotvsQuery';

/** Polos já marcados ao abrir a tela. */
const GASTOS_OPERACIONAIS_POLOS_PADRAO = ['BA', 'DF', 'GO'];

export default function GastosOperacionaisPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    }
  });

  const {
    data: gastosData,
    isLoading: loadingGastos,
    isError: gastosError,
    error: gastosErrorObj,
    refetch: refetchGastos
  } = useGastosOperacionaisTotvsQuery();

  const gastosDetailRows = gastosData?.detailRows ?? [];
  const gastosNaturezaDetailRows = gastosData?.naturezaDetailRows ?? [];
  const gastosTotvsNaturezaCatalog = gastosData?.totvsNaturezaCatalog ?? [];
  const gastosErrorMessage = (() => {
    const err = gastosErrorObj as {
      response?: { data?: { message?: string } };
      message?: string;
    } | null;
    return (
      err?.response?.data?.message ??
      err?.message ??
      'Não foi possível carregar os gastos no TOTVS RM.'
    );
  })();

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/contratos/gastos-operacionais">
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/contratos/gastos-operacionais">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Gastos Operacionais"
            description="Visualize e exporte os gastos de todos os centros de custo."
          />

          <ControleGeralGastosOperacionaisPanel
            detailRows={gastosDetailRows}
            naturezaDetailRows={gastosNaturezaDetailRows}
            totvsNaturezaCatalog={gastosTotvsNaturezaCatalog}
            isLoading={loadingGastos}
            isError={gastosError}
            errorMessage={gastosErrorMessage}
            onRetry={() => {
              void refetchGastos();
            }}
            hideDataRefreshControls
            inlineFilters
            panelTitle="Resumo por centro de custo"
            panelDescription="Totais mensais e anuais integrados ao TOTVS RM."
            readOnlyPoloColumn
            showPdfExport
            enableContractFluxoModal
            enableBatchContractPdf
            showPrevisaoBoletosColumn
            defaultCurrentMonthPeriod
            defaultPolos={GASTOS_OPERACIONAIS_POLOS_PADRAO}
            showNaturezasCatalogButton
            onNaturezasTotalsRefresh={() => {
              void queryClient.invalidateQueries({ queryKey: GASTOS_OPERACIONAIS_TOTVS_QUERY_KEY });
            }}
          />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
