'use client';

import React, { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import api from '@/lib/api';
import { ControleGeralGastosOperacionaisPanel } from './ControleGeralGastosOperacionaisPanel';
import { CONTROLE_GERAL_GASTOS_VISIBLE_LOCALITIES, CONTROLE_GERAL_EXTRA_CONTRACTS } from './gastosOperacionaisContractOrder';
import { useCustoFaturamentoDados } from './useCustoFaturamentoDados';

export default function ControleGeralContratosPage() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
    staleTime: 5 * 60 * 1000
  });

  const {
    dataRefreshNonce,
    retry,
    gastosDetailRows,
    gastosNaturezaDetailRows,
    loadingGastos,
    refreshingGastos,
    gastosError,
    gastosFetchedAt,
    gastosErrorMessage,
    gastosTotvsWarning,
    rawList
  } = useCustoFaturamentoDados();

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  return (
    <ProtectedRoute route="/ponto/contratos/controle-geral">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <div ref={containerRef} className="space-y-6">
          <div className="text-center">
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">
              Custo e Faturamento
            </h1>
            <p className="mt-2 text-sm sm:text-base text-gray-600 dark:text-gray-400 max-w-2xl mx-auto">
              Visão consolidada de todos os contratos
            </p>
          </div>

          <ControleGeralGastosOperacionaisPanel
            detailRows={gastosDetailRows}
            naturezaDetailRows={gastosNaturezaDetailRows}
            isLoading={loadingGastos}
            isDataRefreshing={refreshingGastos}
            fetchedAt={gastosFetchedAt}
            isError={gastosError}
            errorMessage={gastosErrorMessage}
            onRetry={retry}
            dataRefreshNonce={dataRefreshNonce}
            visibleLocalities={CONTROLE_GERAL_GASTOS_VISIBLE_LOCALITIES}
            extraContracts={CONTROLE_GERAL_EXTRA_CONTRACTS}
            enableRowExclusion
            panelTitle="Custo e Faturamento"
            pdfTitle="Custo e Faturamento"
            panelDescription={
              gastosTotvsWarning
                ? `Dados parcialmente disponíveis. ${gastosTotvsWarning}`
                : 'Faturamento, recebimentos e gastos por contrato'
            }
            totalColumnLabel="Gastos"
            showFaturamentoColumn
            showTetoOrcamentarioColumn
            showPdfExport
            showPrevisaoGastosMensal
            showContractDetails
            contractsForDetailLookup={rawList}
            enableContractFluxoModal
            enableBatchContractPdf
          />
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
